'use client';
import { useState } from "react";
export default function LoginPage() {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function login(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError("");
    try {
      const response = await fetch("/api/admin/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Неуспешен вход.");
      location.href = "/admin";
    } catch (err) { setError(err instanceof Error ? err.message : "Възникна грешка."); setBusy(false); }
  }
  return <main className="wrap auth"><div className="panel"><div className="pad"><div className="eyebrow">АДМИНИСТРАТОРСКИ ДОСТЪП</div><h1>Вход за администратора</h1><p className="muted">Играчите не се нуждаят от профил. Тази парола е само за управление и одобряване на обявите.</p><form onSubmit={login}><input className="field" type="password" autoComplete="current-password" placeholder="Администраторска парола" value={password} onChange={e=>setPassword(e.target.value)} required/><button className="btn" type="submit" disabled={busy || !password}>{busy ? "Проверка…" : "Влез в админ панела →"}</button></form>{error&&<p role="alert" style={{color:"#ff8b8b"}}>{error}</p>}<a className="muted" href="/">← Към играта</a></div></div></main>;
}
