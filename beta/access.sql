-- Apply only after the clean P0 migrations, to a dedicated test database.
create table p0_private.beta_testers (
  user_id uuid primary key references auth.users(id) on delete cascade
);
alter table p0_private.beta_testers enable row level security;
revoke all on p0_private.beta_testers from public, anon, authenticated;

create function p0_private.beta_allowed(actor uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from p0_private.beta_testers t join auth.users u on u.id = t.user_id
    where t.user_id = actor and not u.is_anonymous
  );
$$;
revoke all on function p0_private.beta_allowed(uuid) from public, anon, authenticated;

create function p0_private.beta_current_tester()
returns boolean language sql stable security definer set search_path = '' as $$
  select p0_private.beta_allowed(auth.uid());
$$;
grant usage on schema p0_private to authenticated;
revoke all on function p0_private.beta_current_tester() from public, anon, authenticated;
grant execute on function p0_private.beta_current_tester() to authenticated;

create function public.beta_can_access()
returns boolean language sql stable set search_path = '' as $$
  select p0_private.beta_current_tester();
$$;
revoke all on function public.beta_can_access() from public, anon, authenticated;
grant execute on function public.beta_can_access() to authenticated;

create function public.beta_service_check(actor uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select p0_private.beta_allowed(actor);
$$;
revoke all on function public.beta_service_check(uuid) from public, anon, authenticated;
grant execute on function public.beta_service_check(uuid) to service_role;

alter policy own_report_read on public.reports
  using ((select public.beta_can_access()) and user_id = (select auth.uid()) and deleting_at is null);
alter policy own_report_create on public.reports
  with check ((select public.beta_can_access()) and user_id = (select auth.uid()) and deleting_at is null);
-- Image metadata inherits report ownership. Bytes are served through the authorized Edge route.
drop policy own_report_object_read on storage.objects;

create table public.geocode_limits (
  bucket text primary key,
  hits integer not null default 0,
  created_at timestamptz not null default now()
);
alter table public.geocode_limits enable row level security;
revoke all on public.geocode_limits from public, anon, authenticated;
