import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { isAdminRequest } from "@/lib/admin/session";

export const runtime = "nodejs";

function db() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Липсва Supabase URL или service role key.");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}
function fail(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

export async function GET(request: NextRequest) {
  if (!isAdminRequest(request)) return fail("Няма администраторски достъп.", 401);
  try {
    const client = db();
    const { data, error } = await client.from("multiplayer_rooms")
      .select("id,code,mode,visibility,status,current_round,host_guest_id,created_at,started_at,finished_at,multiplayer_room_players(guest_id,seat,is_ready,is_connected,is_disqualified,guest_players(display_name)),multiplayer_room_rounds(id,round_number,revealed_at)")
      .order("created_at", { ascending: false }).limit(300);
    if (error) throw error;
    return NextResponse.json({ rooms: data || [] });
  } catch (error) {
    return fail(error instanceof Error ? error.message : "Грешка при зареждане на стаите.", 500);
  }
}

export async function POST(request: NextRequest) {
  if (!isAdminRequest(request)) return fail("Няма администраторски достъп.", 401);
  const body = await request.json().catch(() => ({}));
  if (typeof body.roomId !== "string" || !body.roomId) return fail("Липсва идентификатор на стаята.");
  try {
    const client = db();
    const { data: room, error: roomError } = await client.from("multiplayer_rooms")
      .select("id,status").eq("id", body.roomId).maybeSingle();
    if (roomError) throw roomError;
    if (!room) return fail("Стаята не е намерена.", 404);

    if (body.action === "close") {
      const { error } = await client.from("multiplayer_rooms")
        .update({ status: "cancelled", finished_at: new Date().toISOString() })
        .eq("id", body.roomId).neq("status", "cancelled");
      if (error) throw error;
      return NextResponse.json({ ok: true, action: "closed" });
    }

    if (body.action === "delete") {
      const { data: rounds, error: roundsReadError } = await client.from("multiplayer_room_rounds")
        .select("id").eq("room_id", body.roomId);
      if (roundsReadError) throw roundsReadError;
      const roundIds = (rounds || []).map((round: { id: string }) => round.id);
      if (roundIds.length) {
        const { error } = await client.from("multiplayer_room_guesses").delete().in("room_round_id", roundIds);
        if (error) throw error;
      }
      const { error: resultsError } = await client.from("multiplayer_room_results").delete().eq("room_id", body.roomId);
      if (resultsError) throw resultsError;
      const { error: playersError } = await client.from("multiplayer_room_players").delete().eq("room_id", body.roomId);
      if (playersError) throw playersError;
      const { error: roundsError } = await client.from("multiplayer_room_rounds").delete().eq("room_id", body.roomId);
      if (roundsError) throw roundsError;
      const { error: deleteError } = await client.from("multiplayer_rooms").delete().eq("id", body.roomId);
      if (deleteError) throw deleteError;
      return NextResponse.json({ ok: true, action: "deleted" });
    }

    return fail("Непозната администраторска команда.");
  } catch (error) {
    return fail(error instanceof Error ? error.message : "Грешка при промяна на стаята.", 500);
  }
}
