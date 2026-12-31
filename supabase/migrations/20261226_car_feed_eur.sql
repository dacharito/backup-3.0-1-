-- Migration for an existing installation. Run once in Supabase SQL Editor.
drop function if exists public.submit_guess(uuid,numeric);
alter table public.listings add column if not exists source_external_id text;
alter table public.guesses add column if not exists guess_eur numeric(12,2);
update public.guesses set guess_eur = round(guess_bgn / 1.95583, 2) where guess_eur is null;
alter table public.guesses alter column guess_eur set not null;
alter table public.guesses drop column guess_bgn;
-- Current starter stored amounts in BGN. Convert existing values to EUR using the fixed conversion rate.
alter table public.listings add column if not exists price_eur numeric(12,2);
update public.listings set price_eur = round(price_bgn / 1.95583, 2) where price_eur is null;
alter table public.listings alter column price_eur set not null;
alter table public.listings drop constraint if exists listings_price_eur_positive;
alter table public.listings add constraint listings_price_eur_positive check (price_eur > 0);
alter table public.listings drop column price_bgn;
create unique index if not exists listings_source_external_unique on public.listings(source_name, source_external_id);

create or replace function public.submit_guess(p_listing_id uuid, p_guess_eur numeric)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_user uuid := auth.uid(); v_price numeric(12,2); v_diff numeric(8,3); v_points integer; v_streak integer;
begin
 if v_user is null then raise exception 'Трябва да влезеш в профила си.'; end if;
 if p_guess_eur is null or p_guess_eur <= 0 then raise exception 'Невалидна прогноза.'; end if;
 select price_eur into v_price from public.listings where id=p_listing_id and status='published';
 if v_price is null then raise exception 'Обявата не е налична.'; end if;
 v_diff := abs(p_guess_eur-v_price)/v_price*100;
 v_points := greatest(0, round(1000*(1-(v_diff/100)*2))::integer);
 if v_diff < 3 then v_points := v_points+250; end if;
 insert into public.guesses(user_id,listing_id,guess_eur,points,difference_percent) values(v_user,p_listing_id,p_guess_eur,v_points,v_diff);
 update public.profiles set total_points=total_points+v_points, rounds_played=rounds_played+1, streak=case when v_diff<=10 then streak+1 else 0 end, best_streak=greatest(best_streak,case when v_diff<=10 then streak+1 else 0 end) where id=v_user returning streak into v_streak;
 return jsonb_build_object('points',v_points,'difference_percent',v_diff,'price_eur',v_price,'streak',coalesce(v_streak,0));
end; $$;
grant execute on function public.submit_guess(uuid,numeric) to authenticated;
