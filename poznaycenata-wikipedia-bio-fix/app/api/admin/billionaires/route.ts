import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { isAdminRequest } from "@/lib/admin/session";

export const runtime = "nodejs";
const API = "https://cdn.jsdelivr.net/gh/komed3/rtb-api@main/api";
const db = () => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {auth:{persistSession:false,autoRefreshToken:false}});
const pick=(o:any,keys:string[])=>{for(const k of keys)if(o?.[k]!==undefined&&o[k]!==null&&o[k]!=="")return o[k];return null};
const txt=(v:any):string=>typeof v==="string"?v.trim():Array.isArray(v)?v.map(txt).filter(Boolean).join(", "):v&&typeof v==="object"?txt(pick(v,["name","text","description","value"])):"";
export async function GET(req:NextRequest){
 if(!isAdminRequest(req))return NextResponse.json({error:"Няма администраторски достъп."},{status:401});
 try{
  const [raw,overrides]=await Promise.all([
   fetch(`${API}/list/rtb/latest`,{cache:"no-store"}).then(r=>{if(!r.ok)throw new Error("RTB API недостъпен.");return r.json()}),
   db().from("billionaire_content").select("*")
  ]);
  if(overrides.error)throw overrides.error;
  const rows=Array.isArray(raw)?raw:raw?.list||raw?.data||raw?.billionaires||raw?.results||[];
  const saved=new Map((overrides.data||[]).map((x:any)=>[x.uri,x]));
  const people=rows.map((r:any)=>{const uri=String(pick(r,["uri","URI","slug","id"])||"");const ov=saved.get(uri) as any;return {
   uri,name:ov?.name||txt(pick(r,["name","person","fullName","fullname"])),
   country:ov?.country||txt(pick(r,["citizenship","country","nationality"])),
   industry:ov?.industry||txt(pick(r,["industry","industries","source"])),
   bioOriginal:ov?.bio_original||"",bioBg:ov?.bio_bg||"",imageUrl:ov?.image_url||"",
   networth:Number(pick(r,["networth","netWorth","net_worth","worth","wealth","value"])||0),
   active:ov?.active??true,updatedAt:ov?.updated_at||null,hasOverride:!!ov
  }}).filter((x:any)=>x.uri&&x.name);
  return NextResponse.json({people});
 }catch(e){return NextResponse.json({error:e instanceof Error?e.message:"Грешка при зареждане."},{status:500})}
}
export async function PATCH(req:NextRequest){
 if(!isAdminRequest(req))return NextResponse.json({error:"Няма администраторски достъп."},{status:401});
 try{
  const b=await req.json(); const uri=String(b.uri||"").trim();
  if(!uri)return NextResponse.json({error:"Липсва профил."},{status:400});
  const payload={uri,name:String(b.name||"").trim(),country:String(b.country||"").trim(),industry:String(b.industry||"").trim(),bio_original:String(b.bioOriginal||""),bio_bg:String(b.bioBg||""),image_url:String(b.imageUrl||""),active:b.active!==false,updated_at:new Date().toISOString()};
  if(!payload.name)return NextResponse.json({error:"Името е задължително."},{status:400});
  const {error}=await db().from("billionaire_content").upsert(payload,{onConflict:"uri"});
  if(error)throw error;
  return NextResponse.json({ok:true});
 }catch(e){return NextResponse.json({error:e instanceof Error?e.message:"Грешка при запис."},{status:500})}
}
async function fetchWikipediaBio(name: string): Promise<{ text: string; imageUrl: string | null; title: string } | null> {
  const headers = { Accept: "application/json", "User-Agent": "PoznayCenata/1.0 (billionaire biography lookup)" };
  const searchUrl = new URL("https://en.wikipedia.org/w/api.php");
  searchUrl.search = new URLSearchParams({ action: "query", list: "search", srsearch: `\"${name}\"`, srlimit: "5", format: "json", utf8: "1" }).toString();
  const searchResponse = await fetch(searchUrl, { headers, cache: "no-store", signal: AbortSignal.timeout(12000) });
  if (!searchResponse.ok) return null;
  const searchData = await searchResponse.json();
  const hits = Array.isArray(searchData?.query?.search) ? searchData.query.search : [];
  const normalize = (v: string) => v.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const wanted = normalize(name);
  const hit = hits.find((x: any) => normalize(String(x.title || "")) === wanted) || hits[0];
  if (!hit?.title) return null;
  const summaryUrl = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(String(hit.title).replace(/ /g, "_"))}`;
  const summaryResponse = await fetch(summaryUrl, { headers, cache: "no-store", signal: AbortSignal.timeout(12000) });
  if (!summaryResponse.ok) return null;
  const summary = await summaryResponse.json();
  const extract = typeof summary?.extract === "string" ? summary.extract.trim() : "";
  if (!extract || summary?.type === "disambiguation") return null;
  const imageUrl = typeof summary?.originalimage?.source === "string" ? summary.originalimage.source :
    typeof summary?.thumbnail?.source === "string" ? summary.thumbnail.source : null;
  return { text: extract, imageUrl, title: String(summary?.title || hit.title) };
}

export async function POST(req:NextRequest){
 if(!isAdminRequest(req))return NextResponse.json({error:"Няма администраторски достъп."},{status:401});
 try{
  const b=await req.json();let text=String(b.text||"").trim();let imageUrl:string|null=null;let source="manual";
  const uri=typeof b.uri==="string"?b.uri.trim():"";
  const name=typeof b.name==="string"?b.name.trim():"";
  if(!text && uri){
   const [bioResult,infoResult]=await Promise.all([
    fetch(`${API}/profile/${encodeURIComponent(uri)}/bio`,{cache:"no-store",signal:AbortSignal.timeout(10000)}).then(async r=>r.ok?await r.json():{}).catch(()=>({})),
    fetch(`${API}/profile/${encodeURIComponent(uri)}/info`,{cache:"no-store",signal:AbortSignal.timeout(10000)}).then(async r=>r.ok?await r.json():{}).catch(()=>({}))
   ]);
   text=txt(pick(bioResult,["bio","biography","about","description","summary","text"])) || txt(pick(infoResult,["bio","biography","about","description","summary","text"]));
   imageUrl=txt(pick(infoResult,["image","imageUrl","image_url","photo","photoUrl","portrait","picture"])) || null;
   if(text)source="rtb";
  }
  if(!text && name){
   const wiki=await fetchWikipediaBio(name);
   if(wiki){text=wiki.text;imageUrl=imageUrl||wiki.imageUrl;source="wikipedia";}
  }
  if(!text)return NextResponse.json({error:"Не намерих биография нито в RTB, нито в Wikipedia. Можеш да въведеш текста ръчно."},{status:404});
  const url=`https://api.mymemory.translated.net/get?q=${encodeURIComponent(text.slice(0,4500))}&langpair=en|bg`;
  const r=await fetch(url,{cache:"no-store",signal:AbortSignal.timeout(15000)});if(!r.ok)throw new Error("Услугата за превод не отговори.");
  const d=await r.json();const translated=String(d?.responseData?.translatedText||"").trim();
  if(!translated||d?.responseStatus!==200)throw new Error("Неуспешен превод. Можеш да въведеш българския текст ръчно.");
  return NextResponse.json({translation:translated,original:text,imageUrl,source});
 }catch(e){return NextResponse.json({error:e instanceof Error?e.message:"Грешка при изтегляне или превод."},{status:502})}
}
