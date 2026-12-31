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
function findBio(value:any, depth=0):string {
 if(depth>5 || value==null) return "";
 if(typeof value === "string") {
  const clean=value.trim();
  // Avoid treating arbitrary JSON fragments or URLs as biography text.
  return clean.length>40 && !/^https?:\/\//i.test(clean) ? clean : "";
 }
 if(Array.isArray(value)) return value.map(v=>findBio(v,depth+1)).find(Boolean) || "";
 if(typeof value !== "object") return "";
 const direct=txt(pick(value,["bio","biography","about","description","summary","text","content","body"]));
 if(direct && direct.length>40) return direct;
 for(const key of ["data","result","profile","person","info","details","content"]){
  const found=findBio(value[key],depth+1); if(found) return found;
 }
 return "";
}
async function fetchRtbProfilePart(uri:string, part:"info"|"bio") {
 const response=await fetch(`${API}/profile/${encodeURIComponent(uri)}/${part}`,{
  cache:"no-store",headers:{Accept:"application/json"},signal:AbortSignal.timeout(15000)
 });
 if(!response.ok) return {status:response.status,data:null};
 const data=await response.json().catch(()=>null);
 return {status:response.status,data};
}
export async function POST(req:NextRequest){
 if(!isAdminRequest(req))return NextResponse.json({error:"Няма администраторски достъп."},{status:401});
 try{
  const b=await req.json();
  const uri=typeof b.uri==="string"?b.uri.trim():"";
  let original=String(b.text||"").trim();
  let profileStatus:{info:number,bio:number}|null=null;
  if(!original && uri){
   // Use the same two RTB endpoints as the game API: /info and /bio.
   const [info,bio]=await Promise.all([
    fetchRtbProfilePart(uri,"info").catch(()=>({status:0,data:null})),
    fetchRtbProfilePart(uri,"bio").catch(()=>({status:0,data:null}))
   ]);
   profileStatus={info:info.status,bio:bio.status};
   original=findBio(bio.data)||findBio(info.data);
  }
  if(!original){
   return NextResponse.json({error:"RTB не върна биография за този профил.",debug:profileStatus},{status:404});
  }
  const url=`https://api.mymemory.translated.net/get?q=${encodeURIComponent(original.slice(0,4500))}&langpair=en|bg`;
  const r=await fetch(url,{cache:"no-store",headers:{Accept:"application/json"},signal:AbortSignal.timeout(15000)});
  if(!r.ok)throw new Error(`Услугата за превод върна статус ${r.status}.`);
  const d=await r.json();
  const translated=String(d?.responseData?.translatedText||"").trim();
  if(!translated||Number(d?.responseStatus)!==200)throw new Error("Неуспешен превод. Можеш да въведеш българския текст ръчно.");
  return NextResponse.json({translation:translated,original});
 }catch(e){
  return NextResponse.json({error:e instanceof Error?e.message:"Грешка при изтегляне или превод на биографията."},{status:502});
 }
}
