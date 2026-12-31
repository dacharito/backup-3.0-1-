import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { isAdminRequest } from "@/lib/admin/session";

export const runtime = "nodejs";
const API = "https://cdn.jsdelivr.net/gh/komed3/rtb-api@main/api";

const db = () => createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { persistSession: false, autoRefreshToken: false } }
);

const pick = (o: any, keys: string[]) => {
  for (const k of keys) {
    const v = o?.[k];
    if (v !== undefined && v !== null && v !== "") return v;
  }
  return null;
};

const asText = (v: any): string => {
  if (typeof v === "string") return v.trim();
  if (Array.isArray(v)) return v.map(asText).filter(Boolean).join(" ");
  if (v && typeof v === "object") {
    return asText(pick(v, ["text", "description", "summary", "content", "name", "value", "about", "bio", "extract"]));
  }
  return "";
};

// RTB responses have changed shape over time. Search known biography fields first,
// then nested objects, instead of assuming the field is always at the top level.
function extractBio(payload: any, depth = 0): string {
  if (!payload || depth > 8) return "";
  if (typeof payload === "string") {
    const value = payload.trim();
    return value.length > 80 ? value : "";
  }
  if (Array.isArray(payload)) {
    for (const item of payload) {
      const found = extractBio(item, depth + 1);
      if (found) return found;
    }
    return "";
  }
  if (typeof payload !== "object") return "";

  const preferred = ["bio", "biography", "about", "description", "summary", "extract", "text", "content"];
  for (const key of preferred) {
    const value = payload[key];
    if (typeof value === "string" && value.trim().length > 80) return value.trim();
    if (value && typeof value === "object") {
      const found = extractBio(value, depth + 1);
      if (found) return found;
    }
  }
  for (const [key, value] of Object.entries(payload)) {
    if (preferred.includes(key.toLowerCase())) continue;
    if (value && typeof value === "object") {
      const found = extractBio(value, depth + 1);
      if (found) return found;
    }
  }
  return "";
}

async function fetchJson(url: string) {
  const response = await fetch(url, {
    cache: "no-store",
    headers: { Accept: "application/json", "User-Agent": "PoznayCenata/1.0 (billionaire biography lookup)" },
    signal: AbortSignal.timeout(12000)
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

async function getRtbBio(uri: string) {
  const paths = [
    `${API}/profile/${encodeURIComponent(uri)}/bio`,
    `${API}/profile/${encodeURIComponent(uri)}/info`
  ];
  const results = await Promise.all(paths.map(async path => {
    try { return await fetchJson(path); } catch { return null; }
  }));
  let original = "";
  let imageUrl = "";
  for (const result of results) {
    if (!result) continue;
    original = original || extractBio(result);
    const image = asText(pick(result, ["image", "imageUrl", "image_url", "photo", "photoUrl", "portrait", "picture"]));
    if (!imageUrl && /^https?:\/\//i.test(image)) imageUrl = image;
  }
  return { original, imageUrl };
}

// Wikipedia is a fallback source when RTB has no usable biography text.
async function getWikipediaBio(name: string) {
  if (!name.trim()) return { original: "", imageUrl: "" };
  try {
    const searchUrl = new URL("https://en.wikipedia.org/w/api.php");
    searchUrl.search = new URLSearchParams({
      action: "query", list: "search", srsearch: name, format: "json",
      srlimit: "5", utf8: "1"
    }).toString();
    const search = await fetchJson(searchUrl.toString());
    const results: any[] = search?.query?.search || [];
    if (!results.length) return { original: "", imageUrl: "" };

    // Prefer a title whose normalized spelling matches the person's name.
    const normalized = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    const chosen = results.find(x => normalized(x.title || "") === normalized(name)) || results[0];
    const title = String(chosen.title || "");
    if (!title) return { original: "", imageUrl: "" };

    const summary = await fetchJson(
      `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, "_"))}`
    );
    const original = typeof summary?.extract === "string" ? summary.extract.trim() : "";
    const imageUrl = typeof summary?.thumbnail?.source === "string" ? summary.thumbnail.source : "";
    return { original: original.length > 80 ? original : "", imageUrl: /^https?:\/\//i.test(imageUrl) ? imageUrl : "" };
  } catch {
    return { original: "", imageUrl: "" };
  }
}

export async function GET(req: NextRequest) {
  if (!isAdminRequest(req)) return NextResponse.json({ error: "Няма администраторски достъп." }, { status: 401 });
  try {
    const [raw, overrides] = await Promise.all([
      fetchJson(`${API}/list/rtb/latest`),
      db().from("billionaire_content").select("*")
    ]);
    if (overrides.error) throw overrides.error;
    const rows = Array.isArray(raw) ? raw : raw?.list || raw?.data || raw?.billionaires || raw?.results || [];
    const saved = new Map((overrides.data || []).map((x: any) => [x.uri, x]));
    const people = rows.map((r: any) => {
      const uri = String(pick(r, ["uri", "URI", "slug", "id"]) || "");
      const ov = saved.get(uri) as any;
      return {
        uri,
        name: ov?.name || asText(pick(r, ["name", "person", "fullName", "fullname"])),
        country: ov?.country || asText(pick(r, ["citizenship", "country", "nationality"])),
        industry: ov?.industry || asText(pick(r, ["industry", "industries", "source"])),
        bioOriginal: ov?.bio_original || "",
        bioBg: ov?.bio_bg || "",
        imageUrl: ov?.image_url || "",
        networth: Number(pick(r, ["networth", "netWorth", "net_worth", "worth", "wealth", "value"]) || 0),
        active: ov?.active ?? true,
        updatedAt: ov?.updated_at || null,
        hasOverride: !!ov
      };
    }).filter((x: any) => x.uri && x.name);
    return NextResponse.json({ people });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Грешка при зареждане." }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  if (!isAdminRequest(req)) return NextResponse.json({ error: "Няма администраторски достъп." }, { status: 401 });
  try {
    const b = await req.json();
    const uri = String(b.uri || "").trim();
    if (!uri) return NextResponse.json({ error: "Липсва профил." }, { status: 400 });
    const payload = {
      uri, name: String(b.name || "").trim(), country: String(b.country || "").trim(),
      industry: String(b.industry || "").trim(), bio_original: String(b.bioOriginal || ""),
      bio_bg: String(b.bioBg || ""), image_url: String(b.imageUrl || ""),
      active: b.active !== false, updated_at: new Date().toISOString()
    };
    if (!payload.name) return NextResponse.json({ error: "Името е задължително." }, { status: 400 });
    const { error } = await db().from("billionaire_content").upsert(payload, { onConflict: "uri" });
    if (error) throw error;
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Грешка при запис." }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  if (!isAdminRequest(req)) return NextResponse.json({ error: "Няма администраторски достъп." }, { status: 401 });
  try {
    const b = await req.json();
    const uri = typeof b.uri === "string" ? b.uri.trim() : "";
    let original = typeof b.text === "string" ? b.text.trim() : "";
    let imageUrl = "";

    if (!original && uri) {
      const rtb = await getRtbBio(uri);
      original = rtb.original;
      imageUrl = rtb.imageUrl;
    }

    const name = typeof b.name === "string" ? b.name.trim() : "";
    if (!original && name) {
      const wiki = await getWikipediaBio(name);
      original = wiki.original;
      imageUrl = imageUrl || wiki.imageUrl;
    }

    if (!original) {
      return NextResponse.json({
        error: "Не намерихме биография в RTB или английската Wikipedia за този профил. Можеш да въведеш текста ръчно.",
        source: null
      }, { status: 404 });
    }

    const translationUrl = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(original.slice(0, 4500))}&langpair=en|bg`;
    const response = await fetch(translationUrl, {
      cache: "no-store",
      signal: AbortSignal.timeout(15000)
    });
    if (!response.ok) throw new Error("Услугата за превод не отговори.");
    const translatedData = await response.json();
    const translation = String(translatedData?.responseData?.translatedText || "").trim();
    if (!translation || translatedData?.responseStatus !== 200) {
      throw new Error("Неуспешен превод. Можеш да въведеш българския текст ръчно.");
    }

    return NextResponse.json({ original, translation, imageUrl, source: b.text ? "manual" : "RTB/Wikipedia" });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Грешка при извличане или превод." }, { status: 502 });
  }
}
