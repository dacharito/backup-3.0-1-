import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
export const runtime = "nodejs";
export async function GET() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return NextResponse.json({ error: "Supabase не е конфигуриран." }, { status: 503 });
  const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await supabase.from("properties")
    .select("id,title,price_eur,area_sqm,location,property_type,image_urls,source_url,status")
    .eq("status", "published").limit(1000);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  const properties = (data || []).filter((row:any) => Array.isArray(row.image_urls) && row.image_urls.filter((x:unknown)=>typeof x==="string"&&x.trim()).length>=5)
    .map((row:any) => ({ id:row.id,title:row.title,subtitle:row.location,category:"Имоти",details:[row.property_type, row.area_sqm ? `${row.area_sqm} m²` : null].filter(Boolean),image_url:row.image_urls[0]||null,image_urls:row.image_urls.filter((x:unknown)=>typeof x==="string"&&x.trim()).slice(0,20),source_name:"Imoti.bg",status:row.status,location:row.location,area_sqm:row.area_sqm,property_type:row.property_type }));
  return NextResponse.json({ cars: properties, maxPrice: Math.max(1,...properties.map((x:any)=>Number((data||[]).find((r:any)=>r.id===x.id)?.price_eur)||1)) });
}
