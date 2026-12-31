'use client';
import { useState } from 'react';

export default function PropertyImportPage() {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<any>(null);
  const [error, setError] = useState('');
  async function run() {
    if (!window.confirm('Ще бъдат направени до 10 заявки към Scrappa (по една за всяко населено място). Ще се запазят само обяви с поне 5 снимки и всички ще останат чернови. Продължаваме ли?')) return;
    setBusy(true); setError(''); setResult(null);
    try {
      const response = await fetch('/api/admin/import-properties', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
      setResult(data);
    } catch (e) { setError(e instanceof Error ? e.message : 'Грешка при импорта.'); }
    finally { setBusy(false); }
  }
  return <main style={{maxWidth:760,margin:'40px auto',padding:24,fontFamily:'Arial,sans-serif',color:'var(--foreground,#eee)'}}>
    <a href="/admin" style={{color:'inherit'}}>← Назад към администрацията</a>
    <h1 style={{fontSize:28,marginTop:24}}>Импорт на имоти от Imoti.bg</h1>
    <p>България · Продажби · Минимум 5 снимки · Всички нови обяви се записват като чернови.</p>
    <p>Едно стартиране прави до 10 Search API заявки — по една за София, Пловдив, Варна, Бургас, Русе, Стара Загора, Плевен, Сливен, Добрич и Шумен. Не се извиква детайлният API за всяка обява.</p>
    <button onClick={run} disabled={busy} style={{padding:'12px 20px',borderRadius:8,border:0,cursor:busy?'wait':'pointer',fontWeight:700}}>{busy?'Импортиране…':'Стартирай импорт (до 10 кредита)'}</button>
    {error && <p style={{color:'#ef7777',marginTop:18}}>{error}</p>}
    {result && <section style={{marginTop:22,padding:16,border:'1px solid #888',borderRadius:10}}>
      <h2>Резултат</h2>
      <p>Записани/обновени чернови: <b>{result.imported}</b></p>
      <p>Пропуснати (без 5 снимки или валидна цена): <b>{result.skipped}</b></p>
      <p>Използвани заявки в този импорт: <b>{result.requestsUsed}</b></p>
      <p>Използвани заявки за месеца: <b>{result.requestsUsedThisMonth ?? 'неизвестно'} / 500</b></p>
      {result.errors?.length > 0 && <><h3>Съобщения</h3><ul>{result.errors.map((x:string,i:number)=><li key={i}>{x}</li>)}</ul></>}
      <p>Статус на всички внесени обяви: <b>Чернова — не са публикувани.</b></p>
    </section>}
  </main>;
}
