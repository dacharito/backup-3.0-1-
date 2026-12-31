import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { isAdminRequest } from "@/lib/admin/session";
export const runtime = "nodejs";
function db(){const url=process.env.NEXT_PUBLIC_SUPABASE_URL;const key=process.env.SUPABASE_SERVICE_ROLE_KEY;if(!url||!key)throw new Error("Supabase не е конфигуриран.");return createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});}
export async function GET(request:NextRequest){
 if(!isAdminRequest(request))return NextResponse.json({error:"Няма администраторски достъп."},{status:401});
 try{const supabase=db();const {data,error}=await supabase.from("properties").select("id,external_id,title,price_eur,area_sqm,location,property_type,description,image_urls,source_url,status,created_at").order("created_at",{ascending:false}).limit(1000);if(error)throw error;return NextResponse.json({properties:data||[]});}
 catch(e){return NextResponse.json({error:e instanceof Error?e.message:"Грешка при зареждане."},{status:500});}
}
export async function PATCH(request:NextRequest){
 if(!isAdminRequest(request))return NextResponse.json({error:"Няма администраторски достъп."},{status:401});
 try{
  const supabase=db();const body=await request.json().catch(()=>({}));
  if(body.action==="approve_all"){
   const {data,error}=await supabase.from("properties").update({status:"published",updated_at:new Date().toISOString()}).eq("status","draft").gte("price_eur",1).select("id");
   if(error)throw error;return NextResponse.json({approved:data?.length||0});
  }
  if(typeof body.id!=="string"||!["draft","published","archived"].includes(body.status))return NextResponse.json({error:"Невалидна промяна."},{status:400});
  const {error}=await supabase.from("properties").update({status:body.status,updated_at:new Date().toISOString()}).eq("id",body.id);
  if(error)throw error;return NextResponse.json({ok:true});
 }catch(e){return NextResponse.json({error:e instanceof Error?e.message:"Грешка при запис."},{status:500});}
}
