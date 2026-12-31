import { NextRequest, NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

export const runtime = "nodejs";
const API = "https://cdn.jsdelivr.net/gh/komed3/rtb-api@main/api";
type Billionaire = { uri: string; name: string; networth: number; rank?: number; citizenship?: string; industry?: string[]; source?: string[]; age?: number | null };
let cachedList: { at: number; date: string; people: Billionaire[] } | null = null;
const profileCache = new Map<string, { at: number; data: { bio: string; imageUrl: string | null; residence: string | null } }>();

async function fetchJson(path: string) {
  const response = await fetch(`${API}/${path}`, { cache: "no-store", headers: { Accept: "application/json" }, signal: AbortSignal.timeout(12000) });
  if (!response.ok) throw new Error(`RTB API върна статус ${response.status}.`);
  return response.json();
}
function pick(obj: any, keys: string[]) {
  for (const key of keys) {
    const value = obj?.[key];
    if (value !== undefined && value !== null && value !== "") return value;
  }
  return null;
}
function asText(value: any): string {
  if (typeof value === "string") return value.trim();
  if (Array.isArray(value)) return value.map(asText).filter(Boolean).join(", ");
  if (value && typeof value === "object") return asText(pick(value, ["text", "description", "name", "value", "about", "bio"]));
  return "";
}
function extractPeople(payload: any): Billionaire[] {
  const rows = Array.isArray(payload) ? payload :
    Array.isArray(payload?.list) ? payload.list :
    Array.isArray(payload?.data) ? payload.data :
    Array.isArray(payload?.billionaires) ? payload.billionaires :
    Array.isArray(payload?.results) ? payload.results : [];
  return rows.map((row: any) => ({
    uri: String(pick(row, ["uri", "URI", "slug", "id"]) || ""),
    name: asText(pick(row, ["name", "person", "fullName", "fullname"])),
    // RTB API list networth is expressed in million USD; normalize to USD.
    networth: (Number(pick(row, ["networth", "netWorth", "net_worth", "worth", "wealth", "value"])) || 0) * 1_000_000,
    rank: Number(pick(row, ["rank", "position"])) || undefined,
    citizenship: asText(pick(row, ["citizenship", "country", "nationality"])) || undefined,
    industry: Array.isArray(pick(row, ["industry", "industries"])) ? pick(row, ["industry", "industries"]).map(asText) : [asText(pick(row, ["industry", "industries"]))].filter(Boolean),
    source: Array.isArray(pick(row, ["source", "sources"])) ? pick(row, ["source", "sources"]).map(asText) : [asText(pick(row, ["source", "sources"]))].filter(Boolean),
    age: Number(pick(row, ["age"])) || null
  })).filter((p: Billionaire) => p.uri && p.name && p.networth > 0);
}
async function getList() {
  if (cachedList && Date.now() - cachedList.at < 15 * 60 * 1000) return cachedList;
  const [dateRaw, listRaw] = await Promise.all([fetch(`${API}/latest`, { cache: "no-store" }).then(r => r.text()), fetchJson("list/rtb/latest")]);
  const date = dateRaw.trim().replace(/["\s]/g, "") || "последна налична дата";
  const people = extractPeople(listRaw);
  if (!people.length) throw new Error("RTB API върна неочакван формат на класацията. Данните не са заредени, за да не показваме грешни отговори.");
  cachedList = { at: Date.now(), date, people };
  return cachedList;
}
async function getProfile(uri: string) {
  const cached = profileCache.get(uri);
  if (cached && Date.now() - cached.at < 24 * 60 * 60 * 1000) return cached.data;
  const [info, bioRaw] = await Promise.all([
    fetchJson(`profile/${encodeURIComponent(uri)}/info`).catch(() => ({})),
    fetchJson(`profile/${encodeURIComponent(uri)}/bio`).catch(() => ({}))
  ]);
  const bio = asText(pick(bioRaw, ["bio", "biography", "about", "description", "summary", "text"])) ||
    asText(pick(info, ["bio", "biography", "about", "description", "summary"]));
  const imageUrl = asText(pick(info, ["image", "imageUrl", "image_url", "photo", "photoUrl", "portrait", "picture"])) || null;
  const residence = asText(pick(info, ["residence", "city", "location"])) || null;
  const data = { bio: bio.replace(/\s+/g, " ").slice(0, 360), imageUrl: imageUrl && /^https?:\/\//i.test(imageUrl) ? imageUrl : null, residence };
  profileCache.set(uri, { at: Date.now(), data });
  return data;
}
function db() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Supabase не е конфигуриран.");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export async function GET(request: NextRequest) {
  try {
    const { date, people } = await getList();
    const excluded = new Set((new URL(request.url).searchParams.get("exclude") || "").split(",").filter(Boolean));
    const pool = people.slice(0, Math.min(500, people.length));
    const { data: savedOverrides } = await db().from("billionaire_content").select("uri,active");
    const inactive = new Set((savedOverrides || []).filter((x:any)=>x.active===false).map((x:any)=>x.uri));
    const eligible = pool.filter(person => !inactive.has(person.uri));
    const available = eligible.filter(person => !excluded.has(person.uri));
    const choices = available.length ? available : eligible;
    if (!choices.length) throw new Error("Няма активни милиардери. Активирай поне един от Admin → Billionaires.");
    const person = choices[Math.floor(Math.random() * choices.length)];
    const profile = await getProfile(person.uri);
    const { data: override } = await db().from("billionaire_content").select("name,country,industry,bio_bg,image_url,active").eq("uri", person.uri).maybeSingle();
    return NextResponse.json({
      person: {
        uri: person.uri, name: override?.name || person.name, rank: person.rank ?? null,
        country: override?.country || person.citizenship || "Не е посочена",
        industry: override?.industry || person.industry?.join(", ") || person.source?.join(", ") || "Бизнес и инвестиции",
        age: person.age ?? null, bio: override?.bio_bg || profile.bio || `${person.name} е милиардер, свързан с ${person.industry?.join(", ") || person.source?.join(", ") || "бизнес и инвестиции"}.`,
        imageUrl: override?.image_url || profile.imageUrl, residence: profile.residence
      },
      date, total: people.length, maxBillions: Math.ceil(Math.max(...pool.map(p => p.networth)) / 1_000_000_000)
    });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Неуспешно зареждане на милиардерите." }, { status: 502 });
  }
}

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}));
  const uri = typeof body.uri === "string" ? body.uri : "";
  const guestId = typeof body.guestId === "string" ? body.guestId : "";
  const token = typeof body.token === "string" ? body.token : "";
  const guessBillions = Number(body.guess);
  const requestId = typeof body.requestId === "string" ? body.requestId : "";
  if (!uri || !guestId || token.length < 20 || !Number.isFinite(guessBillions) || guessBillions <= 0 || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) {
    return NextResponse.json({ error: "Влез в профила си и въведи валидна прогноза." }, { status: 400 });
  }
  try {
    const { people } = await getList();
    const person = people.find(p => p.uri === uri);
    if (!person) return NextResponse.json({ error: "Този профил вече не е в актуалната класация. Зареди нов въпрос." }, { status: 404 });
    const supabase = db();
    const tokenHash = createHash("sha256").update(token).digest("hex");
    const { data, error } = await supabase.rpc("submit_guest_billionaire_guess", {
      p_guest_id: guestId, p_token_hash: tokenHash, p_profile_uri: uri,
      p_guess_usd: guessBillions * 1_000_000_000, p_actual_usd: person.networth, p_request_id: requestId
    });
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    return NextResponse.json({ ...data, actualNetworth: person.networth });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Неуспешно записване на прогнозата." }, { status: 500 });
  }
}
