import { NextRequest, NextResponse } from "next/server";
import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
export const runtime = "nodejs";

function db() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Сървърът не е конфигуриран.");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}
function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  const derived = scryptSync(password, salt, 64).toString("hex");
  return `scrypt$${salt}$${derived}`;
}
function verifyPassword(password: string, stored: string) {
  const [scheme, salt, expectedHex] = stored.split("$");
  if (scheme !== "scrypt" || !salt || !expectedHex) return false;
  const expected = Buffer.from(expectedHex, "hex");
  const actual = scryptSync(password, salt, expected.length);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
function issueToken() {
  const token = randomBytes(32).toString("base64url");
  return { token, tokenHash: createHash("sha256").update(token).digest("hex") };
}
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}));
  const action = body.action === "login" || body.action === "set_password" || body.action === "anonymous" ? body.action : "register";
  if (action === "anonymous") {
    try {
      const supabase = db();
      const { token, tokenHash } = issueToken();
      const displayName = `Гост-${randomBytes(3).toString("hex")}`;
      const { data, error } = await supabase.from("guest_players").insert({
        display_name: displayName, token_hash: tokenHash
      }).select("id,display_name,total_points,rounds_played,streak,best_streak").single();
      if (error || !data) return NextResponse.json({ error: error?.message || "Не успяхме да създадем временен гост профил." }, { status: 500 });
      return NextResponse.json({ player: data, token, anonymous: true });
    } catch (error) {
      return NextResponse.json({ error: error instanceof Error ? error.message : "Сървърна грешка." }, { status: 500 });
    }
  }
  const displayName = typeof body.displayName === "string" ? body.displayName.trim().replace(/\s+/g, " ") : "";
  const password = typeof body.password === "string" ? body.password : "";
  if (action !== "set_password" && !/^[\p{L}\p{N}_ -]{3,20}$/u.test(displayName)) return NextResponse.json({ error: "Потребителското име трябва да е 3–20 символа: букви, цифри, интервал, _ или -." }, { status: 400 });
  if (password.length < 8 || password.length > 128) return NextResponse.json({ error: "Паролата трябва да е поне 8 символа." }, { status: 400 });
  try {
    const supabase = db();
    if (action === "set_password") {
      const guestId = typeof body.guestId === "string" ? body.guestId : "";
      const oldToken = typeof body.token === "string" ? body.token : "";
      if (!guestId || oldToken.length < 20) return NextResponse.json({ error: "Текущата сесия не е валидна. Излез и влез отново." }, { status: 401 });
      const oldHash = createHash("sha256").update(oldToken).digest("hex");
      const { data: updated, error: setError } = await supabase.from("guest_players")
        .update({ password_hash: hashPassword(password), updated_at: new Date().toISOString() })
        .eq("id", guestId).eq("token_hash", oldHash)
        .select("id,display_name,total_points,rounds_played,streak,best_streak").maybeSingle();
      if (setError) return NextResponse.json({ error: setError.message }, { status: 500 });
      if (!updated) return NextResponse.json({ error: "Не успяхме да потвърдим текущия профил." }, { status: 401 });
      return NextResponse.json({ player: updated, token: oldToken });
    }
    if (action === "register") {
      const { token, tokenHash } = issueToken();
      const { data, error } = await supabase.from("guest_players").insert({
        display_name: displayName, token_hash: tokenHash, password_hash: hashPassword(password)
      }).select("id,display_name,total_points,rounds_played,streak,best_streak").single();
      if (error?.code === "23505") return NextResponse.json({ error: "Това потребителско име вече е заето. Избери друго или влез в съществуващия профил." }, { status: 409 });
      if (error || !data) return NextResponse.json({ error: error?.message || "Не успяхме да създадем профила." }, { status: 500 });
      return NextResponse.json({ player: data, token });
    }
    const { data: existing, error } = await supabase.from("guest_players")
      .select("id,display_name,password_hash,total_points,rounds_played,streak,best_streak")
      .ilike("display_name", displayName.replace(/[\%_]/g, "\\$&")).maybeSingle();
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    if (!existing || !existing.password_hash || !verifyPassword(password, existing.password_hash)) {
      return NextResponse.json({ error: "Невалидно потребителско име или парола." }, { status: 401 });
    }
    const { token, tokenHash } = issueToken();
    const { data, error: updateError } = await supabase.from("guest_players")
      .update({ token_hash: tokenHash, updated_at: new Date().toISOString() })
      .eq("id", existing.id)
      .select("id,display_name,total_points,rounds_played,streak,best_streak").single();
    if (updateError || !data) return NextResponse.json({ error: "Не успяхме да отворим профила." }, { status: 500 });
    return NextResponse.json({ player: data, token });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Сървърна грешка." }, { status: 500 });
  }
}
