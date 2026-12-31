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
export async function GET(request: NextRequest) {
  if (!isAdminRequest(request)) return NextResponse.json({ error: "Няма администраторски достъп." }, { status: 401 });
  try {
    const client = db();
    const pageSize = 1000;
    const all: any[] = [];
    for (let from = 0; ; from += pageSize) {
      const { data, error } = await client.from("listings")
        .select("id,title,subtitle,category,details,price_eur,image_url,image_urls,source_name,source_url,status,created_at")
        .order("created_at", { ascending: false }).range(from, from + pageSize - 1);
      if (error) throw error;
      all.push(...(data || []));
      if (!data || data.length < pageSize) break;
    }
    return NextResponse.json({ listings: all });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Грешка при зареждане." }, { status: 500 });
  }
}
export async function PATCH(request: NextRequest) {
  if (!isAdminRequest(request)) return NextResponse.json({ error: "Няма администраторски достъп." }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  try {
    const client = db();
    if (body.action === "approve_all") {
      // Read every draft in pages so the Supabase default row limit cannot
      // silently leave older drafts unapproved.
      const drafts: any[] = [];
      const pageSize = 1000;
      for (let from = 0; ; from += pageSize) {
        const { data, error: readError } = await client
          .from("listings")
          .select("id,image_url,image_urls")
          .eq("status", "draft")
          .range(from, from + pageSize - 1);
        if (readError) throw readError;
        drafts.push(...(data || []));
        if (!data || data.length < pageSize) break;
      }

      const eligible = drafts.filter((item: any) => {
        const raw = [
          ...(Array.isArray(item.image_urls) ? item.image_urls : []),
          ...(typeof item.image_url === "string" ? [item.image_url] : []),
        ];
        const photos = [...new Set(raw
          .filter((u: unknown): u is string => typeof u === "string")
          .map((u: string) => u.trim())
          .filter((u: string) => /^https?:\/\//i.test(u)))];
        return photos.length >= 5;
      });

      let approved = 0;
      // Keep update payloads reasonably small and report the actual updated rows.
      for (let i = 0; i < eligible.length; i += 500) {
        const ids = eligible.slice(i, i + 500).map((item: any) => item.id);
        const { data: updated, error: updateError } = await client
          .from("listings")
          .update({ status: "published", verified_at: new Date().toISOString() })
          .in("id", ids)
          .eq("status", "draft")
          .select("id");
        if (updateError) throw updateError;
        approved += updated?.length || 0;
      }
      return NextResponse.json({ ok: true, approved, skipped: drafts.length - approved, totalDrafts: drafts.length });
    }
    if (typeof body.id !== "string") return NextResponse.json({ error: "Невалидна обява." }, { status: 400 });
    if (Array.isArray(body.imageUrls)) {
      const imageUrls = [...new Set(body.imageUrls.filter((x: unknown) => typeof x === "string").map((x: string) => x.trim()).filter((x: string) => /^https?:\/\//i.test(x)))].slice(0, 20);
      if (imageUrls.length < 5) return NextResponse.json({ error: "Добави поне 5 валидни HTTP/HTTPS адреса на снимки." }, { status: 400 });
      const { error } = await client.from("listings").update({ image_urls: imageUrls, image_url: imageUrls[0] }).eq("id", body.id);
      if (error) throw error;
      return NextResponse.json({ ok: true, imageUrls });
    }
    if (!["draft", "published", "archived"].includes(body.status)) return NextResponse.json({ error: "Невалиден статус." }, { status: 400 });
    if (body.status === "published") {
      const { data: listing, error: readError } = await client.from("listings").select("image_url,image_urls").eq("id", body.id).single();
      if (readError) throw readError;
      const rawPhotos = [
        ...(Array.isArray(listing.image_urls) ? listing.image_urls : []),
        ...(typeof listing.image_url === "string" ? [listing.image_url] : []),
      ];
      const validPhotos = [...new Set(rawPhotos
        .filter((u: unknown): u is string => typeof u === "string")
        .map((u: string) => u.trim())
        .filter((u: string) => /^https?:\/\//i.test(u)))];
      if (validPhotos.length < 5) return NextResponse.json({ error: "Обявата трябва да има поне 5 валидни снимки, преди да бъде публикувана." }, { status: 400 });
    }
    const { error } = await client.from("listings").update({ status: body.status, verified_at: body.status === "published" ? new Date().toISOString() : null }).eq("id", body.id);
    if (error) throw error;
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Грешка при запис." }, { status: 500 });
  }
}
