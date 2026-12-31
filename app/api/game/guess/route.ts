import { NextRequest, NextResponse } from "next/server";
import { createHash, randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
export const runtime = "nodejs";
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}));
  const id = typeof body.id === "string" ? body.id : "";
  const guestId = typeof body.guestId === "string" ? body.guestId : "";
  const token = typeof body.token === "string" ? body.token : "";
  const guess = Number(body.guess);
  const itemType = body.type === "property" ? "property" : "car";
  if (!id || !guestId || token.length < 20 || !Number.isFinite(guess) || guess <= 0) {
    return NextResponse.json({ error: "Избери псевдоним и въведи валидна прогноза." }, { status: 400 });
  }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return NextResponse.json({ error: "Сървърът не е конфигуриран." }, { status: 503 });
  const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const rpcName = itemType === "property" ? "submit_guest_property_guess" : "submit_guest_guess";
  const rpcArgs = itemType === "property"
    ? { p_guest_id: guestId, p_token_hash: tokenHash, p_property_id: id, p_guess_eur: guess, p_request_id: randomUUID() }
    : { p_guest_id: guestId, p_token_hash: tokenHash, p_listing_id: id, p_guess_eur: guess, p_request_id: randomUUID() };
  const { data, error } = await supabase.rpc(rpcName, rpcArgs);
  if (error) return NextResponse.json({ error: error.message.includes("Невалиден гост") ? "Гост профилът не е валиден. Избери псевдоним отново." : error.message }, { status: 400 });
  const sourceTable = itemType === "property" ? "properties" : "listings";
  const { data: listing, error: listingError } = await supabase.from(sourceTable)
    .select("source_url").eq("id", id).eq("status", "published").maybeSingle();
  if (listingError) return NextResponse.json({ error: "Прогнозата е записана, но линкът към обявата не се зареди." }, { status: 500 });
  return NextResponse.json({ ...data, sourceUrl: listing?.source_url || null });
}
