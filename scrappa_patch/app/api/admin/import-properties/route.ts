import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { isAdminRequest } from "@/lib/admin/session";

export const runtime = "nodejs";

const DEFAULT_LOCATIONS = ["София", "Пловдив", "Варна", "Бургас", "Русе", "Стара Загора", "Плевен", "Сливен", "Добрич", "Шумен"];
const API = "https://scrappa.co/api/imot-bg/search";

type ScrappaItem = Record<string, any>;
function imageUrl(value: unknown): string | null {
  const raw = typeof value === "string" ? value : value && typeof value === "object"
    ? ["url", "src", "original", "large", "image"].map(k => (value as any)[k]).find(v => typeof v === "string") as string | undefined
    : undefined;
  if (!raw) return null;
  try { const u = new URL(raw); return /^https?:$/.test(u.protocol) ? u.toString() : null; } catch { return null; }
}
function imagesOf(item: ScrappaItem): string[] {
  const raw = [item.photos, item.images, item.image_urls, item.gallery].flatMap(v => Array.isArray(v) ? v : v ? [v] : []);
  return [...new Set(raw.map(imageUrl).filter((v): v is string => !!v))].slice(0, 20);
}
function amountEur(item: ScrappaItem): number {
  const amount = Number(item.price?.amount ?? item.price_amount ?? item.price);
  const currency = String(item.price?.currency ?? item.currency ?? "EUR").toUpperCase();
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  return currency === "BGN" || currency === "ЛВ" ? amount / 1.95583 : amount;
}

export async function POST(request: NextRequest) {
  if (!isAdminRequest(request)) return NextResponse.json({ error: "Няма администраторски достъп." }, { status: 401 });
  const apiKey = process.env.SCRAPPA_API_KEY;
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!apiKey || !supabaseUrl || !serviceKey) return NextResponse.json({ error: "Липсва SCRAPPA_API_KEY или Supabase server environment." }, { status: 500 });

  const supabase = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const body = await request.json().catch(() => ({}));
  const locations = Array.isArray(body.locations)
    ? body.locations.filter((x: unknown) => typeof x === "string" && x.trim()).map((x: string) => x.trim()).slice(0, 10)
    : DEFAULT_LOCATIONS;
  if (!locations.length) return NextResponse.json({ error: "Няма избрани населени места." }, { status: 400 });

  const period = `${new Date().toISOString().slice(0, 7)}-01`;
  let requestsUsed = 0, imported = 0, skipped = 0;
  const errors: string[] = [];
  for (const location of locations) {
    const { data: reservation, error: reserveError } = await supabase.rpc("reserve_scrappa_request", { p_usage_month: period });
    if (reserveError) { errors.push(`Лимитът не може да бъде проверен: ${reserveError.message}`); break; }
    if (Number(reservation) <= 0) { errors.push("Достигнат е лимитът от 500 заявки за текущия период."); break; }
    const params = new URLSearchParams({ location, deal: "sale", sort: "newest", page: "1" });
    let response: Response;
    try {
      response = await fetch(`${API}?${params.toString()}`, { headers: { "X-API-KEY": apiKey, accept: "application/json" }, cache: "no-store", signal: AbortSignal.timeout(25000) });
    } catch (e) {
      await supabase.rpc("release_scrappa_request", { p_usage_month: period });
      errors.push(`${location}: мрежова грешка при Scrappa.`);
      continue;
    }
    if (!response.ok) {
      await supabase.rpc("release_scrappa_request", { p_usage_month: period });
      const message = (await response.text()).slice(0, 180);
      errors.push(`${location}: Scrappa върна ${response.status} ${message}`);
      continue;
    }
    let payload: any;
    try { payload = await response.json(); } catch { await supabase.rpc("release_scrappa_request", { p_usage_month: period }); errors.push(`${location}: невалиден JSON от Scrappa.`); continue; }
    if (payload?.meta?.billable === false) await supabase.rpc("release_scrappa_request", { p_usage_month: period });
    else requestsUsed++;
    const items: ScrappaItem[] = Array.isArray(payload?.data?.items) ? payload.data.items : [];
    if (!payload?.success || !Array.isArray(payload?.data?.items)) { errors.push(`${location}: отговорът няма очакваната структура.`); continue; }

    const records = [];
    for (const item of items) {
      const photos = imagesOf(item);
      const price = amountEur(item);
      const externalId = String(item.id ?? "").trim();
      if (!externalId || photos.length < 5 || !price) { skipped++; continue; }
      records.push({
        external_id: externalId,
        title: String(item.title ?? "Имот за продажба").slice(0, 500),
        price_eur: Math.round(price * 100) / 100,
        area_sqm: Number(item.area_sqm) || null,
        location: String(item.location?.name ?? item.location ?? location).slice(0, 250),
        property_type: item.property_type ? String(item.property_type).slice(0, 100) : null,
        description: item.summary ? String(item.summary).slice(0, 5000) : null,
        image_urls: photos,
        source_url: typeof item.url === "string" ? item.url : null,
        source_name: "Imoti.bg",
        status: "draft",
        raw_data: item,
        updated_at: new Date().toISOString(),
      });
    }
    if (records.length) {
      const { data, error } = await supabase.from("properties").upsert(records, { onConflict: "external_id" }).select("id");
      if (error) errors.push(`${location}: грешка при запис в базата: ${error.message}`);
      else imported += data?.length ?? records.length;
    }
  }
  const { data: usage } = await supabase.from("scrappa_api_usage").select("request_count").eq("usage_month", period).maybeSingle();
  return NextResponse.json({ imported, skipped, locationsProcessed: locations.length, requestsUsed, monthlyLimit: 500, requestsUsedThisMonth: usage?.request_count ?? null, errors, publishMode: "draft-for-admin-approval" });
}
