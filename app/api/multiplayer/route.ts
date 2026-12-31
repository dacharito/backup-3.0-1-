import { NextRequest, NextResponse } from "next/server";
import { createHash, randomInt } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

export const runtime = "nodejs";
const ROUND_SECONDS = 30;
const TOTAL_ROUNDS = 10;

type Body = { action?: string; guestId?: string; token?: string; mode?: "1v1" | "1v1v1"; visibility?: "private" | "public"; code?: string; roomId?: string; ready?: boolean; guess?: number };
function db() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Сървърът не е конфигуриран.");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}
function fail(message: string, status = 400) { return NextResponse.json({ error: message }, { status }); }
function roomCode() { const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; return Array.from({ length: 6 }, () => chars[randomInt(chars.length)]).join(""); }
async function playerFor(supabase: ReturnType<typeof db>, body: Body) {
  if (!body.guestId || !body.token || body.token.length < 20) return null;
  const tokenHash = createHash("sha256").update(body.token).digest("hex");
  const { data } = await supabase.from("guest_players").select("id,display_name,token_hash").eq("id", body.guestId).eq("token_hash", tokenHash).maybeSingle();
  return data || null;
}
async function resolveRound(supabase: ReturnType<typeof db>, roomId: string, roundId: string) {
  const { error } = await supabase.rpc("resolve_multiplayer_round", { p_room_id: roomId, p_round_id: roundId });
  if (error) throw new Error(error.message);
}

export async function GET(request: NextRequest) {
  try {
    const supabase = db();
    // A room lookup must not fall through to the public-room list.
    // The list is returned only for an explicit list action or when no roomId is supplied.
    const requestedAction = request.nextUrl.searchParams.get("action");
    const requestedRoomId = request.nextUrl.searchParams.get("roomId");
    const action = requestedAction || (requestedRoomId ? "room" : "list");
    if (action === "list") {
      const { data, error } = await supabase.from("multiplayer_rooms").select("id,code,mode,visibility,status,created_at,multiplayer_room_players(guest_id,seat,is_ready,guest_players(display_name))").eq("visibility", "public").eq("status", "waiting").order("created_at", { ascending: false }).limit(30);
      if (error) return fail(error.message, 500);
      return NextResponse.json({ rooms: data || [] });
    }
    const roomId = request.nextUrl.searchParams.get("roomId");
    const guestId = request.nextUrl.searchParams.get("guestId");
    const token = request.nextUrl.searchParams.get("token");
    if (!roomId || !guestId || !token) return fail("Липсва информация за стаята или профила.");
    const player = await playerFor(supabase, { guestId, token });
    if (!player) return fail("Профилът не е валиден. Влез отново.", 401);
    const { data: membership } = await supabase.from("multiplayer_room_players").select("guest_id").eq("room_id", roomId).eq("guest_id", guestId).maybeSingle();
    if (!membership) return fail("Не си участник в тази стая.", 403);
    const { data: room, error } = await supabase.from("multiplayer_rooms").select("id,code,mode,visibility,status,current_round,host_guest_id,started_at,finished_at,multiplayer_room_players(guest_id,seat,is_ready,is_connected,is_disqualified,guest_players(display_name)),multiplayer_room_rounds(id,round_number,listing_id,started_at,deadline_at,revealed_at,actual_price_eur,multiplayer_room_guesses(guest_id,guess_eur,points,timed_out))").eq("id", roomId).maybeSingle();
    if (error || !room) return fail("Стаята не е намерена.", 404);
    const rounds = (room.multiplayer_room_rounds || []) as any[];
    const current = rounds.find(r => r.round_number === room.current_round + 1) || rounds.find(r => !r.revealed_at);
    if (room.status === "playing" && current && !current.revealed_at) await resolveRound(supabase, roomId, current.id);
    const { data: refreshed } = await supabase.from("multiplayer_rooms").select("id,code,mode,visibility,status,current_round,host_guest_id,started_at,finished_at,multiplayer_room_players(guest_id,seat,is_ready,is_connected,is_disqualified,guest_players(display_name)),multiplayer_room_rounds(id,round_number,listing_id,started_at,deadline_at,revealed_at,actual_price_eur,multiplayer_room_guesses(guest_id,guess_eur,points,timed_out))").eq("id", roomId).maybeSingle();
    const r = refreshed || room;
    const visibleRounds = (r.multiplayer_room_rounds || []).map((round: any) => ({ ...round, actual_price_eur: round.revealed_at ? round.actual_price_eur : null }));
    const currentRound = visibleRounds.find((x: any) => x.round_number === r.current_round + 1) || visibleRounds.find((x: any) => !x.revealed_at);
    const listingIds = [...new Set(visibleRounds.map((x: any) => x.listing_id).filter(Boolean))];
    const { data: roundListings, error: listingsError } = listingIds.length
      ? await supabase.from("listings").select("id,title,subtitle,details,image_urls,image_url,price_eur").in("id", listingIds)
      : { data: [], error: null as any };
    if (listingsError) return fail(listingsError.message, 500);
    const listingById = new Map((roundListings || []).map((x: any) => [x.id, x]));
    const roundsWithCars = visibleRounds.map((x: any) => {
      const listing: any = listingById.get(x.listing_id) || null;
      return {
        ...x,
        car: listing ? {
          ...listing,
          image_urls: Array.isArray(listing.image_urls)
            ? listing.image_urls.filter((url: unknown) => typeof url === "string" && url.trim()).slice(0, 20)
            : []
        } : null
      };
    });
    const currentWithCar = roundsWithCars.find((x: any) => x.id === currentRound?.id) || currentRound;
    const car = currentWithCar?.car || null;
    const { data: results } = await supabase.from("multiplayer_room_results").select("guest_id,total_points,completed_rounds,is_disqualified,final_place,guest_players(display_name)").eq("room_id", roomId).order("total_points", { ascending: false });
    return NextResponse.json({ room: { ...r, multiplayer_room_rounds: roundsWithCars }, currentRound: currentWithCar, car, results: results || [] });
  } catch (e) { return fail(e instanceof Error ? e.message : "Сървърна грешка.", 500); }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({})) as Body;
    const supabase = db();
    const player = await playerFor(supabase, body);
    if (!player) return fail("Профилът не е валиден. Влез отново.", 401);
    const action = body.action || "";
    if (action === "create") {
      const mode = body.mode === "1v1v1" ? "1v1v1" : "1v1";
      const visibility = body.visibility === "public" ? "public" : "private";
      let code = roomCode();
      for (let i=0;i<5;i++) { const { data: exists } = await supabase.from("multiplayer_rooms").select("id").eq("code", code).maybeSingle(); if (!exists) break; code = roomCode(); }
      const { data: room, error } = await supabase.from("multiplayer_rooms").insert({ code, host_guest_id: player.id, mode, visibility }).select("id,code,mode,visibility,status").single();
      if (error || !room) return fail(error?.message || "Не успяхме да създадем стаята.", 500);
      const { error: joinError } = await supabase.from("multiplayer_room_players").insert({ room_id: room.id, guest_id: player.id, seat: 1, is_ready: true });
      if (joinError) return fail(joinError.message, 500);
      return NextResponse.json({ room });
    }
    if (action === "join") {
      const code = (body.code || "").toUpperCase().trim();
      if (!code) return fail("Въведи код на стаята.");
      const { data: room } = await supabase.from("multiplayer_rooms").select("id,code,mode,status,visibility").eq("code", code).eq("status", "waiting").maybeSingle();
      if (!room) return fail("Стаята не е намерена или вече е започнала.", 404);
      const { data: existing } = await supabase.from("multiplayer_room_players").select("guest_id").eq("room_id", room.id).eq("guest_id", player.id).maybeSingle();
      if (existing) return NextResponse.json({ room });
      const { data: members } = await supabase.from("multiplayer_room_players").select("seat").eq("room_id", room.id);
      const capacity = room.mode === "1v1" ? 2 : 3;
      if ((members || []).length >= capacity) return fail("Стаята е пълна.");
      const used = new Set((members || []).map(x => x.seat));
      const seat = [1,2,3].find(x => !used.has(x));
      const { error } = await supabase.from("multiplayer_room_players").insert({ room_id: room.id, guest_id: player.id, seat, is_ready: false });
      if (error) return fail(error.message, 500);
      return NextResponse.json({ room });
    }
    if (!body.roomId) return fail("Липсва стая.");
    const roomId = body.roomId;
    const { data: room } = await supabase.from("multiplayer_rooms").select("*").eq("id", roomId).maybeSingle();
    if (!room) return fail("Стаята не е намерена.", 404);
    const { data: membership } = await supabase.from("multiplayer_room_players").select("*").eq("room_id", roomId).eq("guest_id", player.id).maybeSingle();
    if (!membership) return fail("Не си участник в тази стая.", 403);
    if (action === "ready") {
      const { error } = await supabase.from("multiplayer_room_players").update({ is_ready: body.ready !== false, is_connected: true }).eq("room_id", roomId).eq("guest_id", player.id);
      if (error) return fail(error.message, 500);
      return NextResponse.json({ ok: true });
    }
    if (action === "leave") {
      await supabase.from("multiplayer_room_players").update({ is_connected: false, is_disqualified: room.status === "playing", left_at: new Date().toISOString() }).eq("room_id", roomId).eq("guest_id", player.id);
      if (room.status === "waiting" && room.host_guest_id === player.id) await supabase.from("multiplayer_rooms").update({ status: "cancelled" }).eq("id", roomId);
      return NextResponse.json({ ok: true });
    }
    if (action === "start") {
      if (room.host_guest_id !== player.id) return fail("Само създателят на стаята може да започне.", 403);
      if (room.status !== "waiting") return fail("Стаята вече не чака играчи.");
      const { data: members } = await supabase.from("multiplayer_room_players").select("guest_id,is_ready").eq("room_id", roomId).eq("is_connected", true);
      const capacity = room.mode === "1v1" ? 2 : 3;
      if ((members || []).length !== capacity || (members || []).some(x => !x.is_ready)) return fail("Всички места трябва да са заети и всички играчи да са готови.");
      const { data: cars, error } = await supabase.from("listings").select("id").eq("status", "published").eq("category", "Автомобили");
      if (error || !cars || cars.length < TOTAL_ROUNDS) return fail("Нужни са поне 10 одобрени автомобила.");
      const shuffled = [...cars].sort(() => Math.random() - 0.5).slice(0, TOTAL_ROUNDS);
      const now = Date.now();
      const rounds = shuffled.map((car, i) => ({ room_id: roomId, round_number: i+1, listing_id: car.id, started_at: new Date(now).toISOString(), deadline_at: new Date(now + ROUND_SECONDS * 1000).toISOString() }));
      const { error: insertError } = await supabase.from("multiplayer_room_rounds").insert(rounds);
      if (insertError) return fail(insertError.message, 500);
      const { error: resultError } = await supabase.from("multiplayer_room_results").insert((members || []).map(x => ({ room_id: roomId, guest_id: x.guest_id })));
      if (resultError) return fail(resultError.message, 500);
      const { error: updateError } = await supabase.from("multiplayer_rooms").update({ status: "playing", current_round: 0, started_at: new Date().toISOString() }).eq("id", roomId).eq("status", "waiting");
      if (updateError) return fail(updateError.message, 500);
      return NextResponse.json({ ok: true });
    }
    if (action === "guess") {
      const guess = Number(body.guess);
      if (!Number.isFinite(guess) || guess <= 0) return fail("Въведи валидна прогноза.");
      if (room.status !== "playing" || membership.is_disqualified) return fail("Тази игра не е активна за теб.");
      const { data: current } = await supabase.from("multiplayer_room_rounds").select("*").eq("room_id", roomId).is("revealed_at", null).order("round_number", { ascending: true }).limit(1).maybeSingle();
      if (!current) return fail("Няма активен рунд.");
      if (Date.now() > new Date(current.deadline_at).getTime()) { await resolveRound(supabase, roomId, current.id); return fail("Времето изтече. Този рунд носи 0 точки."); }
      const { data: already } = await supabase.from("multiplayer_room_guesses").select("id").eq("room_round_id", current.id).eq("guest_id", player.id).maybeSingle();
      if (already) return fail("Вече изпрати прогноза за този рунд.");
      const { data: listing } = await supabase.from("listings").select("price_eur").eq("id", current.listing_id).maybeSingle();
      if (!listing) return fail("Не успяхме да проверим цената.", 500);
      const diff = Math.abs(guess - Number(listing.price_eur)) / Number(listing.price_eur);
      const points = Math.max(0, Math.round(1000 * (1 - diff * 2))) + (diff < 0.03 ? 250 : 0);
      const { error } = await supabase.from("multiplayer_room_guesses").insert({ room_round_id: current.id, guest_id: player.id, guess_eur: guess, points, timed_out: false });
      if (error) return fail(error.code === "23505" ? "Вече изпрати прогноза за този рунд." : error.message, 400);
      await resolveRound(supabase, roomId, current.id);
      return NextResponse.json({ ok: true, submitted: true });
    }
    return fail("Непозната команда.");
  } catch (e) { return fail(e instanceof Error ? e.message : "Сървърна грешка.", 500); }
}
