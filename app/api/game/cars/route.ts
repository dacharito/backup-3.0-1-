import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
export const runtime = "nodejs";
export async function GET(request: Request) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return NextResponse.json({ error: "Supabase не е конфигуриран." }, { status: 503 });
  const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const urlParams = new URL(request.url).searchParams;
  const mode = urlParams.get("mode") || "classic";
  let query = supabase.from("listings")
    .select("id,title,subtitle,category,details,image_url,image_urls,source_name,status,price_eur")
    .eq("status", "published").eq("category", "Автомобили");
  if (mode === "oldtimer") query = query.lte("price_eur", 5000);
  if (mode === "luxury") query = query.gt("price_eur", 100000);
  // Hardcore intentionally has no preset price filter, same pool as Classic.
  const { data, error } = await query.limit(1000);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  const { data: highestRows, error: highestError } = await supabase.from("listings")
    .select("price_eur").eq("status", "published").eq("category", "Автомобили")
    .not("price_eur", "is", null).order("price_eur", { ascending: false }).limit(1);
  if (highestError) return NextResponse.json({ error: highestError.message }, { status: 500 });
  const maxPrice = Math.max(1, Math.ceil(Number(highestRows?.[0]?.price_eur) || 1));
  const cars = (data || []).filter((row: any) => Array.isArray(row.image_urls) && row.image_urls.filter((x: unknown) => typeof x === "string" && x.trim()).length >= 5)
    .map((row: any) => ({ ...row, image_urls: row.image_urls.filter((x: unknown) => typeof x === "string" && x.trim()).slice(0, 20) }));
  return NextResponse.json({ cars, maxPrice });
}
