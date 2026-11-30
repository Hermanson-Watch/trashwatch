-- Read only. Check aggregate compatibility and capture grants before considering rollout.
select id, public, file_size_limit, allowed_mime_types
from storage.buckets where id in ('report-images','report-images-clean-p1')
order by id;

select exists (select 1 from storage.buckets where id = 'report-images-clean-p1') as clean_bucket_exists,
       count(*) as existing_clean_bucket_objects
from storage.objects where bucket_id = 'report-images-clean-p1';

select case when p.grantee = 0 then 'PUBLIC' else pg_get_userbyid(p.grantee) end as grantee,
       p.privilege_type, p.is_grantable, pg_get_userbyid(p.grantor) as grantor
from pg_proc f
cross join lateral aclexplode(coalesce(f.proacl, acldefault('f', f.proowner))) p
where f.oid = to_regprocedure('public.consume_geocode_limit(uuid)')
order by 1,4;

select f.oid::regprocedure as function_signature, pg_get_userbyid(f.proowner) as owner,
       f.prosecdef as security_definer, pg_get_function_result(f.oid) as result_type,
       has_function_privilege('anon', f.oid, 'EXECUTE') as anon_execute,
       has_function_privilege('authenticated', f.oid, 'EXECUTE') as authenticated_execute,
       has_function_privilege('service_role', f.oid, 'EXECUTE') as service_execute
from pg_proc f
where f.oid in (to_regprocedure('public.consume_geocode_limit(uuid)'),
                to_regprocedure('public.assign_report_number()'));

select c.conrelid::regclass as referring_table, conname,
       pg_get_constraintdef(c.oid) as definition
from pg_constraint c
where contype = 'f' and c.confrelid in ('public.reports'::regclass, 'public.report_images'::regclass)
order by 1,2;

select count(*) filter (where i.image_url is null) as empty_image_links,
       count(*) filter (where i.image_url is not null and (
         r.user_id is null or not starts_with(i.image_url, r.user_id::text || '/' || r.id::text || '/')
         or i.image_url !~ '^[0-9a-f-]{36}/[1-9][0-9]*/[a-zA-Z0-9_.-]+$'
         or split_part(i.image_url, '/', 3) in ('.', '..')
       )) as unsupported_image_links,
       count(*) filter (where i.image_url is not null and o.name is null) as missing_objects
from public.report_images i
left join public.reports r on r.id = i.report_id
left join storage.objects o on o.bucket_id = 'report-images' and o.name = i.image_url;

select count(*) as paths_shared_across_reports
from (
  select image_url from public.report_images where image_url is not null
  group by image_url having count(distinct report_id) > 1
     or (count(report_id) > 0 and count(*) > count(report_id))
) shared;

select count(*) filter (where i.image_url is null) as unlinked_objects,
       count(*) filter (where o.name ~ '^[0-9a-f-]{36}/[1-9][0-9]{0,15}/photo[.]jpg$') as reserved_path_collisions
from storage.objects o
left join (select distinct image_url from public.report_images where image_url is not null) i
  on i.image_url = o.name
where o.bucket_id = 'report-images';

-- The current JSON client and media handler support positive, exact JavaScript integers.
select count(*) filter (where id < 1 or id > 9007199254740991) as unsupported_browser_report_ids
from public.reports;
