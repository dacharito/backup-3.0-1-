-- Daily challenge: five shared cars per calendar day, one guess per player and slot.
create table if not exists public.daily_challenge_guesses (
  id uuid primary key default gen_random_uuid(),
  challenge_date date not null,
  slot smallint not null check (slot between 1 and 5),
  guest_id uuid not null references public.guest_players(id) on delete cascade,
  listing_id uuid not null references public.listings(id),
  guess_eur numeric(12,2) not null check (guess_eur > 0),
  points integer not null default 0,
  difference_percent numeric(8,3) not null,
  created_at timestamptz not null default now(),
  unique(challenge_date, slot, guest_id)
);
create index if not exists daily_challenge_date_points_idx
  on public.daily_challenge_guesses(challenge_date, guest_id, points desc);
alter table public.daily_challenge_guesses enable row level security;
revoke all on public.daily_challenge_guesses from anon, authenticated;
grant select, insert, update, delete on public.daily_challenge_guesses to service_role;
