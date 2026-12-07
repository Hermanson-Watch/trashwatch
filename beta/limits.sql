revoke all on function public.consume_geocode_limit(uuid) from public, anon, authenticated;

create function public.beta_consume_geocode(actor uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not p0_private.beta_allowed(actor) then return false; end if;
  perform p0_private.consume('geocode', actor, 10, 300);
  if not public.consume_geocode_limit(actor) then raise sqlstate 'PT429'; end if;
  return true;
exception when sqlstate 'PT429' then
  return false;
end;
$$;
revoke all on function public.beta_consume_geocode(uuid) from public, anon, authenticated;
grant execute on function public.beta_consume_geocode(uuid) to service_role;

create or replace function public.p0_prune_usage()
returns void language sql security definer set search_path = '' as $$
  delete from p0_private.usage where day < (now() at time zone 'UTC')::date - 1;
  delete from public.geocode_limits where created_at < now() - interval '2 days';
  delete from p0_private.beta_login_attempts where started_at < now() - interval '2 days';
  delete from p0_private.beta_revoked_sessions r
    where r.revoked_at < now() - interval '2 days'
      and not exists (select 1 from auth.sessions s where s.id = r.session_id);
$$;

-- Bound the active dataset even if testers submit across many days.
create or replace function p0_private.count_report()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.user_id is distinct from auth.uid() or not p0_private.beta_allowed(new.user_id) then
    raise insufficient_privilege using message = 'Kein Zugriff auf die Testversion.';
  end if;
  perform pg_advisory_xact_lock(33531, 1);
  if (select count(*) from public.reports) >= 300 then
    raise sqlstate 'PT429' using message = 'Speicherlimit der Testversion erreicht.';
  end if;
  perform p0_private.consume('report', new.user_id, 5, 200);
  return new;
end;
$$;
