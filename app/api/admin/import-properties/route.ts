import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { isAdminRequest } from "@/lib/admin/session";

export const runtime = "nodejs";
export const maxDuration = 60;

const LOCATIONS = ["София", "Пловдив", "Варна", "Бургас", "Русе", "Стара Загора", "Плевен", "Сливен", "Добрич", "Шумен"];
const SEARCH_API = "https://scrappa.co/api/imot-bg/search";
const LISTING_API = "https://scrappa.co/api/imot-bg/listing";
const MONTHLY_LIMIT = 500;
const DEFAULT_DETAIL_BATCH = 10;
const MAX_DETAIL_BATCH = 20;

type AnyRecord = Record<string, any>;

function normalizePhoto(value: unknown): string | null {
  let candidate: unknown = value;
  if (value && typeof value === "object") {
    const obj = value as AnyRecord;
    candidate = obj.url ?? obj.src ?? obj.original ?? obj.large ?? obj.image ?? obj.photo_url;
  }
  if (typeof candidate !== "string" || !candidate.trim()) return null;
  try {
    const url = new URL(candidate.trim().replace(/&amp;/g, "&"));
    return /^https?:$/.test(url.protocol) ? url.toString() : null;
  } catch {
    return null;
  }
}

function collectPhotos(item: AnyRecord): string[] {
  const values = [item.photos, item.images, item.gallery, item.image_urls]
    .flatMap(value => Array.isArray(value) ? value : value ? [value] : []);
  return [...new Set(values.map(normalizePhoto).filter((value): value is string => !!value))].slice(0, 30);
}

function priceInEur(item: AnyRecord): number {
  const raw = item.price?.amount ?? item.price_amount ?? item.price;
  const amount = typeof raw === "string" ? Number(raw.replace(/\s/g, "").replace(",", ".")) : Number(raw);
  const currency = String(item.price?.currency ?? item.currency ?? "EUR").toUpperCase();
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  if (currency === "BGN" || currency === "ЛВ" || currency === "ЛЕВА") return amount / 1.95583;
  return amount;
}

async function reserve(supabase: any, period: string): Promise<boolean> {
  const { data, error } = await supabase.rpc("reserve_scrappa_request", { p_usage_month: period });
  if (error) throw new Error(`Проблем с месечния лимит: ${error.message}`);
  return Number(data) > 0;
}

async function release(supabase: any, period: string) {
  await supabase.rpc("release_scrappa_request", { p_usage_month: period });
}

async function scrappaGet(url: URL, apiKey: string): Promise<{ ok: boolean; status: number; data?: AnyRecord; message?: string; billable?: boolean }> {
  const response = await fetch(url, {
    headers: { "X-API-KEY": apiKey, Accept: "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(20000),
  });
  const text = await response.text();
  let data: AnyRecord;
  try { data = JSON.parse(text); } catch { data = {}; }
  if (!response.ok) return { ok: false, status: response.status, message: text.slice(0, 180), billable: data?.meta?.billable === true };
  return { ok: true, status: response.status, data, billable: data?.meta?.billable !== false };
}

export async function POST(request: NextRequest) {
  if (!isAdminRequest(request)) return NextResponse.json({ error: "Няма администраторски достъп." }, { status: 401 });

  const apiKey = process.env.SCRAPPA_API_KEY;
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!apiKey || !supabaseUrl || !serviceKey) {
    return NextResponse.json({ error: "Липсва SCRAPPA_API_KEY или Supabase server environment. Провери Plesk Environment Variables и рестартирай Node.js." }, { status: 500 });
  }

  const supabase = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const body = await request.json().catch(() => ({}));
  const requestedBatch = Number(body.batchSize ?? DEFAULT_DETAIL_BATCH);
  const batchSize = Math.min(MAX_DETAIL_BATCH, Math.max(1, Number.isFinite(requestedBatch) ? Math.floor(requestedBatch) : DEFAULT_DETAIL_BATCH));
  const period = `${new Date().toISOString().slice(0, 7)}-01`;
  let requestsUsed = 0;
  let imported = 0;
  let rejected = 0;
  let detailAttempted = 0;
  const errors: string[] = [];
  const diagnostics = { queueBefore: 0, queuedFromSearch: 0, qualifiedByPhotoCount: 0, detailsWithFivePhotos: 0 };

  const queueCount = async () => {
    const { count, error } = await supabase.from("scrappa_property_queue").select("external_id", { count: "exact", head: true }).eq("status", "queued");
    if (error) throw new Error(`Не мога да прочета опашката: ${error.message}`);
    return count ?? 0;
  };

  try {
    diagnostics.queueBefore = await queueCount();

    // Search only when there are no unprocessed candidates. This prevents spending
    // another 10 search credits every time the admin processes the next detail batch.
    if (diagnostics.queueBefore === 0) {
      for (const location of LOCATIONS) {
        if (!(await reserve(supabase, period))) {
          errors.push("Достигнат е лимитът от 500 заявки за текущия период.");
          break;
        }
        let result;
        try {
          const url = new URL(SEARCH_API);
          url.searchParams.set("location", location);
          url.searchParams.set("deal", "sale");
          url.searchParams.set("sort", "newest");
          url.searchParams.set("page", "1");
          result = await scrappaGet(url, apiKey);
        } catch {
          await release(supabase, period);
          errors.push(`${location}: мрежова грешка при Search API.`);
          continue;
        }
        if (!result.ok) {
          if (result.billable === false || result.status >= 400) await release(supabase, period);
          errors.push(`${location}: Scrappa Search API върна ${result.status} ${result.message ?? ""}`);
          continue;
        }
        if (result.billable === false) await release(supabase, period);
        else requestsUsed++;

        const items: AnyRecord[] = Array.isArray(result.data?.data?.items) ? result.data!.data.items : [];
        if (!result.data?.success || !Array.isArray(result.data?.data?.items)) {
          errors.push(`${location}: неочаквана структура на Search API.`);
          continue;
        }

        const candidates = items.filter(item => {
          const photoCount = Number(item.photo_count ?? item.photos?.length ?? 0);
          const id = String(item.id ?? "").trim();
          const price = priceInEur(item);
          return id && photoCount >= 5 && price > 0;
        });
        diagnostics.qualifiedByPhotoCount += candidates.length;

        if (candidates.length) {
          const queueRows = candidates.map(item => ({
            external_id: String(item.id),
            location_query: location,
            search_data: item,
            photo_count: Number(item.photo_count ?? item.photos?.length ?? 0),
            status: "queued",
            updated_at: new Date().toISOString(),
          }));
          const { data, error } = await supabase.from("scrappa_property_queue")
            .upsert(queueRows, { onConflict: "external_id", ignoreDuplicates: true })
            .select("external_id");
          if (error) errors.push(`${location}: грешка при добавяне в опашката: ${error.message}`);
          else diagnostics.queuedFromSearch += data?.length ?? 0;
        }
      }
    }

    // Process a small, bounded number of details per invocation. Search results
    // expose photo_count, while the listing endpoint returns the full photo array.
    const { data: pending, error: pendingError } = await supabase.from("scrappa_property_queue")
      .select("external_id,location_query,search_data")
      .eq("status", "queued")
      .order("created_at", { ascending: true })
      .limit(batchSize);
    if (pendingError) throw new Error(`Не мога да заредя чакащите имоти: ${pendingError.message}`);

    for (const candidate of pending ?? []) {
      if (!(await reserve(supabase, period))) {
        errors.push("Достигнат е лимитът от 500 заявки. Останалите имоти остават в опашката.");
        break;
      }
      detailAttempted++;
      const detailUrl = new URL(LISTING_API);
      detailUrl.searchParams.set("id", String(candidate.external_id));
      let detail;
      try {
        detail = await scrappaGet(detailUrl, apiKey);
      } catch {
        await release(supabase, period);
        errors.push(`${candidate.external_id}: мрежова грешка при Listing API.`);
        continue;
      }
      if (!detail.ok) {
        await release(supabase, period);
        errors.push(`${candidate.external_id}: Listing API върна ${detail.status} ${detail.message ?? ""}`);
        await supabase.from("scrappa_property_queue").update({ status: "error", updated_at: new Date().toISOString() }).eq("external_id", candidate.external_id);
        continue;
      }
      if (detail.billable === false) await release(supabase, period);
      else requestsUsed++;

      const item: AnyRecord = detail.data?.data ?? {};
      const photos = collectPhotos(item);
      const price = priceInEur(item);
      const id = String(item.id ?? candidate.external_id);
      if (photos.length < 5 || price <= 0) {
        rejected++;
        await supabase.from("scrappa_property_queue").update({ status: "rejected", updated_at: new Date().toISOString() }).eq("external_id", candidate.external_id);
        continue;
      }
      diagnostics.detailsWithFivePhotos++;
      const record = {
        external_id: id,
        title: String(item.title ?? candidate.search_data?.title ?? "Имот за продажба").slice(0, 500),
        price_eur: Math.round(price * 100) / 100,
        area_sqm: Number(item.area_sqm ?? candidate.search_data?.area_sqm) || null,
        location: String(item.location ?? candidate.search_data?.location ?? candidate.location_query).slice(0, 250),
        property_type: item.property_type ?? candidate.search_data?.property_type ?? null,
        floor: item.floor?.label ?? null,
        construction: item.construction ?? null,
        year_built: Number(item.year_built ?? candidate.search_data?.year_built) || null,
        description: String(item.description ?? candidate.search_data?.summary ?? "").slice(0, 10000) || null,
        image_urls: photos,
        source_url: typeof item.url === "string" ? item.url : candidate.search_data?.url ?? null,
        source_name: "Imoti.bg",
        status: "draft",
        raw_data: item,
        updated_at: new Date().toISOString(),
      };
      const { error: saveError } = await supabase.from("properties").upsert(record, { onConflict: "external_id" });
      if (saveError) {
        errors.push(`${id}: грешка при запис: ${saveError.message}`);
        continue;
      }
      imported++;
      await supabase.from("scrappa_property_queue").update({ status: "done", updated_at: new Date().toISOString() }).eq("external_id", candidate.external_id);
    }
  } catch (error) {
    errors.push(error instanceof Error ? error.message : "Неочаквана грешка.");
  }

  const [{ data: usage, error: usageError }, queueAfter] = await Promise.all([
    supabase.from("scrappa_api_usage").select("request_count").eq("usage_month", period).maybeSingle(),
    queueCount().catch(() => 0),
  ]);

  return NextResponse.json({
    imported, rejected, detailAttempted, requestsUsed, batchSize,
    requestsUsedThisMonth: usageError ? null : usage?.request_count ?? 0,
    monthlyLimit: MONTHLY_LIMIT, queueRemaining: queueAfter,
    diagnostics, errors,
    nextStep: queueAfter > 0 ? "Натисни отново, за да обработиш следващите до 10 имота. Нови Search заявки няма да се правят, докато опашката не се изчерпи." : "Няма останали имоти в опашката.",
    publishMode: "draft-for-admin-approval",
  });
}
