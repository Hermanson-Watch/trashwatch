-- Replace the placeholder with the verified project origin, without a trailing slash.
-- Returns fixed categories and flags only. No value taken from the URL is returned.
with settings(image_id, trusted_origin) as (
  values (1::bigint, 'https://REPLACE-WITH-VERIFIED-PROJECT.supabase.co'::text)
), source as (
  select i.id is not null as image_exists, i.image_url as value, s.trusted_origin
  from settings s
  left join public.report_images i on i.id = s.image_id
), parsed as (
  select source.*,
         regexp_match(value, '^([A-Za-z][A-Za-z0-9+.-]*)://([^/?#[:space:]]+)(/[^?#]*)?') as parts,
         trusted_origin ~ '^https://[a-z0-9]+[.]supabase[.]co$' as verified_origin_configured
  from source
), classified as (
  select parsed.*,
         regexp_match(parts[3],
           '^/storage/v1/(object|render/image)/(public|authenticated|sign|info)/([^/]+)(/.*)?$') as storage_route
  from parsed
)
select image_exists, verified_origin_configured,
       case when value is null or btrim(value) = '' then 'empty'
            when lower(parts[1]) in ('https', 'http') then lower(parts[1])
            when parts is not null then 'other_scheme'
            when starts_with(value, '//') then 'scheme_relative'
            else 'relative_or_unparsed' end as url_form,
       case when parts is null then 'unparsed'
            when parts[2] like '%@%' then 'userinfo_present'
            when verified_origin_configured
              and 'https://' || lower(parts[2]) = trusted_origin then 'configured_project_host'
            when lower(parts[2]) ~ '^[a-z0-9]+[.]supabase[.]co$' then 'other_or_unverified_supabase_host'
            else 'other_host' end as host_class,
       case when storage_route[1] = 'object' then 'storage_object'
            when storage_route[1] = 'render/image' then 'storage_image_transform'
            when starts_with(parts[3], '/storage/v1/') then 'other_storage_route'
            when parts[3] is null then 'no_parsed_path'
            else 'other_route' end as route_class,
       storage_route[2] as route_mode,
       case when storage_route[3] = 'report-images' then 'expected_bucket'
            when storage_route is not null then 'other_bucket'
            else 'unrecognized' end as bucket_class,
       coalesce(position('?' in split_part(value, '#', 1)) > 0, false) as has_query,
       coalesce(position('#' in value) > 0, false) as has_fragment,
       coalesce(parts[3] ~ '%[0-9a-fA-F]{2}', false) as path_has_percent_encoding,
       coalesce(parts[3] ~ '[[:space:]]', false) as path_has_whitespace,
       coalesce(storage_route[4] ~ '^/[0-9a-f-]{36}/[1-9][0-9]*/[A-Za-z0-9_.-]+$'
                and split_part(storage_route[4], '/', 4) not in ('.', '..'), false) as expected_key_shape,
       coalesce(parts[1] <> lower(parts[1]) or parts[2] <> lower(parts[2]), false) as noncanonical_origin_case,
       coalesce(value <> btrim(value), false) as has_outer_whitespace
from classified;
