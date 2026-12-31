import { NextRequest,NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { isAdminRequest } from "@/lib/admin/session";
export const runtime="nodejs";
function db(){const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.SUPABASE_SERVICE_ROLE_KEY;if(!url||!key)throw new Error("Supabase не е конфигуриран.");return createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});}
export async function GET(request:NextRequest){
 if(!isAdminRequest(request))return NextResponse.json({error:"Няма администраторски достъп."},{status:401});
 try{const supabase=db();const {data,error}=await supabase.from("guest_players").select("id,display_name,total_points,rounds_played,best_streak,leaderboard_hidden").order("total_points",{ascending:false});if(error)throw error;
 const tables=["guest_guesses","guest_property_guesses","guest_billionaire_guesses"];const all=await Promise.all(tables.map(t=>supabase.from(t).select("guest_id,points")));
 for(let i=0;i<all.length;i++)if(all[i].error)throw all[i].error;
 const result=(data||[]).map((p:any)=>{const sums=all.map(x=>(x.data||[]).filter((g:any)=>g.guest_id===p.id));const points=sums.map(a=>a.reduce((n:number,g:any)=>n+(Number(g.points)||0),0));const rounds=sums.map(a=>a.length);return{...p,car_points:points[0],property_points:points[1],billionaire_points:points[2],car_rounds:rounds[0],property_rounds:rounds[1],billionaire_rounds:rounds[2]};});
 return NextResponse.json({players:result});
 }catch(e){return NextResponse.json({error:e instanceof Error?e.message:"Грешка при зареждане."},{status:500});}
}
export async function PATCH(request:NextRequest){
 if(!isAdminRequest(request))return NextResponse.json({error:"Няма администраторски достъп."},{status:401});
 const body=await request.json().catch(()=>({}));if(typeof body.id!=="string"||typeof body.hidden!=="boolean")return NextResponse.json({error:"Невалидни данни."},{status:400});
 try{const {error}=await db().from("guest_players").update({leaderboard_hidden:body.hidden}).eq("id",body.id);if(error)throw error;return NextResponse.json({ok:true});}
 catch(e){return NextResponse.json({error:e instanceof Error?e.message:"Грешка при запис."},{status:500});}
}
