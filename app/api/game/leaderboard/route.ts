import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
export const runtime = "nodejs";
const valid = new Set(["all","cars","properties","billionaires"]);
export async function GET(request: Request) {
 const url=process.env.NEXT_PUBLIC_SUPABASE_URL, key=process.env.SUPABASE_SERVICE_ROLE_KEY;
 if(!url||!key)return NextResponse.json({error:"Сървърът не е конфигуриран."},{status:503});
 const supabase=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
 const mode=new URL(request.url).searchParams.get("mode")||"all";
 if(!valid.has(mode))return NextResponse.json({error:"Невалидна категория."},{status:400});
 const {data:players,error:playerError}=await supabase.from("guest_players").select("id,display_name,total_points,rounds_played,best_streak,leaderboard_hidden");
 if(playerError)return NextResponse.json({error:playerError.message},{status:500});
 const visible=(players||[]).filter((p:any)=>!p.leaderboard_hidden);
 if(mode==="all")return NextResponse.json({players:visible.map((p:any)=>({id:p.id,display_name:p.display_name,total_points:p.total_points,rounds_played:p.rounds_played,best_streak:p.best_streak})).sort((a:any,b:any)=>b.total_points-a.total_points||a.rounds_played-b.rounds_played).slice(0,10)});
 const table=mode==="cars"?"guest_guesses":mode==="properties"?"guest_property_guesses":"guest_billionaire_guesses";
 const {data:guesses,error}=await supabase.from(table).select("guest_id,points");
 if(error)return NextResponse.json({error:error.message},{status:500});
 const totals=new Map<string,{points:number;rounds:number}>();
 for(const g of guesses||[]){const old=totals.get(g.guest_id)||{points:0,rounds:0};old.points+=Number(g.points)||0;old.rounds++;totals.set(g.guest_id,old);}
 const result=visible.map((p:any)=>{const t=totals.get(p.id)||{points:0,rounds:0};return{id:p.id,display_name:p.display_name,total_points:t.points,rounds_played:t.rounds,best_streak:p.best_streak};}).filter((p:any)=>p.rounds_played>0).sort((a:any,b:any)=>b.total_points-a.total_points||a.rounds_played-b.rounds_played).slice(0,10);
 return NextResponse.json({players:result});
}
