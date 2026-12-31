-- Atomic multiplayer round resolution. Uses the same 1000 + up to 250 bonus scoring as single-player.
create or replace function public.resolve_multiplayer_round(p_room_id uuid, p_round_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_round public.multiplayer_room_rounds%rowtype;
  v_price numeric(12,2);
  v_missing integer;
  v_total integer;
  v_next integer;
begin
  select * into v_round
  from public.multiplayer_room_rounds
  where id = p_round_id and room_id = p_room_id
  for update;
  if not found then raise exception 'Рундът не е намерен.'; end if;
  if v_round.revealed_at is not null then
    return jsonb_build_object('resolved', true, 'alreadyResolved', true);
  end if;

  select count(*) into v_missing
  from public.multiplayer_room_players p
  where p.room_id = p_room_id and p.is_disqualified = false
    and not exists (
      select 1 from public.multiplayer_room_guesses g
      where g.room_round_id = p_round_id and g.guest_id = p.guest_id
    );
  if v_missing > 0 and now() < v_round.deadline_at then
    return jsonb_build_object('resolved', false, 'waitingForPlayers', v_missing);
  end if;

  insert into public.multiplayer_room_guesses(room_round_id, guest_id, guess_eur, points, timed_out)
  select p_round_id, p.guest_id, null, 0, true
  from public.multiplayer_room_players p
  where p.room_id = p_room_id and p.is_disqualified = false
    and not exists (
      select 1 from public.multiplayer_room_guesses g
      where g.room_round_id = p_round_id and g.guest_id = p.guest_id
    )
  on conflict (room_round_id, guest_id) do nothing;

  select l.price_eur into v_price from public.listings l where l.id = v_round.listing_id;
  if v_price is null then raise exception 'Липсва реална цена за автомобила.'; end if;

  update public.multiplayer_room_guesses g
  set points = case when g.timed_out or g.guess_eur is null then 0
    else greatest(0, round(1000 * (1 - (abs(g.guess_eur - v_price) / v_price) * 2))::integer)
      + case when abs(g.guess_eur - v_price) / v_price < 0.03 then 250 else 0 end
    end
  where g.room_round_id = p_round_id;

  insert into public.multiplayer_room_results(room_id, guest_id, total_points, completed_rounds, is_disqualified, updated_at)
  select p_room_id, p.guest_id, coalesce(g.points, 0), 1, p.is_disqualified, now()
  from public.multiplayer_room_players p
  left join public.multiplayer_room_guesses g
    on g.room_round_id = p_round_id and g.guest_id = p.guest_id
  where p.room_id = p_room_id
  on conflict (room_id, guest_id) do update
    set total_points = multiplayer_room_results.total_points + excluded.total_points,
        completed_rounds = multiplayer_room_results.completed_rounds + 1,
        is_disqualified = excluded.is_disqualified,
        updated_at = now();

  update public.multiplayer_room_rounds
  set revealed_at = now(), actual_price_eur = v_price
  where id = p_round_id and revealed_at is null;

  v_next := v_round.round_number + 1;
  if v_next > 10 then
    with ranked as (
      select guest_id, row_number() over (order by total_points desc, guest_id) as place
      from public.multiplayer_room_results
      where room_id = p_room_id and is_disqualified = false
    )
    update public.multiplayer_room_results r
    set final_place = ranked.place
    from ranked
    where r.room_id = p_room_id and r.guest_id = ranked.guest_id;
    update public.multiplayer_rooms
    set status = 'finished', current_round = 10, finished_at = now()
    where id = p_room_id and status = 'playing';
  else
    update public.multiplayer_room_rounds
    set started_at = now(), deadline_at = now() + interval '30 seconds'
    where room_id = p_room_id and round_number = v_next;
    update public.multiplayer_rooms set current_round = v_round.round_number
    where id = p_room_id and status = 'playing';
  end if;

  return jsonb_build_object('resolved', true, 'round', v_round.round_number, 'price', v_price);
end;
$$;
revoke all on function public.resolve_multiplayer_round(uuid,uuid) from public, anon, authenticated;
grant execute on function public.resolve_multiplayer_round(uuid,uuid) to service_role;
