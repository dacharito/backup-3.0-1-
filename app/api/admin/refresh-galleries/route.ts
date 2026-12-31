import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { isAdminRequest } from "@/lib/admin/session";

export const runtime = "nodejs";
export const maxDuration = 60;

function db() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Липсва Supabase URL или service role key.");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}
function normalizeImageUrl(value: string) {
  const cleaned = value.replace(/\\u002[fF]/g, "/").replace(/\\\//g, "/").replace(/&amp;/g, "&").trim();
  try {
    const parsed = new URL(cleaned);
    if (!/^https?:$/.test(parsed.protocol)) return null;
    const host = parsed.hostname.toLowerCase();
    if (!(host.endsWith("focus.bg") || host.endsWith("mobile.bg") || host.endsWith("autobg.bg"))) return null;
    if (!(/\.(?:jpe?g|png|webp|avif)(?:$|\?)/i.test(parsed.href) || /photo|image|picture|gallery|\/pic\//i.test(parsed.pathname))) return null;
    return parsed.href;
  } catch { return null; }
}
async function scrapeGallery(listingUrl: string): Promise<string[]> {
  let parsed: URL;
  try { parsed = new URL(listingUrl); } catch { return []; }
  if (!/^https?:$/.test(parsed.protocol) || !/(^|\.)mobile\.bg$|(^|\.)autobg\.bg$/i.test(parsed.hostname)) return [];
  try {
    const response = await fetch(parsed, {
      headers: { "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36", accept: "text/html,application/xhtml+xml", "accept-language": "bg-BG,bg;q=0.9,en;q=0.8" },
      cache: "no-store", signal: AbortSignal.timeout(12000),
    });
    if (!response.ok) return [];
    const html = await response.text();
    const candidates = new Set<string>();
    const attrPattern = /(?:src|data-src|data-original|href|srcset)\s*=\s*["']([^"']+)["']/gi;
    for (const match of html.matchAll(attrPattern)) {
      for (const part of match[1].split(/\s*,\s*/)) {
        const normalized = normalizeImageUrl(part.trim().split(/\s+/)[0]);
        if (normalized) candidates.add(normalized);
      }
    }
    const urlPattern = /https?:\\?\/\\?\/[^\s"'<>\\]+/gi;
    for (const match of html.matchAll(urlPattern)) {
      const normalized = normalizeImageUrl(match[0]);
      if (normalized) candidates.add(normalized);
    }
    return [...candidates].filter(url => !/(?:logo|avatar|banner|icon|sprite)/i.test(url)).slice(0, 20);
  } catch { return []; }
}

export async function POST(request: NextRequest) {
  if (!isAdminRequest(request)) return NextResponse.json({ error: "Няма администраторски достъп." }, { status: 401 });
  try {
    const client = db();
    const { data, error } = await client.from("listings")
      .select("id,title,image_url,image_urls,source_url,status")
      .not("source_url", "is", null)
      .order("created_at", { ascending: false }).limit(500);
    if (error) throw error;
    const targets = (data || []).filter((row: any) => {
      const imgs = Array.isArray(row.image_urls) ? row.image_urls.filter((x: unknown) => typeof x === "string" && x.trim()) : [];
      return imgs.length < 5 && !!row.source_url && row.status !== "archived";
    });
    let updated = 0, notEnough = 0, failed = 0;
    const details: { title: string; photos: number; result: string }[] = [];
    // Limit concurrency to avoid sending too many requests to listing providers.
    for (let i = 0; i < targets.length; i += 3) {
      const batch = targets.slice(i, i + 3);
      const results = await Promise.all(batch.map(async (row: any) => {
        const scraped = await scrapeGallery(row.source_url);
        const old = Array.isArray(row.image_urls) ? row.image_urls : (row.image_url ? [row.image_url] : []);
        const merged = [...new Set([...scraped, ...old].filter((x): x is string => typeof x === "string" && /^https?:\/\//i.test(x)))].slice(0, 20);
        if (merged.length < 5) return { row, merged, status: "not-enough" as const };
        const { error: updateError } = await client.from("listings").update({ image_urls: merged, image_url: merged[0] }).eq("id", row.id);
        return { row, merged, status: updateError ? "failed" as const : "updated" as const };
      }));
      for (const result of results) {
        if (result.status === "updated") updated++;
        else if (result.status === "failed") failed++;
        else notEnough++;
        details.push({ title: result.row.title, photos: result.merged.length, result: result.status });
      }
    }
    return NextResponse.json({ checked: targets.length, updated, notEnough, failed, details });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Грешка при обновяване на галериите." }, { status: 500 });
  }
}
