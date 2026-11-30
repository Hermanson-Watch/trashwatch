-- Set the independently verified project origin (scheme and hostname, without a slash)
-- and the reported image ID. Never paste a signed URL or token into the parameters.
with settings(image_id, trusted_origin) as (
  values (1::bigint, 'https://REPLACE-WITH-VERIFIED-PROJECT.supabase.co'::text)
), source as (
  select s.image_id, i.id is not null as image_exists, r.id is not null as report_exists,
         i.report_id, r.user_id, i.image_url, s.trusted_origin,
         substring(i.image_url from length(s.trusted_origin) + 1) as route
  from settings s
  left join public.report_images i on i.id = s.image_id
  left join public.reports r on r.id = i.report_id
), parsed as (
  select source.*,
         case when trusted_origin ~ '^https://[a-z0-9]+[.]supabase[.]co$'
                and starts_with(image_url, trusted_origin || '/')
              then (regexp_match(route,
                '^/storage/v1/object/(public|authenticated|sign)/report-images/([0-9a-f-]{36}/[1-9][0-9]*/[A-Za-z0-9_.-]+)([?][^#[:space:]]*)?$'))[2]
         end as object_path
  from source
), checked as (
  select parsed.*,
         coalesce(starts_with(object_path, user_id::text || '/' || report_id::text || '/')
           and split_part(object_path, '/', 3) not in ('.', '..'), false) as owner_path_matches,
         (select count(*) from storage.objects o
          where o.bucket_id = 'report-images' and o.name = parsed.object_path) as exact_object_count,
         (select count(*) from public.report_images i
          where i.id <> parsed.image_id and (
            i.image_url = parsed.object_path
            or right(split_part(i.image_url, '?', 1), length(parsed.object_path) + 1) = '/' || parsed.object_path
          )) as other_matching_references
  from parsed
)
select image_id, report_id, image_exists, report_exists,
       object_path is not null as trusted_route_recognized, owner_path_matches,
       exact_object_count, other_matching_references,
       case when image_exists and report_exists and owner_path_matches
                 and exact_object_count = 1 and other_matching_references = 0
            then 'exact_metadata_match'
            else 'manual_review_required' end as assessment
from checked;
