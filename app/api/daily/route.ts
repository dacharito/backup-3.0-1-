import { NextRequest, NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
export const runtime = "nodejs";
const db=()=>createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!,process.env.SUPABASE_SERVICE_ROLE_KEY!,{auth:{persistSession:false,autoRefreshToken:false}});
const today=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Sofia",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
async function player(s:any,id:string,token:string){if(!id||!token)return null;const hash=createHash("sha256").update(token).digest("hex");const {data}=await s.from("guest_players").select("id,display_name,token_hash").eq("id",id).eq("token_hash",hash).maybeSingle();return data;}
export async function GET(req:NextRequest){
 try{
  const s=db(),date=today(),id=req.nextUrl.searchParams.get("guestId")||"",token=req.nextUrl.searchParams.get("token")||"";
  const {data:all,error}=await s.from("listings").select("id,title,subtitle,details,image_urls,image_url,source_name").eq("status","published").eq("category","Автомобили");
  if(error)return NextResponse.json({error:error.message},{status:500});
  const eligible=(all||[]).filter((x:any)=>Array.isArray(x.image_urls)&&x.image_urls.filter((u:any)=>typeof u==="string"&&u.trim()).length>=5);
  const cars=eligible.sort((a:any,b:any)=>{const aa=createHash("sha256").update(date+":"+a.id).digest("hex");const bb=createHash("sha256").update(date+":"+b.id).digest("hex");return aa.localeCompare(bb)}).slice(0,5).map((x:any,i:number)=>({...x,slot:i+1,image_urls:x.image_urls.filter((u:string)=>u.trim()).slice(0,20)}));
  let guesses:any[]=[];if(id&&token){const p=await player(s,id,token);if(p){const {data}=await s.from("daily_challenge_guesses").select("slot,listing_id,guess_eur,points,difference_percent").eq("challenge_date",date).eq("guest_id",id);guesses=data||[];}}
  const {data:leaders}=await s.from("daily_challenge_guesses").select("guest_id,points,guest_players(display_name)").eq("challenge_date",date);
  const grouped=new Map<string,any>();for(const g of (leaders||[]) as any[]){const old=grouped.get(g.guest_id)||{guest_id:g.guest_id,name:g.guest_players?.display_name||"Играч",points:0,played:0};old.points+=g.points;old.played++;grouped.set(g.guest_id,old);}
  const leaderboard=[...grouped.values()].sort((a,b)=>b.points-a.points||b.played-a.played).slice(0,20);
  return NextResponse.json({date,cars,guesses,leaderboard});
 }catch(e){return NextResponse.json({error:e instanceof Error?e.message:"Грешка."},{status:500});}
}
export async function POST(req:NextRequest){
 try{
  const b=await req.json(),s=db(),date=today(),p=await player(s,b.guestId,b.token);
  if(!p)return NextResponse.json({error:"Влез в профила си, за да участваш."},{status:401});
  const slot=Number(b.slot),guess=Number(b.guess);if(!Number.isInteger(slot)||slot<1||slot>5||!Number.isFinite(guess)||guess<=0)return NextResponse.json({error:"Невалидна прогноза."},{status:400});
  const {data:all}=await s.from("listings").select("id,image_urls").eq("status","published").eq("category","Автомобили");
  const eligible=(all||[]).filter((x:any)=>Array.isArray(x.image_urls)&&x.image_urls.filter((u:any)=>typeof u==="string"&&u.trim()).length>=5).map((x:any)=>x.id).sort((a:string,b:string)=>{const aa=createHash("sha256").update(date+":"+a).digest("hex");const bb=createHash("sha256").update(date+":"+b).digest("hex");return aa.localeCompare(bb)});
  const listingId=eligible[slot-1];if(!listingId)return NextResponse.json({error:"Няма достатъчно автомобили за днешното предизвикателство."},{status:409});
  const {data:listing}=await s.from("listings").select("price_eur,source_url").eq("id",listingId).single();if(!listing)return NextResponse.json({error:"Автомобилът не е наличен."},{status:404});
  const diff=Math.abs(guess-Number(listing.price_eur))/Number(listing.price_eur),points=Math.max(0,Math.round(1000*(1-diff*2)))+(diff<.03?250:0);
  const {error}=await s.from("daily_challenge_guesses").insert({challenge_date:date,slot,guest_id:p.id,listing_id:listingId,guess_eur:guess,points,difference_percent:diff*100});
  if(error?.code==="23505")return NextResponse.json({error:"Вече си играл този автомобил днес."},{status:409});
  if(error)return NextResponse.json({error:error.message},{status:500});
  return NextResponse.json({points,diff,price:Number(listing.price_eur),sourceUrl:listing.source_url});
 }catch(e){return NextResponse.json({error:e instanceof Error?e.message:"Грешка."},{status:500});}
}
