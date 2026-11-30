-- Synthetic baseline derived from the browser contract. Apply only to a disposable local stack.
create table public.reports (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id),
  report_number text not null unique default ('TW-' || gen_random_uuid()),
  status text not null default 'submitted' check (status in ('submitted','in_progress','resolved','closed')),
  created_at timestamptz not null default now(),
  latitude double precision,
  longitude double precision,
  address text not null default '' check (char_length(address) <= 350),
  category text not null check (category in ('Wilder Müll','Hausmüll','Sperrmüll','Elektroschrott','Bauschutt','Plastik','Gefahrstoffe','Sonstiges')),
  amount text not null check (amount in ('Kleine Menge','Mehrere Müllsäcke','Große Ablagerung')),
  danger boolean not null default false,
  description text not null default '' check (char_length(description) <= 1000),
  municipality text check (char_length(municipality) <= 120),
  place_type text check (place_type in ('public','park','private','forest','unknown')),
  suggested_authority text generated always as (
    case when lower(btrim(municipality)) in ('nürnberg','nuernberg','nurnberg') then
      case place_type
        when 'public' then 'ASN – Abfallwirtschaftsbetrieb Stadt Nürnberg'
        when 'park' then 'SÖR – Servicebetrieb Öffentlicher Raum'
        when 'private' then 'Umweltamt Nürnberg'
        when 'forest' then 'Umweltamt Nürnberg'
      end
    end
  ) stored,
  deleting_at timestamptz,
  check ((latitude is null and longitude is null)
    or (latitude is not null and longitude is not null
        and latitude between -90 and 90 and longitude between -180 and 180)),
  check (btrim(address) <> '' or latitude is not null)
);
create index reports_owner_list on public.reports (user_id, id desc);
create index reports_deletion_queue on public.reports (deleting_at) where deleting_at is not null;

create table public.report_images (
  report_id bigint references public.reports(id) on delete cascade primary key,
  image_url text not null unique,
  image_type text not null default 'before' check (image_type = 'before')
);

alter table public.reports enable row level security;
alter table public.report_images enable row level security;
revoke all on public.reports, public.report_images from public, anon, authenticated;
