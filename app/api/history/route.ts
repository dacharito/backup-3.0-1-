import { NextRequest,NextResponse } from "next/server";
import {createHash} from "node:crypto";
import {createClient} from "@supabase/supabase-js";
export const runtime="nodejs";
export async function GET(req:NextRequest){
 const id=req.nextUrl.searchParams.get("guestId")||"",token=req.nextUrl.searchParams.get("token")||"";
 if(!id||!token)return NextResponse.json({error:"Влез в профила си."},{status:401});
 const s=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!,process.env.SUPABASE_SERVICE_ROLE_KEY!,{auth:{persistSession:false,autoRefreshToken:false}});
 const hash=createHash("sha256").update(token).digest("hex");
 const {data:p}=await s.from("guest_players").select("id").eq("id",id).eq("token_hash",hash).maybeSingle();
 if(!p)return NextResponse.json({error:"Сесията не е валидна."},{status:401});
 const {data,error}=await s.from("guest_guesses").select("id,guess_eur,points,difference_percent,created_at,listings(title,price_eur,source_url)").eq("guest_id",id).order("created_at",{ascending:false}).limit(100);
 if(error)return NextResponse.json({error:error.message},{status:500});
 return NextResponse.json({history:data||[]});
}
