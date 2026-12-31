"use client";
import { useEffect, useMemo, useState } from "react";
type Player = { id: string; display_name: string; total_points: number; rounds_played: number; streak: number; best_streak: number };
type Person = { uri: string; name: string; rank: number | null; country: string; industry: string; age: number | null; bio: string; imageUrl: string | null; residence: string | null };
type Question = { person: Person; date: string; total: number; maxBillions: number };
type Result = { points: number; diff: number; actualNetworth: number; streak: number };
const PLAYER_KEY = "poznay_guest_player_v1";
const money = (n: number) => "$" + new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 }).format(n) + "B";
function formatWealth(usd: number) {
  const b = usd / 1_000_000_000;
  return b >= 1000 ? `$${(b / 1000).toFixed(2)} trillion` : `$${b.toFixed(1)} billion`;
}
export default function WorldBillionairesPage() {
  const [player, setPlayer] = useState<Player | null>(null);
  const [token, setToken] = useState("");
  const [question, setQuestion] = useState<Question | null>(null);
  const [guess, setGuess] = useState("100");
  const [result, setResult] = useState<Result | null>(null);
  const [round, setRound] = useState(1);
  const [totalPoints, setTotalPoints] = useState(0);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [seen, setSeen] = useState<string[]>([]);
  const [finished, setFinished] = useState(false);
  const max = question?.maxBillions || 1000;
  const sliderValue = Math.min(max, Math.max(1, Number(guess) || 1));
  const diffPercent = result ? result.diff * 100 : 0;

  useEffect(() => {
    let cancelled = false;
    async function initializePlayer() {
      try {
        const saved = localStorage.getItem(PLAYER_KEY);
        if (saved) {
          const parsed = JSON.parse(saved);
          if (parsed?.player?.id && parsed?.token) {
            if (!cancelled) { setPlayer(parsed.player); setToken(parsed.token); }
            return;
          }
        }
        const response = await fetch("/api/game/auth", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "anonymous" })
        });
        const data = await response.json();
        if (!response.ok || !data?.player?.id || !data?.token) throw new Error(data.error || "Не успяхме да създадем гост профил.");
        if (!cancelled) {
          setPlayer(data.player);
          setToken(data.token);
          localStorage.setItem(PLAYER_KEY, JSON.stringify({ player: data.player, token: data.token, anonymous: true }));
        }
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "Не успяхме да създадем гост профил.");
      }
    }
    void initializePlayer();
    return () => { cancelled = true; };
  }, []);

  async function loadQuestion(excluded: string[] = []) {
    setLoading(true); setError(""); setResult(null); setGuess("100");
    try {
      const response = await fetch(`/api/world-billionaires?exclude=${encodeURIComponent(excluded.join(","))}`, { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Не успяхме да заредим милиардера.");
      setQuestion(data); setSeen(excluded);
      setGuess(String(Math.min(data.maxBillions, 100)));
    } catch (e) { setError(e instanceof Error ? e.message : "Грешка при зареждане."); }
    finally { setLoading(false); }
  }
  useEffect(() => { void loadQuestion(); }, []);

  async function submit() {
    if (!question || !player || !token || !Number.isFinite(Number(guess)) || Number(guess) <= 0 || result || submitting) return;
    setSubmitting(true); setError("");
    try {
      const response = await fetch("/api/world-billionaires", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ uri: question.person.uri, guestId: player.id, token, guess: Number(guess), requestId: crypto.randomUUID() })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Неуспешно записване на прогнозата.");
      const nextResult = { points: Number(data.points), diff: Number(data.diff), actualNetworth: Number(data.actualNetworth), streak: Number(data.streak) };
      setResult(nextResult); setTotalPoints(v => v + nextResult.points);
      const updated = { ...player, total_points: player.total_points + nextResult.points, rounds_played: player.rounds_played + 1, streak: nextResult.streak };
      setPlayer(updated); localStorage.setItem(PLAYER_KEY, JSON.stringify({ player: updated, token }));
    } catch (e) { setError(e instanceof Error ? e.message : "Неуспешна прогноза."); }
    finally { setSubmitting(false); }
  }
  function next() {
    if (round >= 10) { setFinished(true); return; }
    const nextSeen = question ? [...seen, question.person.uri] : seen;
    setRound(v => v + 1); void loadQuestion(nextSeen);
  }
  const initials = useMemo(() => question?.person.name.split(/\s+/).slice(0, 2).map(x => x[0]).join("").toUpperCase() || "WB", [question]);
  return <>
    <header className="header"><div className="wrap nav"><a className="brand" href="/">◈ ПОЗНАЙ <b>ЦЕНАТА</b></a><nav className="navlinks"><a href="/">Категории</a><a href="/multiplayer">Мултиплейър</a></nav><a className="pill" href="/account">Профил</a></div></header>
    <main className="wrap">
      <section className="hero" style={{ gridTemplateColumns: "1fr", paddingBottom: 10 }}>
        <div><div className="eyebrow">НОВ РЕЖИМ · FORBES REAL-TIME BILLIONAIRES</div><h1>🌍 World <span>Billionaires</span></h1><p>Познай колко е състоянието на най-богатите хора в света. 10 въпроса, истински оценки и кратки биографии.</p></div>
      </section>
      {player && <div className="muted" style={{ marginBottom: 12, fontSize: 13 }}>Играеш като {player.display_name}. Можеш да започнеш без регистрация.</div>}
      {error && <div className="notice" role="alert" style={{ marginBottom: 18 }}>{error}</div>}
      {finished ? <section className="panel pad" style={{ maxWidth: 760, margin: "24px auto" }}>
        <div className="eyebrow">КРАЙ НА ИГРАТА</div><h2>Браво, {player?.display_name || "играч"}!</h2>
        <div style={{ fontSize: 42, fontWeight: 900, color: "var(--lime)", margin: "14px 0" }}>{totalPoints.toLocaleString("bg-BG")} точки</div>
        <p className="muted">Завърши 10 въпроса в World Billionaires. Точките са добавени към общия ти профил.</p>
        <button className="btn" onClick={() => { setRound(1); setTotalPoints(0); setSeen([]); setFinished(false); void loadQuestion([]); }}>Играй отново</button>
      </section> : <section className="panel pad" style={{ maxWidth: 760, margin: "20px auto 50px" }}>
        <div className="sectionHead"><div><div className="eyebrow">ВЪПРОС {round} / 10</div><h2>Колко е богатството му?</h2></div><span className="pill">{question?.date || "Зареждане..."}</span></div>
        {loading ? <p className="muted">Зареждаме милиардер...</p> : question && <>
          <div style={{ display: "grid", gridTemplateColumns: "minmax(120px,190px) 1fr", gap: 20, alignItems: "center" }}>
            <div style={{ width: "100%", aspectRatio: "1", borderRadius: 18, overflow: "hidden", background: "#24354c", display: "grid", placeItems: "center", fontSize: 42, fontWeight: 900, color: "var(--lime)" }}>
              {question.person.imageUrl ? <img src={question.person.imageUrl} alt={question.person.name} style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : initials}
            </div>
            <div>
              <div className="eyebrow">{question.person.rank ? `СВЕТОВЕН РАНГ #${question.person.rank}` : "МИЛИАРДЕР"}</div>
              <h2 style={{ fontSize: 30, margin: "8px 0" }}>{question.person.name}</h2>
              <div className="muted">{question.person.country}{question.person.age ? ` · ${question.person.age} г.` : ""}</div>
              <div className="chips"><span className="chip">{question.person.industry}</span>{question.person.residence && <span className="chip">{question.person.residence}</span>}</div>
              <p style={{ lineHeight: 1.65, margin: "10px 0 0" }}>{question.person.bio}</p>
            </div>
          </div>
          <div style={{ marginTop: 26, borderTop: "1px solid var(--line)", paddingTop: 20 }}>
            <label htmlFor="wealth-guess" style={{ display: "block", fontWeight: 800, marginBottom: 8 }}>Твоята прогноза (милиарда USD)</label>
            <input id="wealth-guess" className="field" type="number" min="1" max={max} step="1" value={guess} onChange={e => setGuess(e.target.value)} disabled={!!result} />
            <input aria-label="Плъзгач за богатство" type="range" min="1" max={max} step={Math.max(1, Math.round(max / 1000))} value={sliderValue} onChange={e => setGuess(e.target.value)} disabled={!!result} style={{ width: "100%", margin: "16px 0", accentColor: "#c9f36a" }} />
            <div style={{ display: "flex", justifyContent: "space-between" }}><small className="muted">$1B</small><small className="muted">{money(max)}</small></div>
            {!result ? <button className="btn" style={{ marginTop: 18, width: "100%" }} onClick={submit} disabled={submitting || !player || !token || !guess || Number(guess) <= 0}>{submitting ? "Проверка..." : "Потвърди прогнозата"}</button> :
              <div className="result" style={{ marginTop: 18 }}>
                <div className="eyebrow">РЕЗУЛТАТ</div><div style={{ fontSize: 25, fontWeight: 900, color: "var(--lime)", margin: "8px 0" }}>{formatWealth(result.actualNetworth)}</div>
                <p>Твоята разлика: <b>{diffPercent.toFixed(1)}%</b></p><p>Спечелени точки: <b>{result.points}</b></p>
                <button className="btn" style={{ marginTop: 10 }} onClick={next}>{round === 10 ? "Виж финала" : "Следващ милиардер →"}</button>
              </div>}
          </div>
        </>}
        <div className="muted" style={{ marginTop: 18, fontSize: 12 }}>Източник: <a href="https://github.com/komed3/rtb-api" target="_blank" rel="noreferrer">RTB API</a> · Данните са приблизителни оценки, не одитирани стойности.</div>
      </section>}
    </main>
  </>;
}
