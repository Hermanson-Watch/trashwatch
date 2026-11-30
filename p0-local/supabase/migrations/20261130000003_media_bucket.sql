-- Uniform interface for the browser and the shared media function.
alter table public.report_images add column storage_bucket text not null default 'report-images'
  check (storage_bucket = 'report-images');

drop function public.p0_photo_paths(uuid,bigint);
create function public.p0_photo_paths(actor uuid, target bigint)
returns table (bucket_id text, object_name text) language sql security definer set search_path = '' as $$
  select o.bucket_id, o.name from storage.objects o
  join public.reports r on r.id = target and r.user_id = actor and r.deleting_at is not null
  where o.bucket_id = 'report-images' and o.name = actor::text || '/' || target::text || '/photo.jpg';
$$;
revoke execute on function public.p0_photo_paths(uuid,bigint) from public, anon, authenticated;
grant execute on function public.p0_photo_paths(uuid,bigint) to service_role;
