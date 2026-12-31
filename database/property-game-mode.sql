-- Property mode: separate guesses linked to properties, same guest profile and Classic scoring.
create table if not exists public.guest_property_guesses (
 id uuid primary key default gen_random_uuid(),
 guest_id uuid not null references public.guest_players(id) on delete cascade,
 property_id uuid not null references public.properties(id),
 request_id uuid not null,
 guess_eur numeric(14,2) not null check (guess_eur > 0),
 points integer not null default 0,
 difference_percent numeric(8,3) not null,
 created_at timestamptz not null default now(),
 constraint guest_property_guesses_request_unique unique(guest_id,request_id)
);
create index if not exists guest_property_guesses_guest_created_idx on public.guest_property_guesses(guest_id,created_at desc);
alter table public.guest_property_guesses enable row level security;
grant select,insert,update,delete on public.guest_property_guesses to service_role;

create or replace function public.submit_guest_property_guess(
 p_guest_id uuid,p_token_hash text,p_property_id uuid,p_guess_eur numeric,p_request_id uuid
) returns jsonb language plpgsql security definer set search_path=public as $$
declare v_guest public.guest_players%rowtype; v_price numeric(14,2); v_diff numeric(8,5); v_points integer; v_streak integer;
begin
 select * into v_guest from public.guest_players where id=p_guest_id and token_hash=p_token_hash for update;
 if not found then raise exception 'Невалиден гост профил.'; end if;
 if p_guess_eur is null or p_guess_eur<=0 then raise exception 'Невалидна прогноза.'; end if;
 select price_eur into v_price from public.properties where id=p_property_id and status='published';
 if v_price is null then raise exception 'Имотът вече не е наличен.'; end if;
 v_diff:=abs(p_guess_eur-v_price)/v_price;
 v_points:=greatest(0,round(1000*(1-v_diff*2))::integer);
 if v_diff<0.03 then v_points:=v_points+250; end if;
 insert into public.guest_property_guesses(guest_id,property_id,request_id,guess_eur,points,difference_percent)
 values(p_guest_id,p_property_id,p_request_id,p_guess_eur,v_points,v_diff*100);
 update public.guest_players set total_points=total_points+v_points,rounds_played=rounds_played+1,
 streak=case when v_diff<=0.10 then streak+1 else 0 end,
 best_streak=greatest(best_streak,case when v_diff<=0.10 then streak+1 else 0 end),updated_at=now()
 where id=p_guest_id returning streak into v_streak;
 return jsonb_build_object('points',v_points,'diff',v_diff,'price',v_price,'streak',coalesce(v_streak,0));
end; $$;
revoke all on function public.submit_guest_property_guess(uuid,text,uuid,numeric,uuid) from public,anon,authenticated;
grant execute on function public.submit_guest_property_guess(uuid,text,uuid,numeric,uuid) to service_role;
