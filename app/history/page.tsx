"use client";
import {useEffect,useState} from "react";
const KEY="poznay_guest_player_v1";
export default function History(){
 const [rows,setRows]=useState<any[]>([]),[error,setError]=useState("Зареждане…");
 useEffect(()=>{let s:any;try{s=JSON.parse(localStorage.getItem(KEY)||"null")}catch{}if(!s?.player?.id||!s?.token){setError("Влез в профила си от началната страница, за да видиш историята.");return;}void fetch(`/api/history?guestId=${encodeURIComponent(s.player.id)}&token=${encodeURIComponent(s.token)}`,{cache:"no-store"}).then(async r=>{const j=await r.json();if(!r.ok)throw new Error(j.error);setRows(j.history||[]);setError("");}).catch(e=>setError(e.message||"Грешка."));},[]);
 return <main className="wrap section"><a className="textLink" href="/">← Начало</a><h1>Моята история на прогнозите</h1>{error&&<div className="notice">{error}</div>}{rows.map((r:any)=><article className="panel pad" key={r.id} style={{marginTop:12}}><b>{r.listings?.title||"Автомобил"}</b><div className="leader"><span>Твоя цена: {Number(r.guess_eur).toLocaleString("bg-BG")} €</span><span>Реална: {Number(r.listings?.price_eur||0).toLocaleString("bg-BG")} €</span><strong>{r.points} т.</strong></div><small className="muted">Разлика {Number(r.difference_percent).toFixed(1)}% · {new Date(r.created_at).toLocaleString("bg-BG")}</small>{r.listings?.source_url&&<p><a className="textLink" href={r.listings.source_url} target="_blank" rel="noreferrer">Оригинална обява ↗</a></p>}</article>)}{!error&&!rows.length&&<p className="muted">Все още нямаш записани прогнози.</p>}</main>
}
