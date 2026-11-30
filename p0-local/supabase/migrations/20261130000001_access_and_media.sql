-- Security policies for the disposable P0 schema. Review against the target schema before reuse.
grant select on public.reports, public.report_images to authenticated;
grant select on public.reports, public.report_images to service_role;
grant update (deleting_at) on public.reports to service_role;
grant insert (user_id, latitude, longitude, address, category, amount, danger, description, municipality, place_type)
  on public.reports to authenticated;

create policy own_report_read on public.reports for select to authenticated
  using (user_id = (select auth.uid()) and deleting_at is null);
create policy own_report_create on public.reports for insert to authenticated
  with check (user_id = (select auth.uid()) and deleting_at is null);
create policy own_image_read on public.report_images for select to authenticated
  using (exists (select 1 from public.reports where reports.id = report_images.report_id));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('report-images', 'report-images', false, 1572864, array['image/jpeg']);

create policy own_report_object_read on storage.objects for select to authenticated
using (
  bucket_id = 'report-images' and exists (
    select 1 from public.report_images where image_url = objects.name
  )
);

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

create function p0_private.count_report() returns trigger language plpgsql set search_path = ''
security definer as $$
begin
  if new.user_id is distinct from auth.uid() then
    raise insufficient_privilege using message = 'Meldung gehört nicht zur Sitzung.';
  end if;
  perform p0_private.consume('report', new.user_id, 5, 200);
  return new;
end;
$$;
create trigger report_budget before insert on public.reports
for each row execute function p0_private.count_report();

create function public.p0_consume(operation_name text, actor uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  case operation_name
    when 'upload' then perform p0_private.consume('upload', actor, 10, 300);
    when 'geocode' then perform p0_private.consume('geocode', actor, 10, 300);
    else raise invalid_parameter_value;
  end case;
end;
$$;

-- Serialize Storage metadata writes with marking a report for deletion.
-- Binary objects are always written and removed through the Storage API.
create function p0_private.guard_report_object() returns trigger
language plpgsql security definer set search_path = '' as $$
declare parts text[];
begin
  if new.bucket_id = 'report-images' then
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

create function public.p0_attach_photo(actor uuid, target bigint)
returns void language plpgsql security definer set search_path = '' as $$
declare object_name text := actor::text || '/' || target::text || '/photo.jpg';
begin
  perform 1 from public.reports where id = target and user_id = actor and deleting_at is null for update;
  if not found then raise sqlstate 'PT404' using message = 'Meldung nicht verfügbar.'; end if;
  if not exists (select 1 from storage.objects where bucket_id = 'report-images' and name = object_name)
  then raise sqlstate 'PT409' using message = 'Foto nicht verfügbar.'; end if;
  insert into public.report_images (report_id, image_url)
    values (target, object_name) on conflict (report_id) do nothing;
end;
$$;

create function public.p0_finish_delete(actor uuid, target bigint)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.reports where id = target and user_id = actor and deleting_at is not null for update;
  if not found then return; end if;
  if exists (select 1 from storage.objects where bucket_id = 'report-images'
    and name = actor::text || '/' || target::text || '/photo.jpg')
  then raise sqlstate 'PT409' using message = 'Foto wird noch gelöscht.'; end if;
  delete from public.reports where id = target and user_id = actor;
end;
$$;

revoke execute on all functions in schema p0_private from public, anon, authenticated;
revoke execute on function public.p0_consume(text,uuid), public.p0_attach_photo(uuid,bigint),
  public.p0_finish_delete(uuid,bigint) from public, anon, authenticated;
grant execute on function public.p0_consume(text,uuid), public.p0_attach_photo(uuid,bigint),
  public.p0_finish_delete(uuid,bigint) to service_role;

create function public.p0_prune_usage()
returns void language sql security definer set search_path = '' as $$
  delete from p0_private.usage where day < (now() at time zone 'UTC')::date - 1;
$$;
revoke execute on function public.p0_prune_usage() from public, anon, authenticated;
grant execute on function public.p0_prune_usage() to service_role;
