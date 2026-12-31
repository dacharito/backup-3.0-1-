import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { isAdminRequest } from "@/lib/admin/session";

export const runtime = "nodejs";

type ApiForCarRow = {
  id: string; src?: string; cc?: string; t?: string; p?: number; cur?: string;
  y?: number | null; km?: number | null; f?: string | null; g?: string | null;
  city?: string | null; img?: string | null; images?: unknown; photos?: unknown; gallery?: unknown; image_urls?: unknown; u?: string | null;
};

type ApiForCarResponse = { rows?: ApiForCarRow[]; pages?: number | null; page?: number; fetchedAt?: string; error?: string };

function sourceLabel(src?: string) {
  if (src === "mobilebg") return "Mobile.bg";
  if (src === "autobg") return "Auto.bg";
  return src || "apiforcar";
}

function normalizeImageUrl(value: string) {
  const cleaned = value.replace(/\\u002[fF]/g, "/").replace(/\\\//g, "/").replace(/&amp;/g, "&").trim();
  try {
    const parsed = new URL(cleaned);
    if (!/^https?:$/.test(parsed.protocol)) return null;
    const host = parsed.hostname.toLowerCase();
    const allowedHost = host.endsWith("focus.bg") || host.endsWith("mobile.bg") || host.endsWith("autobg.bg") || host.endsWith("apiforcar.com");
    if (!allowedHost) return null;
    const looksLikeImage = /\.(?:jpe?g|png|webp|avif)(?:$|\?)/i.test(parsed.href) || /photo|image|picture|gallery|\/pic\//i.test(parsed.pathname);
    return looksLikeImage ? parsed.href : null;
  } catch {
    return null;
  }
}

function collectApiImages(row: ApiForCarRow) {
  const raw = [row.images, row.photos, row.gallery, row.image_urls, row.img].flatMap(value => Array.isArray(value) ? value : value ? [value] : []);
  return [...new Set(raw.map(value => {
    if (typeof value === "string") return normalizeImageUrl(value);
    if (value && typeof value === "object") {
      const obj = value as Record<string, unknown>;
      for (const key of ["url", "src", "image", "original", "large"]) {
        if (typeof obj[key] === "string") {
          const result = normalizeImageUrl(obj[key] as string);
          if (result) return result;
        }
      }
    }
    return null;
  }).filter((value): value is string => !!value))].slice(0, 20);
}

// Fallback: open the original listing page and collect its gallery image URLs.
// This is only used when the feed provides fewer than five images.
async function collectListingPageImages(listingUrl: string): Promise<string[]> {
  let parsed: URL;
  try { parsed = new URL(listingUrl); } catch { return []; }
  if (!/^https?:$/.test(parsed.protocol) || !/(^|\.)mobile\.bg$|(^|\.)autobg\.bg$/i.test(parsed.hostname)) return [];
  try {
    const response = await fetch(parsed, {
      headers: {
        "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36",
        "accept": "text/html,application/xhtml+xml",
        "accept-language": "bg-BG,bg;q=0.9,en;q=0.8",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) return [];
    const html = await response.text();
    const candidates = new Set<string>();
    // HTML attributes and srcset entries.
    const attrPattern = /(?:src|data-src|data-original|href|srcset)\s*=\s*["']([^"']+)["']/gi;
    for (const match of html.matchAll(attrPattern)) {
      const value = match[1];
      for (const part of value.split(/\s*,\s*/)) {
        const candidate = part.trim().split(/\s+/)[0];
        const normalized = normalizeImageUrl(candidate);
        if (normalized) candidates.add(normalized);
      }
    }
    // Embedded JSON often contains the full-resolution gallery even when the
    // visible HTML only contains the first thumbnail.
    const urlPattern = /https?:\\?\/\\?\/[^\s"'<>\\]+/gi;
    for (const match of html.matchAll(urlPattern)) {
      const normalized = normalizeImageUrl(match[0].replace(/\\\//g, "/").replace(/\\u002[fF]/g, "/"));
      if (normalized) candidates.add(normalized);
    }
    return [...candidates].filter(url => !/(?:logo|avatar|banner|icon|sprite)/i.test(url)).slice(0, 20);
  } catch {
    return [];
  }
}

async function enrichImages(row: ApiForCarRow) {
  const images = collectApiImages(row);
  if (images.length >= 5 || !row.u) return images;
  const pageImages = await collectListingPageImages(row.u);
  return [...new Set([...images, ...pageImages])].slice(0, 20);
}

export async function POST(request: NextRequest) {
  if (!isAdminRequest(request)) {
    return NextResponse.json({ error: "Няма администраторски достъп." }, { status: 401 });
  }
  const apiKey = process.env.APIFORCAR_KEY;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!apiKey || !url || !serviceKey) {
    return NextResponse.json({ error: "Липсва APIFORCAR_KEY, Supabase URL или SUPABASE_SERVICE_ROLE_KEY в server environment." }, { status: 500 });
  }

  const supabase = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const body = await request.json().catch(() => ({}));
  const requestedPages = Number(body.pages ?? 3);
  const pages = Math.min(20, Math.max(1, Number.isFinite(requestedPages) ? requestedPages : 3));
  let imported = 0;
  let skipped = 0;
  const errors: string[] = [];
  let apiRequestsUsed = 0;
  let dailyRemaining = 100;

  for (let page = 1; page <= pages; page++) {
    // Atomically reserve one of the 100 daily APIforCar requests before calling the provider.
    const usageDate = new Date().toISOString().slice(0, 10);
    const { data: reserved, error: reserveError } = await supabase.rpc("reserve_apiforcar_request", { p_usage_date: usageDate });
    if (reserveError) {
      errors.push(`Не успях да проверя дневния API лимит: ${reserveError.message}. Импортирането е спряно, за да не надвишим лимита.`);
      break;
    }
    const usedToday = Number(reserved) || 0;
    if (usedToday <= 0) {
      dailyRemaining = 0;
      errors.push("Достигнат е дневният лимит от 100 API заявки. Опитай отново утре.");
      break;
    }
    apiRequestsUsed += 1;
    dailyRemaining = Math.max(0, 100 - usedToday);
    const endpoint = new URL(`https://www.apiforcar.com/v1/bg/cars`);
    endpoint.searchParams.set("page", String(page));
    endpoint.searchParams.set("sort", "newest");
    const response = await fetch(endpoint, { headers: { "x-api-key": apiKey }, cache: "no-store" });
    if (!response.ok) {
      const message = await response.text();
      errors.push(`Страница ${page}: API върна ${response.status} ${message.slice(0, 180)}`);
      break;
    }
    const data = await response.json() as ApiForCarResponse;
    if (!Array.isArray(data.rows)) { errors.push(`Страница ${page}: невалиден JSON от доставчика.`); break; }
    const eligibleRows = data.rows.filter(row => row.id && row.t && Number(row.p) > 0 && row.cur === "EUR" && row.u);
    skipped += data.rows.length - eligibleRows.length;
    // Fetch original listing galleries with bounded concurrency. Never save a
    // newly imported listing unless it has at least five distinct valid photos.
    const enriched: Array<{ row: ApiForCarRow; imageUrls: string[] }> = [];
    const queue = [...eligibleRows];
    const workers = Array.from({ length: 8 }, async () => {
      while (queue.length) {
        const row = queue.shift();
        if (!row) return;
        const imageUrls = await enrichImages(row);
        enriched.push({ row, imageUrls });
      }
    });
    await Promise.all(workers);

    // Preserve an existing gallery if the provider currently returns fewer photos.
    const sourceIds = enriched.map(({ row }) => `${row.src || "bg"}:${row.id}`);
    const existingBySource = new Map<string, string[]>();
    if (sourceIds.length) {
      const { data: existing, error: existingError } = await supabase
        .from("listings")
        .select("source_external_id,image_urls")
        .in("source_external_id", sourceIds);
      if (!existingError) {
        for (const item of existing || []) {
          if (item.source_external_id && Array.isArray(item.image_urls)) {
            existingBySource.set(item.source_external_id, item.image_urls.filter((u: unknown) => typeof u === "string"));
          }
        }
      }
    }

    const records = [];
    for (const { row, imageUrls } of enriched) {
      const sourceExternalId = `${row.src || "bg"}:${row.id}`;
      const preserved = existingBySource.get(sourceExternalId) || [];
      const finalImages = [...new Set([...imageUrls, ...preserved])].slice(0, 20);
      if (finalImages.length < 5) { skipped += 1; continue; }
      records.push({
        title: row.t!.slice(0, 240),
        subtitle: [row.y ? `${row.y} г.` : null, row.city || null].filter(Boolean).join(" · ") || null,
        category: "Автомобили",
        details: [row.y ? `${row.y} г.` : null, row.km ? `${Number(row.km).toLocaleString("bg-BG")} км` : null, row.f || null, row.g || null].filter(Boolean),
        price_eur: Number(row.p),
        image_url: finalImages[0],
        image_urls: finalImages,
        source_name: sourceLabel(row.src),
        source_url: row.u,
        source_external_id: sourceExternalId,
        status: "draft",
        verified_at: new Date().toISOString(),
      });
    }
    if (records.length) {
      const { error } = await supabase.from("listings").upsert(records, { onConflict: "source_name,source_external_id" });
      if (error) errors.push(`Страница ${page}: ${error.message}`);
      else imported += records.length;
    }
    if (data.pages && page >= data.pages) break;
  }

  return NextResponse.json({ imported, skipped, pagesRequested: pages, apiRequestsUsed, dailyLimit: 100, dailyRemaining, publishMode: "draft-for-admin-approval", errors });
}
