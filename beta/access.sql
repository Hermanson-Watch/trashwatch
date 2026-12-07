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

-- Revocation is authoritative for both direct Supabase APIs and the Worker.
-- It is intentionally stored in the dedicated beta DB; never production.
create table p0_private.beta_revoked_sessions (
  session_id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  revoked_at timestamptz not null default now()
);
alter table p0_private.beta_revoked_sessions enable row level security;
revoke all on p0_private.beta_revoked_sessions from public, anon, authenticated;

create function p0_private.beta_session_valid(actor uuid, session_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select actor is not null and session_id is not null
    and exists (select 1 from auth.sessions s
      where s.id = session_id and s.user_id = actor
        and (s.not_after is null or s.not_after > now()))
    and not exists (select 1 from p0_private.beta_revoked_sessions x
      where x.session_id = session_id);
$$;
revoke all on function p0_private.beta_session_valid(uuid,uuid) from public, anon, authenticated;

create function p0_private.beta_token_age_valid(issued_at bigint)
returns boolean language sql stable set search_path = '' as $$
  select issued_at is not null
    and extract(epoch from now()) - issued_at between 0 and 900;
$$;
revoke all on function p0_private.beta_token_age_valid(bigint) from public, anon, authenticated;

create function p0_private.beta_current_tester()
returns boolean language sql stable security definer set search_path = '' as $$
  select p0_private.beta_allowed(auth.uid())
    and p0_private.beta_session_valid(auth.uid(),
      nullif(auth.jwt()->>'session_id','')::uuid)
    and p0_private.beta_token_age_valid(
      nullif(auth.jwt()->>'iat','')::bigint);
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

-- Only the service-role backend may check an already verified actor and JWT session.
create function public.beta_service_check(actor uuid, session_id uuid, issued_at bigint)
returns boolean language sql stable security definer set search_path = '' as $$
  select p0_private.beta_allowed(actor)
    and p0_private.beta_session_valid(actor, session_id)
    and p0_private.beta_token_age_valid(issued_at);
$$;
revoke all on function public.beta_service_check(uuid,uuid,bigint) from public, anon, authenticated;
grant execute on function public.beta_service_check(uuid,uuid,bigint) to service_role;

-- Called with the user's JWT BEFORE Auth logout. API and Storage RLS
-- then block the same token immediately, regardless of JWT expiry.
create function public.beta_revoke_current_session()
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  sid uuid := nullif(auth.jwt()->>'session_id','')::uuid;
begin
  if actor is null or sid is null then return false; end if;
  if not p0_private.beta_session_valid(actor,sid) then return false; end if;
  insert into p0_private.beta_revoked_sessions(session_id,user_id)
    values (sid,actor) on conflict (session_id) do nothing;
  return true;
end;
$$;
revoke all on function public.beta_revoke_current_session() from public, anon, authenticated;
grant execute on function public.beta_revoke_current_session() to authenticated;

-- Strong cross-location brute-force guard in Postgres, not just per-POP.
-- Only service_role can consume a SHA-256 HMAC fingerprint created by Worker.
create table p0_private.beta_login_attempts (
  fingerprint text primary key,
  started_at timestamptz not null default now(),
  attempts integer not null default 1
);
alter table p0_private.beta_login_attempts enable row level security;
revoke all on p0_private.beta_login_attempts from public, anon, authenticated;

create function public.beta_consume_login(fingerprint text, maximum integer)
returns boolean language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if fingerprint !~ '^[a-f0-9]{64}$' or maximum not in (5,30,300) then return false; end if;
  insert into p0_private.beta_login_attempts as a(fingerprint,started_at,attempts)
    values(fingerprint,now(),1)
  on conflict on constraint beta_login_attempts_pkey do update
    set started_at = case when a.started_at < now() - interval '15 minutes'
      then now() else a.started_at end,
        attempts = case when a.started_at < now() - interval '15 minutes'
      then 1 else a.attempts + 1 end
  where a.started_at < now() - interval '15 minutes' or a.attempts < maximum
  returning attempts into n;
  return coalesce(n <= maximum,false);
end;
$$;
revoke all on function public.beta_consume_login(text,integer) from public, anon, authenticated;
grant execute on function public.beta_consume_login(text,integer) to service_role;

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
