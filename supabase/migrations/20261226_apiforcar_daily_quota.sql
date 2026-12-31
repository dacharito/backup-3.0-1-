-- Daily APIforCar request quota: hard cap of 90 provider requests per UTC day.
create table if not exists public.apiforcar_daily_usage (
  usage_date date primary key,
  request_count integer not null default 0 check (request_count >= 0 and request_count <= 90),
  updated_at timestamptz not null default now()
);

alter table public.apiforcar_daily_usage enable row level security;
revoke all on public.apiforcar_daily_usage from anon, authenticated;
grant all on public.apiforcar_daily_usage to service_role;

create or replace function public.reserve_apiforcar_request(p_usage_date date)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  insert into public.apiforcar_daily_usage (usage_date, request_count, updated_at)
  values (p_usage_date, 1, now())
  on conflict (usage_date) do update
    set request_count = public.apiforcar_daily_usage.request_count + 1,
        updated_at = now()
    where public.apiforcar_daily_usage.request_count < 90
  returning request_count into v_count;

  return coalesce(v_count, 0);
end;
$$;

revoke all on function public.reserve_apiforcar_request(date) from public, anon, authenticated;
grant execute on function public.reserve_apiforcar_request(date) to service_role;
