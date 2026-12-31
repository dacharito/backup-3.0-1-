-- Run once in Supabase SQL Editor before using /admin/properties.
create table if not exists public.properties (
  id uuid primary key default gen_random_uuid(),
  external_id text not null unique,
  title text not null,
  price_eur numeric(14,2) not null,
  area_sqm numeric(12,2),
  location text,
  property_type text,
  description text,
  image_urls text[] not null default '{}',
  source_url text,
  source_name text not null default 'Imoti.bg',
  status text not null default 'draft' check (status in ('draft','published','archived')),
  raw_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists properties_status_created_idx on public.properties(status, created_at desc);
alter table public.properties enable row level security;

create table if not exists public.scrappa_api_usage (
  usage_month date primary key,
  request_count integer not null default 0 check (request_count >= 0),
  updated_at timestamptz not null default now()
);
alter table public.scrappa_api_usage enable row level security;

create or replace function public.reserve_scrappa_request(p_usage_month date)
returns integer language plpgsql security definer set search_path = public as $$
declare current_count integer;
begin
  insert into public.scrappa_api_usage(usage_month, request_count) values (p_usage_month, 0)
  on conflict (usage_month) do nothing;
  update public.scrappa_api_usage
    set request_count = request_count + 1, updated_at = now()
    where usage_month = p_usage_month and request_count < 500
    returning request_count into current_count;
  return coalesce(current_count, 0);
end;
$$;

create or replace function public.release_scrappa_request(p_usage_month date)
returns void language sql security definer set search_path = public as $$
  update public.scrappa_api_usage
  set request_count = greatest(0, request_count - 1), updated_at = now()
  where usage_month = p_usage_month;
$$;

revoke all on function public.reserve_scrappa_request(date) from public, anon, authenticated;
revoke all on function public.release_scrappa_request(date) from public, anon, authenticated;
grant execute on function public.reserve_scrappa_request(date) to service_role;
grant execute on function public.release_scrappa_request(date) to service_role;
