-- Username + password login for existing leaderboard players.
-- Password hashes are generated server-side with scrypt; raw passwords are never stored.
alter table public.guest_players add column if not exists password_hash text;
