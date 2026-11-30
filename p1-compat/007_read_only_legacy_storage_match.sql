-- Replace only the project origin below. No HTTP requests, raw paths or tokens.
with settings(image_id, origin) as (
  values (1::bigint, 'https://REPLACE-WITH-VERIFIED-PROJECT.supabase.co'::text)
), source as (
  select i.id, i.report_id, r.id is not null as report_exists, r.user_id,
         case when s.origin ~ '^https://[a-z0-9]+[.]supabase[.]co$'
                and starts_with(i.image_url, s.origin || '/storage/v1/object/sign/report-images/')
              then substring(split_part(i.image_url, '?', 1)
                   from length(s.origin || '/storage/v1/object/sign/report-images/') + 1)
         end as key
  from settings s
  left join public.report_images i on i.id = s.image_id
  left join public.reports r on r.id = i.report_id
), checked as (
  select source.*,
    coalesce(key <> '' and key !~ '[%#[:space:]]' and key !~ '(^|/)([.]|[.][.])(/|$)'
      and not starts_with(key, '/') and right(key, 1) <> '/' and strpos(key, '//') = 0, false) as key_usable
  from source
), matched as (
  select checked.*,
    (select count(*) from storage.objects o
     where key_usable and o.bucket_id = 'report-images' and o.name = checked.key) as exact_object_count,
    (select count(*) from public.report_images i
     where key_usable and i.id <> checked.id and (
       i.image_url = checked.key or right(split_part(i.image_url, '?', 1),
       length(checked.key) + 1) = '/' || checked.key
     )) as other_matching_references
  from checked
)
select id is not null as image_exists, report_exists, key_usable,
       exact_object_count, other_matching_references,
       coalesce(split_part(key, '/', 1) = user_id::text, false) as owner_folder_matches,
       coalesce(starts_with(key, user_id::text || '/' || report_id::text || '/'), false) as report_folder_matches,
       case when exact_object_count = 1 and other_matching_references = 0
            then 'unique_storage_key_match'
            else 'manual_review_required' end as assessment
from matched;
