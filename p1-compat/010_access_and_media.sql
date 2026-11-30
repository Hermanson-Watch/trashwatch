-- Candidate for review. Test against the P1 fixture before considering any deployment.
begin;
set local lock_timeout = '5s';

do $$
begin
  if to_regprocedure('public.assign_report_number()') is null
    or to_regprocedure('public.consume_geocode_limit(uuid)') is null
    or not exists (select 1 from storage.buckets where id = 'report-images' and not public)
    or (select count(*) from pg_class where oid in ('public.reports'::regclass,
          'public.report_images'::regclass, 'storage.objects'::regclass,
          'public.geocode_limits'::regclass) and relrowsecurity) <> 4
    or not exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'reports' and column_name = 'enviroment'
    )
    or not exists (
      select 1 from pg_trigger where tgrelid = 'public.reports'::regclass
        and tgfoid = to_regprocedure('public.assign_report_number()')
        and tgenabled in ('O', 'A') and (tgtype::int & 7) = 7
    )
    or exists (
      select 1 from pg_constraint where contype = 'f' and (
        (confrelid = 'public.reports'::regclass and conrelid <> 'public.report_images'::regclass)
        or confrelid = 'public.report_images'::regclass
      )
    )
    or exists (select 1 from public.reports where id < 1 or id > 9007199254740991)
    or has_table_privilege('authenticated', 'public.geocode_limits', 'INSERT,UPDATE,DELETE')
    or has_table_privilege('anon', 'public.geocode_limits', 'INSERT,UPDATE,DELETE')
  then raise exception 'P1: Produktionsvertrag prüfen.';
  end if;
end;
$$;

alter table public.reports add column deleting_at timestamptz;
alter table public.report_images add column storage_bucket text not null default 'report-images'
  check (storage_bucket in ('report-images', 'report-images-clean-p1'));
-- For a busy table create an equivalent index CONCURRENTLY in an approved separate step.
create index if not exists trashwatch_p1_report_images_report_id_idx
  on public.report_images (report_id);
create index trashwatch_p1_deletion_queue_idx on public.reports (deleting_at)
  where deleting_at is not null;

create policy trashwatch_p1_visible_reports on public.reports as restrictive
  for select to public using (user_id = (select auth.uid()) and deleting_at is null);
create policy trashwatch_p1_visible_images on public.report_images as restrictive
  for select to public using (exists (
    select 1 from public.reports r where r.id = report_images.report_id
      and r.user_id = (select auth.uid()) and r.deleting_at is null
  ));
create policy trashwatch_p1_server_image_insert on public.report_images as restrictive
  for insert to public with check (false);
create policy trashwatch_p1_server_image_update on public.report_images as restrictive
  for update to public using (false) with check (false);
create policy trashwatch_p1_server_image_delete on public.report_images as restrictive
  for delete to public using (false);
create policy trashwatch_p1_server_report_delete on public.reports as restrictive
  for delete to public using (false);
create policy trashwatch_p1_server_report_update on public.reports as restrictive
  for update to public using (false) with check (false);

create policy trashwatch_p1_visible_objects on storage.objects as restrictive
  for select to public using (
    bucket_id not in ('report-images', 'report-images-clean-p1') or (
      split_part(name, '/', 1) = (select auth.uid())::text
      and exists (
        select 1 from public.report_images i where i.image_url = objects.name and i.storage_bucket = objects.bucket_id
      )
    )
  );
create policy trashwatch_p1_server_object_insert on storage.objects as restrictive
  for insert to public with check (bucket_id not in ('report-images', 'report-images-clean-p1'));
create policy trashwatch_p1_server_object_update on storage.objects as restrictive
  for update to public using (bucket_id not in ('report-images', 'report-images-clean-p1')) with check (bucket_id not in ('report-images', 'report-images-clean-p1'));
create policy trashwatch_p1_server_object_delete on storage.objects as restrictive
  for delete to public using (bucket_id not in ('report-images', 'report-images-clean-p1'));

-- The clean bucket is new. A collision requires a different, previously unused ID.
-- Legacy objects and bucket configuration are preserved.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('report-images-clean-p1', 'report-images-clean-p1', false, 1572864, array['image/jpeg']);

create policy trashwatch_p1_clean_object_read on storage.objects
  for select to authenticated using (bucket_id = 'report-images-clean-p1');

-- The reported production ACL is already sufficient. Neither function is modified.
do $$
begin
  if exists (
    select 1 from pg_proc f
    where f.oid in (to_regprocedure('public.assign_report_number()'),
                    to_regprocedure('public.consume_geocode_limit(uuid)'))
      and (f.prosecdef or pg_get_userbyid(f.proowner) <> 'postgres'
           or has_function_privilege('anon', f.oid, 'EXECUTE')
           or has_function_privilege('authenticated', f.oid, 'EXECUTE')
           or not has_function_privilege('service_role', f.oid, 'EXECUTE'))
  ) or (
    select array_agg(pg_get_userbyid(a.grantee)::text order by a.grantee)
             filter (where a.privilege_type = 'EXECUTE' and not a.is_grantable
                           and pg_get_userbyid(a.grantor) = 'postgres')
    from pg_proc f
    cross join lateral aclexplode(coalesce(f.proacl, acldefault('f', f.proowner))) a
    where f.oid = to_regprocedure('public.consume_geocode_limit(uuid)')
  ) is distinct from array(
    select rolname::text from pg_roles where rolname in ('postgres', 'service_role') order by oid
  ) or (
    select count(*) from pg_proc f
    cross join lateral aclexplode(coalesce(f.proacl, acldefault('f', f.proowner))) a
    where f.oid = to_regprocedure('public.consume_geocode_limit(uuid)')
  ) <> 2
  then raise exception 'P1: Funktionsbesitz und Ausführungsrechte prüfen.';
  end if;
end;
$$;
create schema p0_private;
revoke all on schema p0_private from public, anon, authenticated;
create table p0_private.usage (
  operation text not null,
  scope text not null,
  day date not null,
  count integer not null,
  primary key (operation, scope, day)
);

create function p0_private.consume(operation_name text, actor uuid, guest_limit integer, global_limit integer)
returns void language plpgsql security definer set search_path = '' as $$
declare
  today date := (now() at time zone 'UTC')::date;
  changed integer;
begin
  -- All operations acquire the global counter before the individual counter.
  insert into p0_private.usage as u values (operation_name,'all',today,1)
  on conflict (operation, scope, day) do update set count = u.count + 1
  where u.count < global_limit returning count into changed;
  if changed is null then raise sqlstate 'PT429' using message = 'Tageslimit erreicht.'; end if;

  insert into p0_private.usage as u values (operation_name,actor::text,today,1)
  on conflict (operation, scope, day) do update set count = u.count + 1
  where u.count < guest_limit returning count into changed;
  if changed is null then raise sqlstate 'PT429' using message = 'Tageslimit erreicht.'; end if;
end;
$$;

-- Serialize Storage metadata writes with marking a report for deletion.
-- Binary objects are always written and removed through the Storage API.
create function p0_private.guard_report_object() returns trigger
language plpgsql security definer set search_path = '' as $$
declare parts text[];
begin
  if new.bucket_id = 'report-images' or (tg_op = 'UPDATE' and old.bucket_id = 'report-images') then
    raise insufficient_privilege using message = 'Der Altbestand ist schreibgeschützt.';
  end if;
  if tg_op = 'UPDATE' and old.bucket_id = 'report-images-clean-p1'
     and (new.bucket_id is distinct from old.bucket_id or new.name is distinct from old.name) then
    raise insufficient_privilege using message = 'Bereinigte Fotos können nicht verschoben werden.';
  end if;
  if new.bucket_id = 'report-images-clean-p1' then
    parts := regexp_match(new.name, '^([0-9a-f-]{36})/([1-9][0-9]{0,15})/photo[.]jpg$');
    if parts is null then
      raise insufficient_privilege using message = 'Ungültiger Fotopfad.';
    end if;
    perform 1 from public.reports r
    where r.id = parts[2]::bigint and r.user_id::text = parts[1]
      and r.deleting_at is null for update;
    if not found then raise insufficient_privilege using message = 'Meldung nicht verfügbar.'; end if;
  end if;
  return new;
end;
$$;
create trigger p0_report_object_guard before insert or update on storage.objects
for each row execute function p0_private.guard_report_object();

create function public.p0_prune_usage()
returns void language sql security definer set search_path = '' as $$
  delete from p0_private.usage where day < (now() at time zone 'UTC')::date - 1;
$$;
revoke execute on function public.p0_prune_usage() from public, anon, authenticated;
grant execute on function public.p0_prune_usage() to service_role;

create function p0_private.validate_report() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- Existing trusted import flows and historical rows are unaffected.
  if auth.uid() is null then return new; end if;
  if new.user_id is distinct from auth.uid() or new.deleting_at is not null then
    raise insufficient_privilege using message = 'Meldung gehört nicht zur Sitzung.';
  end if;
  if (new.latitude is null) <> (new.longitude is null)
     or (new.latitude is not null and not (new.latitude between -90 and 90
          and new.longitude between -180 and 180))
     or (new.latitude is null and coalesce(btrim(new.address), '') = '')
     or coalesce(btrim(new.category), '') = '' or coalesce(btrim(new.amount), '') = ''
     or char_length(new.address) > 350 or char_length(new.description) > 1000
     or char_length(new.municipality) > 120
     or greatest(char_length(new.category), char_length(new.subcategory), char_length(new.amount),
                 char_length(new.place_type), char_length(new.enviroment), char_length(new.danger_type),
                 char_length(new.suggested_authority)) > 160
  then raise check_violation using message = 'Bitte Fundort und Meldungsdaten prüfen.';
  end if;
  if new.suggested_authority is null
     and lower(btrim(new.municipality)) in ('nürnberg','nuernberg','nurnberg') then
    new.suggested_authority := case new.place_type
      when 'public' then 'ASN – Abfallwirtschaftsbetrieb Stadt Nürnberg'
      when 'park' then 'SÖR – Servicebetrieb Öffentlicher Raum'
      when 'private' then 'Umweltamt Nürnberg'
      when 'forest' then 'Umweltamt Nürnberg'
    end;
  end if;
  perform p0_private.consume('report', new.user_id, 5, 200);
  return new;
end;
$$;
create trigger trashwatch_p1_validate_report before insert on public.reports
for each row execute function p0_private.validate_report();

create function public.p0_consume(operation_name text, actor uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  case operation_name
    when 'upload' then perform p0_private.consume('upload', actor, 10, 300);
    else raise invalid_parameter_value;
  end case;
end;
$$;

create function public.p0_attach_photo(actor uuid, target bigint)
returns void language plpgsql security definer set search_path = '' as $$
declare object_name text := actor::text || '/' || target::text || '/photo.jpg';
begin
  perform 1 from public.reports where id = target and user_id = actor and deleting_at is null for update;
  if not found then raise sqlstate 'PT404' using message = 'Meldung nicht verfügbar.'; end if;
  if not exists (select 1 from storage.objects where bucket_id = 'report-images-clean-p1' and name = object_name)
  then raise sqlstate 'PT409' using message = 'Foto nicht verfügbar.'; end if;
  -- Serialize on the report, without requiring unique report_id or rewriting legacy photos.
  if not exists (select 1 from public.report_images where report_id = target and image_url = object_name and storage_bucket = 'report-images-clean-p1') then
    insert into public.report_images (report_id, image_url, image_type, storage_bucket)
      values (target, object_name, 'before', 'report-images-clean-p1');
  end if;
end;
$$;

create function p0_private.assert_photo_paths(actor uuid, target bigint) returns void
language plpgsql set search_path = '' as $$
begin
  if exists (
    select 1 from public.report_images i
    where i.image_url is not null
      and i.image_url !~ '^[0-9a-f-]{36}/[1-9][0-9]*/[a-zA-Z0-9_.-]+$'
  ) or exists (
    select 1 from public.report_images i
    where i.report_id = target and i.image_url is not null
      and (
        not starts_with(i.image_url, actor::text || '/' || target::text || '/')
        or i.image_url !~ '^[0-9a-f-]{36}/[1-9][0-9]*/[a-zA-Z0-9_.-]+$'
        or split_part(i.image_url, '/', 3) in ('.', '..')
      )
  ) or exists (
    select 1 from public.report_images i
    where i.report_id is distinct from target
      and starts_with(i.image_url, actor::text || '/' || target::text || '/')
  ) or exists (
    select 1 from storage.objects o
    where o.bucket_id in ('report-images', 'report-images-clean-p1')
      and starts_with(o.name, actor::text || '/' || target::text || '/')
      and (o.name !~ '^[0-9a-f-]{36}/[1-9][0-9]*/[a-zA-Z0-9_.-]+$'
           or split_part(o.name, '/', 3) in ('.', '..')
           or (
             (o.bucket_id = 'report-images' or o.name <> actor::text || '/' || target::text || '/photo.jpg')
             and not exists (
               select 1 from public.report_images i where i.report_id = target and i.image_url = o.name and i.storage_bucket = o.bucket_id
             )
           ))
  ) then
    raise sqlstate 'PT409' using message = 'Historische Fotozuordnung muss geprüft werden.';
  end if;
end;
$$;

create function public.p0_begin_delete(actor uuid, target bigint)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.reports where id = target and user_id = actor and deleting_at is null for update;
  if not found then return; end if;
  perform p0_private.assert_photo_paths(actor, target);
  update public.reports set deleting_at = now() where id = target;
end;
$$;

create function public.p0_photo_paths(actor uuid, target bigint)
returns table (bucket_id text, object_name text) language plpgsql security definer set search_path = '' as $$
begin
  if not exists (
    select 1 from public.reports where id = target and user_id = actor and deleting_at is not null
  ) then return; end if;
  perform p0_private.assert_photo_paths(actor, target);
  return query select o.bucket_id, o.name from storage.objects o
    where o.bucket_id in ('report-images', 'report-images-clean-p1')
      and starts_with(o.name, actor::text || '/' || target::text || '/')
    order by o.name, o.bucket_id limit 100;
end;
$$;

create function public.p0_finish_delete(actor uuid, target bigint)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.reports where id = target and user_id = actor and deleting_at is not null for update;
  if not found then return; end if;
  if exists (select 1 from public.p0_photo_paths(actor, target)) then
    raise sqlstate 'PT409' using message = 'Fotos werden noch gelöscht.';
  end if;
  -- Production FKs have no cascade.
  delete from public.report_images where report_id = target;
  delete from public.reports where id = target and user_id = actor;
end;
$$;

revoke execute on all functions in schema p0_private from public, anon, authenticated;
revoke execute on function public.p0_consume(text,uuid), public.p0_attach_photo(uuid,bigint),
  public.p0_begin_delete(uuid,bigint), public.p0_photo_paths(uuid,bigint), public.p0_finish_delete(uuid,bigint)
  from public, anon, authenticated;
grant execute on function public.p0_consume(text,uuid), public.p0_attach_photo(uuid,bigint),
  public.p0_begin_delete(uuid,bigint), public.p0_photo_paths(uuid,bigint), public.p0_finish_delete(uuid,bigint)
  to service_role;
commit;
