-- Category-separated public leaderboard and admin visibility controls.
alter table public.guest_players
  add column if not exists leaderboard_hidden boolean not null default false;

create index if not exists guest_players_public_leaderboard_idx
  on public.guest_players(leaderboard_hidden,total_points desc,rounds_played asc);

-- Keep the existing guest_players aggregate total_points as the all-modes total.
-- Mode-specific totals are calculated from each mode's own guess table:
-- guest_guesses (cars), guest_property_guesses (properties),
-- guest_billionaire_guesses (billionaires).
