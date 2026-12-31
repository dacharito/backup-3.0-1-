
-- Познай цената: Supabase schema. Run in Supabase SQL Editor.
create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  role text not null default 'player' check (role in ('player','admin')),
  total_points integer not null default 0,
  rounds_played integer not null default 0,
  streak integer not null default 0,
  best_streak integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.listings (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  subtitle text,
  category text not null check (category in ('Автомобили','Имоти','Техника','Други')),
  details text[] not null default '{}',
  price_eur numeric(12,2) not null check (price_eur > 0),
  image_url text,
  source_name text,
  source_url text,
  source_external_id text,
  status text not null default 'draft' check (status in ('draft','published','archived')),
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  verified_at timestamptz,
  expires_at timestamptz
);

create table if not exists public.guesses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  listing_id uuid not null references public.listings(id),
  guess_eur numeric(12,2) not null check (guess_eur > 0),
  points integer not null default 0,
  difference_percent numeric(8,3) not null,
  created_at timestamptz not null default now()
);

create unique index if not exists listings_source_external_unique on public.listings(source_name, source_external_id);
create index if not exists listings_status_category_idx on public.listings(status,category);
create index if not exists guesses_user_created_idx on public.guesses(user_id,created_at desc);
create index if not exists guesses_listing_idx on public.guesses(listing_id);

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles(id,display_name)
  values(new.id, coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email,'@',1)))
  on conflict (id) do nothing;
  return new;
end; $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
for each row execute procedure public.handle_new_user();


-- Score and store a guess atomically on the server. Clients cannot award themselves points.
create or replace function public.submit_guess(p_listing_id uuid, p_guess_eur numeric)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := auth.uid();
  v_price numeric(12,2);
  v_diff numeric(8,3);
  v_points integer;
  v_streak integer;
begin
  if v_user is null then raise exception 'Трябва да влезеш в профила си.'; end if;
  if p_guess_eur is null or p_guess_eur <= 0 then raise exception 'Невалидна прогноза.'; end if;
  select price_eur into v_price from public.listings
    where id = p_listing_id and status = 'published';
  if v_price is null then raise exception 'Обявата не е налична.'; end if;

  v_diff := abs(p_guess_eur - v_price) / v_price * 100;
  v_points := greatest(0, round(1000 * (1 - (v_diff / 100) * 2))::integer);
  if v_diff < 3 then v_points := v_points + 250; end if;

  insert into public.guesses(user_id, listing_id, guess_eur, points, difference_percent)
  values(v_user, p_listing_id, p_guess_eur, v_points, v_diff);

  update public.profiles
  set total_points = total_points + v_points,
      rounds_played = rounds_played + 1,
      streak = case when v_diff <= 10 then streak + 1 else 0 end,
      best_streak = greatest(best_streak, case when v_diff <= 10 then streak + 1 else 0 end)
  where id = v_user
  returning streak into v_streak;

  return jsonb_build_object('points',v_points,'difference_percent',v_diff,'price_eur',v_price,'streak',coalesce(v_streak,0));
end; $$;

create or replace view public.leaderboard as
select id, display_name, total_points, rounds_played, streak, best_streak
from public.profiles
order by total_points desc, rounds_played asc;

alter table public.profiles enable row level security;
alter table public.listings enable row level security;
alter table public.guesses enable row level security;

create policy "Profiles are publicly readable for leaderboard" on public.profiles
for select using (true);
create policy "Users update own profile basic fields" on public.profiles
for update using (auth.uid() = id) with check (auth.uid() = id and role = (select p.role from public.profiles p where p.id = auth.uid()));
create policy "Published listings are readable" on public.listings
for select using (status = 'published' or exists(select 1 from public.profiles p where p.id=auth.uid() and p.role='admin'));
create policy "Admins insert listings" on public.listings
for insert with check (exists(select 1 from public.profiles p where p.id=auth.uid() and p.role='admin'));
create policy "Admins update listings" on public.listings
for update using (exists(select 1 from public.profiles p where p.id=auth.uid() and p.role='admin'))
with check (exists(select 1 from public.profiles p where p.id=auth.uid() and p.role='admin'));
create policy "Users read own guesses" on public.guesses
for select using (auth.uid() = user_id);
create policy "Users insert own guesses" on public.guesses
for insert with check (auth.uid() = user_id and exists(select 1 from public.listings l where l.id=listing_id and l.status='published'));

grant select on public.leaderboard to anon, authenticated;
grant select on public.listings to anon, authenticated;
grant select on public.profiles to anon, authenticated;
grant select on public.guesses to authenticated;
revoke insert on public.guesses from authenticated;
grant update on public.profiles to authenticated;
grant insert,update on public.listings to authenticated;
grant execute on function public.submit_guess(uuid,numeric) to authenticated;
