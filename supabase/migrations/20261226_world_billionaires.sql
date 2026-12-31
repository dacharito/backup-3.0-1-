-- World Billionaires game mode; scores are added to the existing guest leaderboard.
create table if not exists public.guest_billionaire_guesses (
  id uuid primary key default gen_random_uuid(),
  guest_id uuid not null references public.guest_players(id) on delete cascade,
  request_id uuid not null,
  profile_uri text not null,
  guess_usd numeric(18,2) not null check (guess_usd > 0),
  actual_usd numeric(18,2) not null check (actual_usd > 0),
  points integer not null default 0,
  difference_percent numeric(10,4) not null,
  created_at timestamptz not null default now(),
  constraint guest_billionaire_guesses_request_unique unique (guest_id, request_id)
);
create index if not exists guest_billionaire_guesses_guest_created_idx
  on public.guest_billionaire_guesses(guest_id, created_at desc);
alter table public.guest_billionaire_guesses enable row level security;
revoke all on public.guest_billionaire_guesses from anon, authenticated;
grant select, insert, update, delete on public.guest_billionaire_guesses to service_role;

create or replace function public.submit_guest_billionaire_guess(
  p_guest_id uuid,
  p_token_hash text,
  p_profile_uri text,
  p_guess_usd numeric,
  p_actual_usd numeric,
  p_request_id uuid
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_guest public.guest_players%rowtype;
  v_diff numeric(10,6);
  v_points integer;
  v_streak integer;
begin
  select * into v_guest from public.guest_players
   where id = p_guest_id and token_hash = p_token_hash for update;
  if not found then raise exception 'Невалиден гост профил.'; end if;
  if p_guess_usd is null or p_guess_usd <= 0 or p_actual_usd is null or p_actual_usd <= 0 then
    raise exception 'Невалидна прогноза.';
  end if;
  v_diff := abs(p_guess_usd - p_actual_usd) / p_actual_usd;
  v_points := greatest(0, round(1000 * (1 - v_diff * 2))::integer);
  if v_diff < 0.03 then v_points := v_points + 250; end if;

  insert into public.guest_billionaire_guesses(guest_id, request_id, profile_uri, guess_usd, actual_usd, points, difference_percent)
  values(p_guest_id, p_request_id, p_profile_uri, p_guess_usd, p_actual_usd, v_points, v_diff * 100);

  update public.guest_players
  set total_points = total_points + v_points,
      rounds_played = rounds_played + 1,
      streak = case when v_diff <= 0.10 then streak + 1 else 0 end,
      best_streak = greatest(best_streak, case when v_diff <= 0.10 then streak + 1 else 0 end),
      updated_at = now()
  where id = p_guest_id
  returning streak into v_streak;

  return jsonb_build_object('points', v_points, 'diff', v_diff, 'streak', coalesce(v_streak, 0));
end;
$$;
revoke all on function public.submit_guest_billionaire_guess(uuid,text,text,numeric,numeric,uuid) from public, anon, authenticated;
grant execute on function public.submit_guest_billionaire_guess(uuid,text,text,numeric,numeric,uuid) to service_role;
