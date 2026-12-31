'use client';
import { useEffect, useState } from "react";
type Billionaire = {uri:string;name:string;country:string;industry:string;bioOriginal:string;bioBg:string;imageUrl:string;networth:number;active:boolean;hasOverride:boolean};
type Listing = { id:string; title:string; subtitle:string|null; category:string; details:string[]; price_eur:number; image_url:string|null; image_urls:string[]|null; source_name:string|null; source_url:string|null; status:string; created_at:string };
const money=(n:number)=>new Intl.NumberFormat("bg-BG",{maximumFractionDigits:0}).format(n)+" €";
const photos=(x:Listing)=>Array.isArray(x.image_urls)&&x.image_urls.length?x.image_urls:(x.image_url?[x.image_url]:[]);
const KNOWN_BRANDS = ["Alfa Romeo","Mercedes-Benz","Land Rover","Aston Martin","Rolls-Royce","Volkswagen","Chevrolet","Mitsubishi","Lamborghini","Maserati","Citroën","Škoda","Skoda","Hyundai","Renault","Peugeot","Toyota","Nissan","Subaru","Suzuki","Porsche","Ferrari","Bentley","Dacia","Dodge","Fiat","Honda","Jaguar","Jeep","Kia","Lexus","Mazda","Mini","Opel","Seat","Tesla","Volvo","Audi","BMW","Cupra","Ford","Saab","Smart","Lada"];
function getMakeModel(title:string){
 const clean=title.trim().replace(/\s+/g," ");
 const lower=clean.toLocaleLowerCase("bg");
 const make=KNOWN_BRANDS.slice().sort((a,b)=>b.length-a.length).find(b=>lower.startsWith(b.toLocaleLowerCase("bg")));
 if(!make) return {make:"Неразпозната марка",model:""};
 const rest=clean.slice(make.length).trim().replace(/^[-–—:]+\s*/,"");
 const words=rest.split(" ").filter(Boolean);
 let model=words[0]||"";
 if(/^model$/i.test(model)&&words[1]) model+=" "+words[1];
 if(/^range$/i.test(model)&&words[1]) model+=" "+words[1];
 if(/^grand$/i.test(model)&&words[1]) model+=" "+words[1];
 return {make,model};
}
export default function Admin(){
 const [rows,setRows]=useState<Listing[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState(""),[notice,setNotice]=useState(""),[filter,setFilter]=useState("all"),[busy,setBusy]=useState(""),[galleryDrafts,setGalleryDrafts]=useState<Record<string,string>>({}),[refreshing,setRefreshing]=useState(false),[approvingAll,setApprovingAll]=useState(false),[importPages,setImportPages]=useState("3"),[importing,setImporting]=useState(false),[importResult,setImportResult]=useState(""),[lightbox,setLightbox]=useState<{urls:string[];index:number;title:string}|null>(null),[makeFilter,setMakeFilter]=useState("all"),[modelFilter,setModelFilter]=useState("all"),[sortBy,setSortBy]=useState("newest"),[search,setSearch]=useState(""),[section,setSection]=useState<"cars"|"billionaires"|"multiplayer">("cars"),[mpRooms,setMpRooms]=useState<any[]>([]),[mpLoading,setMpLoading]=useState(false),[mpError,setMpError]=useState(""),[mpNotice,setMpNotice]=useState(""),[mpBusy,setMpBusy]=useState(""),[billionaires,setBillionaires]=useState<Billionaire[]>([]),[bLoading,setBLoading]=useState(false),[bSaving,setBSaving]=useState(""),[bError,setBError]=useState(""),[bNotice,setBNotice]=useState(""),[bSearch,setBSearch]=useState(""),[bDrafts,setBDrafts]=useState<Record<string,Billionaire>>({}),[bBulk,setBBulk]=useState(false),[bBulkProgress,setBBulkProgress]=useState("");
 async function load(){setLoading(true);setError("");try{const r=await fetch("/api/admin/listings",{cache:"no-store"});const d=await r.json();if(r.status===401){location.href="/login";return}if(!r.ok)throw new Error(d.error||"Грешка.");setRows(d.listings||[]);setGalleryDrafts(Object.fromEntries((d.listings||[]).map((x:Listing)=>[x.id,photos(x).join("\n")])));}catch(e){setError(e instanceof Error?e.message:"Грешка при зареждане.")}finally{setLoading(false)}}
 useEffect(()=>{void load()},[]);
 useEffect(()=>{if(!lightbox)return;const key=(e:KeyboardEvent)=>{if(e.key==="Escape")setLightbox(null);if(e.key==="ArrowRight")setLightbox(v=>v?({...v,index:(v.index+1)%v.urls.length}):v);if(e.key==="ArrowLeft")setLightbox(v=>v?({...v,index:(v.index-1+v.urls.length)%v.urls.length}):v)};window.addEventListener("keydown",key);return()=>window.removeEventListener("keydown",key)},[lightbox]);
 async function changeStatus(id:string,status:string){setBusy(id);setError("");try{const r=await fetch("/api/admin/listings",{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({id,status})});const d=await r.json();if(!r.ok)throw new Error(d.error||"Грешка.");await load()}catch(e){setError(e instanceof Error?e.message:"Грешка при запис.")}finally{setBusy("")}}
 async function approveAll(){
  const pending=rows.filter(x=>x.status==="draft");
  const eligible=pending.filter(x=>photos(x).length>=5);
  if(!eligible.length){setNotice("Няма чернови с поне 5 снимки за одобрение.");return}
  if(!window.confirm(`Ще бъдат одобрени всички чакащи обяви с поне 5 валидни снимки в базата данни. Обявите с под 5 снимки ще останат чернови. Продължаваме ли?`))return;
  setApprovingAll(true);setError("");setNotice("");
  try{
   const r=await fetch("/api/admin/listings",{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"approve_all"})});
   const d=await r.json();if(!r.ok)throw new Error(d.error||"Грешка при групово одобрение.");
   setNotice(`Одобрени: ${d.approved} от ${d.totalDrafts ?? d.approved + d.skipped} чакащи. Пропуснати (под 5 валидни снимки): ${d.skipped}.`);
   await load();
  }catch(e){setError(e instanceof Error?e.message:"Грешка при групово одобрение.")}
  finally{setApprovingAll(false)}
 }
 async function saveGallery(id:string){setBusy(id);setError("");try{const imageUrls=(galleryDrafts[id]||"").split(/\r?\n/).map(x=>x.trim()).filter(Boolean);const r=await fetch("/api/admin/listings",{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({id,imageUrls})});const d=await r.json();if(!r.ok)throw new Error(d.error||"Грешка при запис на снимките.");await load();setNotice("Галерията е запазена.")}catch(e){setError(e instanceof Error?e.message:"Грешка при запис.")}finally{setBusy("")}}
 async function refreshOldGalleries(){setRefreshing(true);setError("");setNotice("");try{const r=await fetch("/api/admin/refresh-galleries",{method:"POST"});const d=await r.json();if(!r.ok)throw new Error(d.error||"Неуспешно обновяване.");setNotice(`Проверени: ${d.checked}. Обновени галерии: ${d.updated}. Все още под 5 снимки: ${d.notEnough}. Грешки: ${d.failed}.`);await load()}catch(e){setError(e instanceof Error?e.message:"Грешка при обновяване.")}finally{setRefreshing(false)}}
 async function importCars(){
  setImporting(true);setError("");setNotice("");setImportResult("");
  try{
   const r=await fetch("/api/import-cars",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({pages:Number(importPages)})});
   const d=await r.json();
   if(r.status===401){location.href="/login";return}
   if(!r.ok)throw new Error(d.error||"Импортирането не беше успешно.");
   const errors=Array.isArray(d.errors)?d.errors:[];
   setImportResult(`Обработени: ${d.imported||0}. Пропуснати: ${d.skipped||0}. API заявки в това импортиране: ${d.apiRequestsUsed||0}. Оставащ дневен лимит: ${d.dailyRemaining ?? "неизвестен"} от ${d.dailyLimit||100}. Новите обяви са добавени като чернови за одобрение.${errors.length?" Грешки: "+errors.join(" | "):""}`);
   await load();
  }catch(e){setError(e instanceof Error?e.message:"Грешка при импортиране.")}
  finally{setImporting(false)}
 }
 async function loadBillionaires(){
  setBLoading(true);setBError("");
  try{const r=await fetch("/api/admin/billionaires",{cache:"no-store"});const d=await r.json();if(r.status===401){location.href="/login";return}if(!r.ok)throw new Error(d.error||"Грешка при зареждане на милиардерите.");setBillionaires(d.people||[]);setBDrafts(Object.fromEntries((d.people||[]).map((x:Billionaire)=>[x.uri,x])))}catch(e){setBError(e instanceof Error?e.message:"Грешка.")}finally{setBLoading(false)}
 }
 async function saveBillionaire(uri:string){
  const x=bDrafts[uri];if(!x)return;setBSaving(uri);setBError("");setBNotice("");
  try{const r=await fetch("/api/admin/billionaires",{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify(x)});const d=await r.json();if(!r.ok)throw new Error(d.error||"Грешка при запис.");setBNotice(`Запазени промени за ${x.name}.`);await loadBillionaires()}catch(e){setBError(e instanceof Error?e.message:"Грешка при запис.")}finally{setBSaving("")}
 }
 async function translateBio(uri:string){
  const x=bDrafts[uri];if(!x)return;setBSaving(uri);setBError("");
  try{const source=x.bioOriginal||"";const r=await fetch("/api/admin/billionaires",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({text:source,uri,name:x.name})});const d=await r.json();if(!r.ok)throw new Error(d.error||"Преводът не успя.");setBDrafts(v=>({...v,[uri]:{...v[uri],bioOriginal:v[uri].bioOriginal||d.original||"",bioBg:d.translation,imageUrl:v[uri].imageUrl||d.imageUrl||""}}));setBNotice("Преводът е готов. Натисни „Запази“ за да го съхраниш.")}catch(e){setBError(e instanceof Error?e.message:"Грешка при превод.")}finally{setBSaving("")}
 }
 async function bulkTranslateAndSave(){
  const pending=billionaires.filter(person=>{
   const x=bDrafts[person.uri]||person;
   return !(x.bioOriginal?.trim()&&x.bioBg?.trim());
  });
  if(!pending.length){setBNotice("Всички биографии вече имат оригинал и превод.");return;}
  if(!window.confirm(`Ще бъдат обработени ${pending.length} милиардера без пълна биография. За всеки ще се потърси оригинален текст, ще се преведе и ще се запази автоматично. Процесът може да отнеме време. Продължаваме ли?`))return;
  setBBulk(true);setBError("");setBNotice("");
  let saved=0,failed=0;const failures:string[]=[];
  try{
   for(let i=0;i<pending.length;i++){
    const person=pending[i];const current=bDrafts[person.uri]||person;
    setBBulkProgress(`Обработвам ${i+1} от ${pending.length}: ${current.name}…`);
    try{
     const tr=await fetch("/api/admin/billionaires",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({text:current.bioOriginal||"",uri:current.uri,name:current.name})});
     const td=await tr.json();if(!tr.ok)throw new Error(td.error||"Неуспешно извличане или превод.");
     const updated:Billionaire={...current,bioOriginal:td.original||current.bioOriginal||"",bioBg:td.translation||"",imageUrl:current.imageUrl||td.imageUrl||""};
     const sr=await fetch("/api/admin/billionaires",{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify(updated)});
     const sd=await sr.json();if(!sr.ok)throw new Error(sd.error||"Неуспешен запис.");
     setBDrafts(v=>({...v,[person.uri]:updated}));saved++;
    }catch(e){failed++;failures.push(`${current.name}: ${e instanceof Error?e.message:"грешка"}`)}
    if(i<pending.length-1)await new Promise(resolve=>setTimeout(resolve,700));
   }
   setBNotice(`Груповата обработка приключи. Запазени: ${saved}. Неуспешни: ${failed}.${failures.length?" Първи грешки: "+failures.slice(0,5).join(" | "):""}`);
   await loadBillionaires();
  }finally{setBBulk(false);setBBulkProgress("")}
 }
 async function disableUntranslatedBillionaires(){
  const targets=billionaires.filter(person=>{
   const x=bDrafts[person.uri]||person;
   return !x.bioBg?.trim() && x.active!==false;
  });
  if(!targets.length){setBNotice("Няма активни милиардери без български превод.");return;}
  if(!window.confirm(`Ще бъдат изключени ${targets.length} активни милиардера без българска биография. Профилите с превод няма да бъдат променяни. Продължаваме ли?`))return;
  setBBulk(true);setBError("");setBNotice("");
  let saved=0,failed=0;const failures:string[]=[];
  try{
   for(let i=0;i<targets.length;i++){
    const person=targets[i];const current=bDrafts[person.uri]||person;
    const updated={...current,active:false};
    setBBulkProgress(`Изключвам ${i+1} от ${targets.length}: ${current.name}…`);
    try{
     const r=await fetch("/api/admin/billionaires",{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify(updated)});
     const d=await r.json();if(!r.ok)throw new Error(d.error||"Грешка при запис.");
     setBDrafts(v=>({...v,[person.uri]:updated}));saved++;
    }catch(e){failed++;failures.push(`${current.name}: ${e instanceof Error?e.message:"грешка"}`)}
    if(i<targets.length-1)await new Promise(resolve=>setTimeout(resolve,150));
   }
   setBNotice(`Изключването приключи. Изключени: ${saved}. Неуспешни: ${failed}.${failures.length?" Първи грешки: "+failures.slice(0,5).join(" | "):""}`);
   await loadBillionaires();
  }finally{setBBulk(false);setBBulkProgress("")}
 }
 async function saveAllBillionaires(){
  if(!window.confirm(`Ще бъдат запазени редакциите на ${billionaires.length} профила. Продължаваме ли?`))return;
  setBBulk(true);setBError("");setBNotice("");let saved=0,failed=0;const failures:string[]=[];
  try{
   for(let i=0;i<billionaires.length;i++){
    const person=billionaires[i];const x=bDrafts[person.uri]||person;setBBulkProgress(`Запазвам ${i+1} от ${billionaires.length}: ${x.name}…`);
    try{const r=await fetch("/api/admin/billionaires",{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify(x)});const d=await r.json();if(!r.ok)throw new Error(d.error||"Грешка при запис.");saved++}catch(e){failed++;failures.push(`${x.name}: ${e instanceof Error?e.message:"грешка"}`)}
   }
   setBNotice(`Груповото запазване приключи. Запазени: ${saved}. Неуспешни: ${failed}.${failures.length?" Грешки: "+failures.slice(0,5).join(" | "):""}`);await loadBillionaires();
  }finally{setBBulk(false);setBBulkProgress("")}
 }
 async function loadMultiplayerRooms(){
  setMpLoading(true);setMpError("");setMpNotice("");
  try{const r=await fetch("/api/admin/multiplayer",{cache:"no-store"});const d=await r.json();if(r.status===401){location.href="/login";return}if(!r.ok)throw new Error(d.error||"Грешка при зареждане на стаите.");setMpRooms(Array.isArray(d.rooms)?d.rooms:[])}
  catch(e){setMpError(e instanceof Error?e.message:"Грешка при зареждане на стаите.")}
  finally{setMpLoading(false)}
 }
 async function manageMultiplayerRoom(roomId:string,action:"close"|"delete"){
  const room=mpRooms.find(x=>x?.id===roomId);
  if(!room)return;
  const prompt=action==="close"?`Да затворя принудително стая ${room.code}?`:`Да изтрия стая ${room.code} и всички нейни рундове, прогнози и участници?`;
  if(!window.confirm(prompt))return;
  setMpBusy(roomId);setMpError("");setMpNotice("");
  try{const r=await fetch("/api/admin/multiplayer",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({roomId,action})});const d=await r.json();if(!r.ok)throw new Error(d.error||"Операцията не беше успешна.");setMpNotice(action==="close"?`Стая ${room.code} е затворена.`:`Стая ${room.code} е изтрита.`);await loadMultiplayerRooms()}
  catch(e){setMpError(e instanceof Error?e.message:"Грешка при управление на стаята.")}
  finally{setMpBusy("")}
 }
 async function logout(){await fetch("/api/admin/logout",{method:"POST"});location.href="/"}
 const statusRows=rows.filter(x=>filter==="all"||x.status===filter);
 const makeOptions=Array.from(new Set(statusRows.map(x=>getMakeModel(x.title).make))).sort((a,b)=>a.localeCompare(b,"bg"));
 const modelOptions=Array.from(new Set(statusRows.filter(x=>makeFilter==="all"||getMakeModel(x.title).make===makeFilter).map(x=>getMakeModel(x.title).model).filter(Boolean))).sort((a,b)=>a.localeCompare(b,"bg"));
 const visible=statusRows.filter(x=>{
   const parsed=getMakeModel(x.title);
   const matchesMake=makeFilter==="all"||parsed.make===makeFilter;
   const matchesModel=modelFilter==="all"||parsed.model===modelFilter;
   const q=search.trim().toLocaleLowerCase("bg");
   const matchesSearch=!q||`${x.title} ${x.subtitle||""} ${(x.details||[]).join(" ")}`.toLocaleLowerCase("bg").includes(q);
   return matchesMake&&matchesModel&&matchesSearch;
 }).sort((a,b)=>{
   if(sortBy==="make") return getMakeModel(a.title).make.localeCompare(getMakeModel(b.title).make,"bg")||getMakeModel(a.title).model.localeCompare(getMakeModel(b.title).model,"bg");
   if(sortBy==="model") return getMakeModel(a.title).model.localeCompare(getMakeModel(b.title).model,"bg")||getMakeModel(a.title).make.localeCompare(getMakeModel(b.title).make,"bg");
   if(sortBy==="price-asc") return Number(a.price_eur)-Number(b.price_eur);
   if(sortBy==="price-desc") return Number(b.price_eur)-Number(a.price_eur);
   return new Date(b.created_at).getTime()-new Date(a.created_at).getTime();
 });
 const needsPhotos=rows.filter(x=>photos(x).length<5&&x.status!=="archived").length;
 return <main className="wrap section"><div className="sectionHead"><div><div className="eyebrow">УПРАВЛЕНИЕ НА ПОЗНАЙ ЦЕНАТА</div><h1>Административен панел</h1><p className="muted">Прегледай автомобилите и одобри само обявите, които са проверени и разрешени за показване.</p></div><button className="btn secondary" onClick={logout}>Изход</button></div>
 <div className="heroStats panel pad"><div><b>{rows.length}</b><span>Всички обяви</span></div><div><b>{rows.filter(x=>x.status==="draft").length}</b><span>Чакат одобрение</span></div><div><b>{rows.filter(x=>x.status==="published").length}</b><span>Публикувани</span></div><div><b>{needsPhotos}</b><span>Под 5 снимки</span></div></div>
 <div className="panel pad" style={{display:"flex",gap:10,flexWrap:"wrap",margin:"18px 0"}}><button className={section==="cars"?"btn":"btn secondary"} onClick={()=>setSection("cars")}>🚘 Автомобили</button><button className={section==="billionaires"?"btn":"btn secondary"} onClick={()=>{setSection("billionaires");if(!billionaires.length)void loadBillionaires()}}>🌍 Billionaires</button><button className={section==="multiplayer"?"btn":"btn secondary"} onClick={()=>{setSection("multiplayer");void loadMultiplayerRooms()}}>👥 Multiplayer</button><a className="btn secondary" href="/admin/leaderboard">🏆 Глобална класация</a><a className="btn secondary" href="/admin/properties">🏠 Всички имоти</a><a className="btn secondary" href="/admin/properties">🏠 Управление на имоти</a></div>
 {section==="multiplayer"?<section className="panel pad"><div className="sectionHead"><div><div className="eyebrow">MULTIPLAYER</div><h2>Управление на стаите</h2><p className="muted">Преглед, принудително затваряне или изтриване на мултиплейър стаи.</p></div><button className="btn secondary" onClick={loadMultiplayerRooms} disabled={mpLoading||!!mpBusy}>Обнови</button></div>{mpNotice&&<div className="notice">{mpNotice}</div>}{mpError&&<div className="notice errorNotice">{mpError}</div>}{mpLoading?<p>Зареждане на стаите…</p>:!mpRooms.length?<p className="muted">Няма намерени мултиплейър стаи.</p>:<div style={{display:"grid",gap:12}}>{mpRooms.filter(x=>x?.id).map(room=><article key={room.id} className="panel pad" style={{display:"flex",justifyContent:"space-between",gap:14,alignItems:"center",flexWrap:"wrap"}}><div><b>Стая {room.code}</b><div className="muted" style={{fontSize:12,marginTop:4}}>{room.mode==="1v1"?"1 срещу 1":"1 срещу 1 срещу 1"} · {room.visibility==="public"?"Публична":"Частна"} · {room.status} · Рунд {room.current_round||0}/10</div><div className="muted" style={{fontSize:12,marginTop:4}}>Играч: {(room.multiplayer_room_players||[]).map((m:any)=>m.guest_players?.display_name||m.guest_id).join(", ")||"няма"}</div></div><div style={{display:"flex",gap:8,flexWrap:"wrap"}}>{room.status!=="cancelled"&&room.status!=="finished"&&<button className="btn secondary" disabled={mpBusy===room.id} onClick={()=>void manageMultiplayerRoom(room.id,"close")}>{mpBusy===room.id?"Обработка…":"Затвори стаята"}</button>}<button className="btn secondary" disabled={!!mpBusy} onClick={()=>void manageMultiplayerRoom(room.id,"delete")}>Изтрий</button></div></article>)}</div>}</section>:section==="billionaires"?<section className="panel pad"><div className="sectionHead"><div><div className="eyebrow">WORLD BILLIONAIRES</div><h2>Управление на милиардерите</h2><p className="muted">Редактирай българските биографии, имена, държави, индустрии и снимки. Промените се запазват отделно от външния източник.</p></div><div style={{display:"flex",gap:8,flexWrap:"wrap"}}><button className="btn secondary" onClick={loadBillionaires} disabled={bLoading||bBulk}>Обнови списъка</button><button className="btn" onClick={bulkTranslateAndSave} disabled={bLoading||bBulk||!billionaires.length}>{bBulk?"Обработване…":"Преведи и запази всички"}</button><button className="btn secondary" onClick={saveAllBillionaires} disabled={bLoading||bBulk||!billionaires.length}>Запази всички промени</button><button className="btn secondary" onClick={disableUntranslatedBillionaires} disabled={bLoading||bBulk||!billionaires.length}>Изключи всички без превод</button></div></div>
 {bBulkProgress&&<div className="notice" role="status">{bBulkProgress}</div>}
 <input className="field" placeholder="Търси име или държава…" value={bSearch} onChange={e=>setBSearch(e.target.value)} style={{maxWidth:360,marginBottom:16}}/>
 {bNotice&&<div className="notice">{bNotice}</div>}{bError&&<div className="notice errorNotice">{bError}</div>}
 {bLoading?<p>Зареждане…</p>:<div style={{display:"grid",gap:14}}>{billionaires.filter(x=>`${x.name} ${x.country}`.toLowerCase().includes(bSearch.toLowerCase())).map(person=>{const x=bDrafts[person.uri]||person;return <article key={person.uri} className="panel pad" style={{display:"grid",gap:10}}>
 <div style={{display:"flex",justifyContent:"space-between",gap:12,alignItems:"center",flexWrap:"wrap"}}><div><b>{person.name}</b><div className="muted" style={{fontSize:12}}>{person.country} · {person.networth.toLocaleString("en-US")} млн. USD {person.hasOverride?"· Има запазени редакции":""}</div></div><label style={{display:"flex",gap:8,alignItems:"center"}}><input type="checkbox" checked={x.active} onChange={e=>setBDrafts(v=>({...v,[person.uri]:{...v[person.uri],active:e.target.checked}}))}/> Активен в играта</label></div>
 <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(180px,1fr))",gap:10}}>
 <label>Име<input className="field" value={x.name} onChange={e=>setBDrafts(v=>({...v,[person.uri]:{...v[person.uri],name:e.target.value}}))}/></label>
 <label>Държава<input className="field" value={x.country} onChange={e=>setBDrafts(v=>({...v,[person.uri]:{...v[person.uri],country:e.target.value}}))}/></label>
 <label>Професия / индустрия<input className="field" value={x.industry} onChange={e=>setBDrafts(v=>({...v,[person.uri]:{...v[person.uri],industry:e.target.value}}))}/></label>
 <label>URL на снимка<input className="field" value={x.imageUrl} onChange={e=>setBDrafts(v=>({...v,[person.uri]:{...v[person.uri],imageUrl:e.target.value}}))} placeholder="https://…"/></label></div>
 <label>Оригинална биография<textarea className="field" rows={3} value={x.bioOriginal} onChange={e=>setBDrafts(v=>({...v,[person.uri]:{...v[person.uri],bioOriginal:e.target.value}}))}/></label>
 <label>Биография на български<textarea className="field" rows={3} value={x.bioBg} onChange={e=>setBDrafts(v=>({...v,[person.uri]:{...v[person.uri],bioBg:e.target.value}}))} placeholder="Кратка биография на български…"/></label>
 <div style={{display:"flex",gap:8,flexWrap:"wrap"}}><button className="btn secondary" disabled={bSaving===person.uri||bBulk} onClick={()=>translateBio(person.uri)}>Преведи на български</button><button className="btn" disabled={bSaving===person.uri||bBulk} onClick={()=>saveBillionaire(person.uri)}>{bSaving===person.uri?"Запазване…":"Запази промените"}</button></div>
 </article>})}</div>}</section>:<>
 <div className="panel pad galleryMaintenance"><div><b>Обновяване на старите обяви</b><p className="muted">Автоматично отвори оригиналните Mobile.bg / Auto.bg обяви и извлечи галерията им. Няма да променя цената или статуса.</p></div><button className="btn" onClick={refreshOldGalleries} disabled={refreshing||needsPhotos===0}>{refreshing?"Извличане на галерии…":"Обнови старите галерии"}</button></div>
 <div className="panel pad galleryMaintenance"><div><b>Импортиране на нови автомобили</b><p className="muted">Вземи нови обяви от APIforCar. Записват се само обяви с поне 5 различни снимки. Дублираните обяви се обновяват, а новите остават чернови за одобрение.</p><label style={{display:"block",marginTop:8}}><span className="muted" style={{display:"block",fontSize:12,marginBottom:6}}>Брой страници (1 страница = 1 API заявка)</span><select className="field" value={importPages} onChange={e=>setImportPages(e.target.value)} style={{maxWidth:180}}><option value="1">1 страница</option><option value="3">3 страници</option><option value="5">5 страници</option><option value="10">10 страници</option><option value="20">20 страници</option></select></label></div><button className="btn" onClick={importCars} disabled={importing||loading}>{importing?"Импортиране…":"Импортирай автомобили"}</button></div>
 {importResult&&<div className="notice" role="status">{importResult}</div>}
 {notice&&<div className="notice" role="status">{notice}</div>}{error&&<div className="notice errorNotice" role="alert">{error}</div>}
 <div className="sectionHead"><div><h2>Автомобили</h2><p className="muted">Пълен каталог: всички автомобили, включително чернови, публикувани и архивирани. Филтрирай по статус, марка и модел.</p></div><div style={{display:"flex",gap:10,alignItems:"center",flexWrap:"wrap"}}><button className="btn" onClick={approveAll} disabled={approvingAll||loading||rows.filter(x=>x.status==="draft"&&photos(x).length>=5).length===0}>{approvingAll?"Одобряване…":"Одобри всички с 5+ снимки ("+rows.filter(x=>x.status==="draft"&&photos(x).length>=5).length+")"}</button><select className="field" style={{maxWidth:220}} value={filter} onChange={e=>{setFilter(e.target.value);setMakeFilter("all");setModelFilter("all")}}><option value="draft">Чакат одобрение</option><option value="published">Публикувани</option><option value="archived">Архивирани</option><option value="all">Всички в каталога</option></select></div></div>
 <div className="panel pad" style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(170px,1fr))",gap:12,marginBottom:18}}>
  <label><span className="muted" style={{display:"block",fontSize:12,marginBottom:6}}>Търсене</span><input className="field" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Марка, модел, заглавие…"/></label>
  <label><span className="muted" style={{display:"block",fontSize:12,marginBottom:6}}>Марка</span><select className="field" value={makeFilter} onChange={e=>{setMakeFilter(e.target.value);setModelFilter("all")}}><option value="all">Всички марки</option>{makeOptions.map(m=><option key={m} value={m}>{m}</option>)}</select></label>
  <label><span className="muted" style={{display:"block",fontSize:12,marginBottom:6}}>Модел</span><select className="field" value={modelFilter} onChange={e=>setModelFilter(e.target.value)}><option value="all">Всички модели</option>{modelOptions.map(m=><option key={m} value={m}>{m}</option>)}</select></label>
  <label><span className="muted" style={{display:"block",fontSize:12,marginBottom:6}}>Подреди по</span><select className="field" value={sortBy} onChange={e=>setSortBy(e.target.value)}><option value="newest">Най-нови първо</option><option value="make">Марка и модел (А–Я)</option><option value="model">Модел (А–Я)</option><option value="price-asc">Цена: ниска към висока</option><option value="price-desc">Цена: висока към ниска</option></select></label>
  <div style={{alignSelf:"end",fontSize:13}} className="muted">Показани обяви: <b>{visible.length}</b> / {statusRows.length}</div>
 </div>
 {loading?<div className="panel pad">Зареждане…</div>:!visible.length?<div className="panel pad">Няма обяви в тази категория.</div>:<div className="adminListings">{visible.map(x=>{const urls=photos(x);return <article className="panel adminListing" key={x.id}><div className="adminGalleryPreview">{urls.length?<><button className="adminMainPhoto" type="button" onClick={()=>setLightbox({urls,index:0,title:x.title})}><img src={urls[0]} alt={x.title}/><span>Отвори галерията ↗</span></button><div className="adminThumbs">{urls.slice(0,5).map((url,i)=><button type="button" key={`${url}-${i}`} onClick={()=>setLightbox({urls,index:i,title:x.title})}><img src={url} alt={`Снимка ${i+1}`}/></button>)}</div></>:<div className="noPhoto">Няма снимка</div>}</div><div className="adminListingBody"><div className="eyebrow">{x.source_name||"Източник неизвестен"} · {x.status}</div><h3>{x.title}</h3><p className="muted"><b>{getMakeModel(x.title).make}{getMakeModel(x.title).model?` · ${getMakeModel(x.title).model}`:""}</b> · {x.subtitle||""} {Array.isArray(x.details)?"· "+x.details.join(" · "):""}</p><strong>{money(Number(x.price_eur))}</strong><p className={urls.length>=5?"photoStatus good":"photoStatus warning"}>Снимки: {urls.length} / минимум 5 {urls.length>=5?"✓":"— нужна е галерия"}</p><label className="galleryEditorLabel">Адреси на снимки (по един URL на ред)</label><textarea className="field galleryEditor" value={galleryDrafts[x.id]||""} onChange={e=>setGalleryDrafts(v=>({...v,[x.id]:e.target.value}))} placeholder="https://...\nhttps://...\n(поне 5 адреса)"/><button className="btn secondary" disabled={busy===x.id||((galleryDrafts[x.id]||"").split(/\r?\n/).map(v=>v.trim()).filter(Boolean).length<5)} onClick={()=>saveGallery(x.id)}>Запази галерията</button>{x.source_url&&<a className="textLink" href={x.source_url} target="_blank" rel="noreferrer">Отвори оригиналната обява ↗</a>}<div className="adminActions">{x.status!=="published"&&<button className="btn" disabled={busy===x.id||urls.length<5} onClick={()=>changeStatus(x.id,"published")}>{busy===x.id?"Запис…":"Одобри и публикувай"}</button>}{x.status!=="draft"&&<button className="btn secondary" disabled={busy===x.id} onClick={()=>changeStatus(x.id,"draft")}>Върни в чернови</button>}{x.status!=="archived"&&<button className="btn secondary" disabled={busy===x.id} onClick={()=>changeStatus(x.id,"archived")}>Архивирай</button>}</div></div></article>})}</div>}
 </>}
 <p className="muted" style={{marginTop:24,fontSize:12}}>Важно: техническото одобрение не замества разрешението за използване на обявата, текста и снимките.</p><a className="textLink" href="/">← Към играта</a>
 {lightbox&&<div className="galleryLightbox" role="dialog" aria-modal="true" aria-label="Галерия на автомобила" onClick={()=>setLightbox(null)}><button className="lightboxClose" onClick={()=>setLightbox(null)} aria-label="Затвори">×</button><button className="lightboxArrow left" onClick={e=>{e.stopPropagation();setLightbox(v=>v?({...v,index:(v.index-1+v.urls.length)%v.urls.length}):v)}}>‹</button><img src={lightbox.urls[lightbox.index]} alt={`${lightbox.title} – снимка ${lightbox.index+1}`} onClick={e=>e.stopPropagation()}/><button className="lightboxArrow right" onClick={e=>{e.stopPropagation();setLightbox(v=>v?({...v,index:(v.index+1)%v.urls.length}):v)}}>›</button><div className="lightboxCaption">{lightbox.title} · {lightbox.index+1} / {lightbox.urls.length}</div></div>}
 </main>
}
