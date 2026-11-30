-- Common media interface used by the P0 fixture and the P1 compatibility profile.
create function public.p0_begin_delete(actor uuid, target bigint)
returns void language sql security definer set search_path = '' as $$
  update public.reports set deleting_at = now()
    where id = target and user_id = actor and deleting_at is null;
$$;

create function public.p0_photo_paths(actor uuid, target bigint)
returns table (object_name text) language sql security definer set search_path = '' as $$
  select o.name from storage.objects o
  join public.reports r on r.id = target and r.user_id = actor and r.deleting_at is not null
  where o.bucket_id = 'report-images' and o.name = actor::text || '/' || target::text || '/photo.jpg';
$$;

revoke execute on function public.p0_begin_delete(uuid,bigint), public.p0_photo_paths(uuid,bigint)
  from public, anon, authenticated;
grant execute on function public.p0_begin_delete(uuid,bigint), public.p0_photo_paths(uuid,bigint)
  to service_role;
