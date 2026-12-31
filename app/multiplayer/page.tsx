 "use client";

import { useCallback, useEffect, useState } from "react";

type Player = { id: string; display_name: string };
type Saved = { player: Player; token: string };
type Room = {
  id: string; code: string; mode: "1v1" | "1v1v1"; visibility: string;
  status: string; current_round: number; host_guest_id: string;
  multiplayer_room_players: any[]; multiplayer_room_rounds: any[];
};
type Snapshot = { room: Room; currentRound: any; car: any; results: any[] };

const KEY = "poznay_guest_player_v1";

function carSpecs(car: any) {
  const raw = car?.details;
  let obj: any = {};
  if (raw && typeof raw === "object" && !Array.isArray(raw)) obj = raw;
  else if (typeof raw === "string") {
    try { obj = JSON.parse(raw); } catch { obj = {}; }
  }

  const flatten = (value: any): string[] => {
    if (value == null) return [];
    if (Array.isArray(value)) return value.flatMap(flatten);
    if (typeof value === "object") {
      return Object.entries(value).flatMap(([k, v]) => [String(v ?? ""), ...flatten(v)]);
    }
    return [String(value).trim()].filter(Boolean);
  };

  const details = [...new Set([
    ...flatten(raw),
    ...flatten(car?.specs),
    ...flatten(car?.attributes),
    ...flatten(car?.subtitle)
  ].map(x => x.replace(/[\u00a0\u202f]/g, " ").trim()).filter(Boolean))];

  const all = { ...(obj || {}), ...(car?.specs || {}), ...(car?.attributes || {}) };
  const pick = (...keys: string[]) => {
    for (const key of keys) {
      const value = all[key] ?? all[key.toLowerCase()];
      const normalized = String(value ?? "").trim();
      if (normalized && !/^(няма данни|n\/a|na|null|undefined|-)$/i.test(normalized)) return normalized;
    }
    return "";
  };

  const findDetail = (pattern: RegExp) => details.find(value => pattern.test(value)) || "";
  const year = pick("year", "година", "model_year", "година на производство")
    || findDetail(/\b(?:19|20)\d{2}\s*(?:г\.?|година)?\b/i);
  const mileage = pick("mileage", "пробег", "kilometers", "kilometer", "km", "километри")
    || findDetail(/\d[\d\s.,]*\s*(?:км|km)(?![a-z])/i)
    || findDetail(/\b(?:пробег|mileage)\s*[:=–-]?\s*([\d\s.,]+)/i);
  const fuel = pick("fuel", "гориво", "fuel_type", "тип гориво")
    || findDetail(/\b(diesel|дизел|бензин|petrol|gasoline|hybrid|хибрид|electric|електр|lpg|газ|cng)\b/i);
  const transmission = pick("transmission", "gearbox", "скоростна кутия", "трансмисия")
    || findDetail(/\b(manual|ръчн|автомат|automatic|dsg|tiptronic|cvt|multitronic)\b/i);

  return [
    ["Година", year || "Няма данни"],
    ["Пробег", mileage || "Няма данни"],
    ["Гориво", fuel || "Няма данни"],
    ["Скоростна кутия", transmission || "Няма данни"]
  ];
}

export default function MultiplayerPage() {
  const [saved, setSaved] = useState<Saved | null>(null);
  const [rooms, setRooms] = useState<any[]>([]);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [code, setCode] = useState("");
  const [mode, setMode] = useState<"1v1" | "1v1v1">("1v1");
  const [visibility, setVisibility] = useState<"private" | "public">("private");
  const [guess, setGuess] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now());

  const api = useCallback(async (method: "GET" | "POST", payload: any) => {
    const response = await fetch(
      method === "GET"
        ? `/api/multiplayer?${new URLSearchParams(payload)}`
        : "/api/multiplayer",
      {
        method,
        headers: method === "POST" ? { "Content-Type": "application/json" } : undefined,
        body: method === "POST" ? JSON.stringify(payload) : undefined,
        cache: "no-store"
      }
    );
    const data = await response.json().catch(() => ({ error: "Сървърът върна невалиден отговор." }));
    if (!response.ok) throw new Error(data.error || "Възникна грешка.");
    return data;
  }, []);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed?.player?.id && parsed?.token) setSaved(parsed);
      }
    } catch {}
  }, []);

  const loadRooms = useCallback(async () => {
    try {
      const data = await api("GET", { action: "list" });
      setRooms(Array.isArray(data.rooms) ? data.rooms : []);
    } catch {}
  }, [api]);

  const loadRoom = useCallback(async (roomId: string) => {
    if (!saved) return;
    try {
      const data = await api("GET", {
        action: "room", roomId, guestId: saved.player.id, token: saved.token
      });
      if (!data?.room?.id) {
        setSnapshot(null);
        setMessage("Сървърът не върна валидна стая. Обнови списъка и опитай отново.");
        return;
      }
      setSnapshot(data);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Грешка при зареждане.");
    }
  }, [api, saved]);

  useEffect(() => {
    void loadRooms();
    const timer = setInterval(() => {
      void loadRooms();
      setNow(Date.now());
    }, 3000);
    return () => clearInterval(timer);
  }, [loadRooms]);

  useEffect(() => {
    if (!snapshot?.room?.id || !saved?.player?.id || !saved?.token) return;
    const timer = setInterval(() => {
      void loadRoom(snapshot.room.id);
      setNow(Date.now());
    }, 1000);
    return () => clearInterval(timer);
  }, [snapshot?.room?.id, saved, loadRoom]);

  async function act(payload: any) {
    if (!saved) return;
    setBusy(true);
    setMessage("");
    try {
      const data = await api("POST", { ...payload, guestId: saved.player.id, token: saved.token });
      if (data?.room?.id) await loadRoom(data.room.id);
      else if (payload.roomId) await loadRoom(payload.roomId);
      else if (payload.action === "create" || payload.action === "join") {
        throw new Error("Стаята беше обработена, но сървърът не върна идентификатор. Обнови страницата.");
      }
      await loadRooms();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Възникна грешка.");
    } finally {
      setBusy(false);
    }
  }

  const members = Array.isArray(snapshot?.room?.multiplayer_room_players)
    ? snapshot.room.multiplayer_room_players : [];
  const myMember = members.find((x: any) => x.guest_id === saved?.player.id);
  const round = snapshot?.currentRound;
  const myGuess = round?.multiplayer_room_guesses?.find((x: any) => x.guest_id === saved?.player.id);
  const deadline = round?.deadline_at ? new Date(round.deadline_at).getTime() : 0;
  const seconds = Math.max(0, Math.ceil((deadline - now) / 1000));
  const revealed = round?.revealed_at;

  if (!saved) {
    return (
      <main className="wrap" style={{ padding: "70px 16px", maxWidth: 760 }}>
        <a href="/">← Към играта</a>
        <section className="panel" style={{ padding: 28, marginTop: 20 }}>
          <h1>Мултиплейър</h1>
          <p>За да играеш с други хора, първо влез в профила си от началната страница.</p>
          <a className="btn" href="/#game">Вход / Създай профил →</a>
        </section>
      </main>
    );
  }

  return (
    <main className="wrap" style={{ padding: "42px 16px", maxWidth: 1000 }}>
      <div className="sectionHead">
        <div>
          <div className="eyebrow">ПОЗНАЙ ЦЕНАТА</div>
          <h1>Мултиплейър</h1>
          <p className="muted">Играй с приятели или се присъедини към публична стая.</p>
        </div>
        <a className="pill" href="/">Към началната страница</a>
      </div>

      {message && <div className="notice" role="alert">{message}</div>}

      {!snapshot?.room?.id ? (
        <div className="gameLayout" style={{ gridTemplateColumns: "minmax(0,1fr) minmax(0,1fr)" }}>
          <section className="panel" style={{ padding: 24 }}>
            <h2>Създай стая</h2>
            <label>Режим</label>
            <select className="field" value={mode} onChange={e => setMode(e.target.value as "1v1" | "1v1v1")}>
              <option value="1v1">1 срещу 1</option>
              <option value="1v1v1">1 срещу 1 срещу 1</option>
            </select>
            <label style={{ display: "block", marginTop: 14 }}>Видимост</label>
            <select className="field" value={visibility} onChange={e => setVisibility(e.target.value as "private" | "public")}>
              <option value="private">Частна — с код</option>
              <option value="public">Публична</option>
            </select>
            <button className="btn" style={{ marginTop: 18 }} disabled={busy}
              onClick={() => void act({ action: "create", mode, visibility })}>Създай стая</button>
            <hr style={{ margin: "28px 0", opacity: .2 }} />
            <h2>Влез с код</h2>
            <input className="field" placeholder="Код на стаята" value={code}
              onChange={e => setCode(e.target.value.toUpperCase())} />
            <button className="btn" style={{ marginTop: 12 }} disabled={busy || code.trim().length !== 6}
              onClick={() => void act({ action: "join", code: code.trim() })}>Присъедини се</button>
          </section>

          <section className="panel" style={{ padding: 24 }}>
            <h2>Публични стаи</h2>
            {rooms.length === 0 ? <p className="muted">В момента няма отворени публични стаи.</p> :
              rooms.filter((r: any) => r?.id).map((r: any) => (
                <div key={r.id} style={{ padding: "14px 0", borderBottom: "1px solid #ffffff18" }}>
                  <b>{r.mode === "1v1" ? "1 срещу 1" : "1 срещу 1 срещу 1"}</b>
                  <p className="muted">Код: {r.code} · Играчите: {r.multiplayer_room_players?.length || 0}/{r.mode === "1v1" ? 2 : 3}</p>
                  <button className="btn" disabled={busy} onClick={() => void act({ action: "join", code: r.code })}>Влез в стаята</button>
                </div>
              ))}
          </section>
        </div>
      ) : (
        <section className="panel" style={{ padding: 24, marginTop: 20 }}>
          <div className="sectionHead">
            <div>
              <div className="eyebrow">СТАЯ {snapshot.room.code}</div>
              <h2>{snapshot.room.status === "waiting" ? "Чака играчи" :
                snapshot.room.status === "finished" ? "Играта приключи" :
                `Рунд ${Math.min(snapshot.room.current_round + 1, 10)} от 10`}</h2>
            </div>
            <button className="pill" disabled={busy}
              onClick={() => void act({ action: "leave", roomId: snapshot.room.id })}>Напусни</button>
          </div>

          <div style={{ display: "flex", gap: 12, flexWrap: "wrap", margin: "18px 0" }}>
            {members.map((m: any) => (
              <div className="chip" key={m?.guest_id || "unknown"}>
                {m.guest_players?.display_name || "Играч"} · {m.is_ready ? "Готов" : "Не е готов"}
                {m.is_disqualified ? " · Напуснал" : ""}
              </div>
            ))}
          </div>

          {snapshot.room.status === "waiting" && (
            <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
              <button className="btn" disabled={busy}
                onClick={() => void act({ action: "ready", roomId: snapshot.room.id, ready: !myMember?.is_ready })}>
                {myMember?.is_ready ? "Отмени готовността" : "Готов съм"}
              </button>
              {snapshot.room.host_guest_id === saved.player.id && (
                <button className="btn"
                  disabled={busy || members.length !== (snapshot.room.mode === "1v1" ? 2 : 3) || members.some((m: any) => !m.is_ready)}
                  onClick={() => void act({ action: "start", roomId: snapshot.room.id })}>Започни играта</button>
              )}
            </div>
          )}

          {snapshot.room.status === "playing" && round && snapshot.car && (
            <>
              <div className="sectionHead" style={{ marginTop: 24 }}>
                <h2>{snapshot.car.title}</h2>
                <strong style={{ fontSize: 28 }}>{seconds}s</strong>
              </div>
              <div className="carPhoto" style={{ maxHeight: 420, overflow: "hidden", borderRadius: 16 }}>
                <img src={snapshot.car.image_urls?.[0] || snapshot.car.image_url || ""}
                  alt={snapshot.car.title} style={{ width: "100%", maxHeight: 420, objectFit: "contain" }} />
              </div>
              <div className="gameLayout" style={{ gridTemplateColumns: "repeat(2,minmax(0,1fr))", gap: 10, marginTop: 14 }}>
                {carSpecs(snapshot.car).map(([label, value]) => (
                  <div className="chip" key={label} style={{ display: "block", padding: 12 }}>
                    <small className="muted">{label}</small>
                    <div style={{ fontWeight: 700 }}>{value}</div>
                  </div>
                ))}
              </div>
              {Array.isArray(snapshot.car.details) && snapshot.car.details.length > 0 && (
                <div className="chips" style={{ marginTop: 12 }}>
                  {snapshot.car.details.map((detail: any, index: number) => (
                    <span className="chip" key={`${String(detail)}-${index}`}>{String(detail)}</span>
                  ))}
                </div>
              )}

              {!revealed && !myGuess ? (
                <>
                  <div style={{ display: "flex", gap: 12, marginTop: 18, flexWrap: "wrap" }}>
                    <input className="field" type="number" min="1" placeholder="Твоята прогноза в EUR"
                      value={guess} onChange={e => setGuess(e.target.value)} />
                    <button className="btn" disabled={busy || !guess || Number(guess) <= 0 || seconds === 0}
                      onClick={() => { void act({ action: "guess", roomId: snapshot.room.id, guess: Number(guess) }); setGuess(""); }}>
                      Изпрати прогноза
                    </button>
                  </div>
                  <div style={{ marginTop: 16 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 12, marginBottom: 6 }}>
                      <small>Настрой цената с плъзгача</small>
                      <small style={{ fontWeight: 700 }}>{guess ? Number(guess).toLocaleString("bg-BG") : "1 000"} €</small>
                    </div>
                    <input aria-label="Плъзгач за цена" type="range" min="1000" max="300000" step="500"
                      value={Math.min(300000, Math.max(1000, Number(guess) || 1000))}
                      onChange={e => setGuess(e.target.value)} disabled={busy || seconds === 0}
                      style={{ width: "100%", accentColor: "#c9f36a", cursor: busy || seconds === 0 ? "not-allowed" : "pointer" }} />
                    <div style={{ display: "flex", justifyContent: "space-between" }}>
                      <small>1 000 €</small><small>300 000 €</small>
                    </div>
                  </div>
                </>
              ) : (
                <p className="muted" style={{ marginTop: 18 }}>
                  {revealed ? `Реална цена: ${Number(round.actual_price_eur).toLocaleString("bg-BG")} €` :
                    myGuess ? "Прогнозата е изпратена. Изчакваме другите играчи…" : "Времето изтече."}
                </p>
              )}

              {revealed && (
                <div style={{ marginTop: 12 }}>
                  {(round.multiplayer_room_guesses || []).map((g: any) => (
                    <div className="chip" key={g?.guest_id || "unknown"}>
                      {members.find((m: any) => m.guest_id === g.guest_id)?.guest_players?.display_name || "Играч"}:
                      {" "}{g.timed_out ? "0 точки" : `${g.points} точки`}
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {snapshot.room.status === "finished" && (
            <>
              <h2 style={{ marginTop: 24 }}>Крайно класиране</h2>
              {snapshot.results?.length > 0 && (
                <div style={{ marginTop: 20 }}>
                  {snapshot.results.map((r: any, i: number) => (
                    <div key={r.guest_id} style={{ display: "flex", justifyContent: "space-between", padding: 12, borderBottom: "1px solid #ffffff18" }}>
                      <span>{i + 1}. {r.guest_players?.display_name || "Играч"}{r.is_disqualified ? " (дисквалифициран)" : ""}</span>
                      <b>{r.total_points} т.</b>
                    </div>
                  ))}
                </div>
              )}
              <div style={{ marginTop: 24 }}>
                <h2>Резултати по рундове</h2>
                {(snapshot.room.multiplayer_room_rounds || []).slice()
                  .sort((a: any, b: any) => a.round_number - b.round_number)
                  .map((rr: any) => (
                    <div key={rr.id} style={{ padding: "14px 0", borderBottom: "1px solid #ffffff18" }}>
                      <b>Рунд {rr.round_number}: {rr.car?.title || "Автомобил"}</b>
                      {(rr.car?.image_urls?.[0] || rr.car?.image_url) && (
                        <div className="carPhoto" style={{ marginTop: 10, maxHeight: 220, overflow: "hidden", borderRadius: 12 }}>
                          <img
                            src={rr.car.image_urls?.[0] || rr.car.image_url}
                            alt={rr.car?.title || `Автомобил – рунд ${rr.round_number}`}
                            style={{ width: "100%", maxHeight: 220, objectFit: "contain" }}
                          />
                        </div>
                      )}
                      {rr.car && (
                        <>
                          <div className="gameLayout" style={{ gridTemplateColumns: "repeat(2,minmax(0,1fr))", gap: 8, marginTop: 10 }}>
                            {carSpecs(rr.car).map(([label, value]) => (
                              <div className="chip" key={label} style={{ display: "block", padding: 10 }}>
                                <small className="muted">{label}</small>
                                <div style={{ fontWeight: 700 }}>{value}</div>
                              </div>
                            ))}
                          </div>
                          {Array.isArray(rr.car.details) && rr.car.details.length > 0 && (
                            <div className="chips" style={{ marginTop: 10 }}>
                              {rr.car.details.map((detail: any, index: number) => (
                                <span className="chip" key={`${String(detail)}-${index}`}>{String(detail)}</span>
                              ))}
                            </div>
                          )}
                        </>
                      )}
                      <div className="muted">Реална цена: {Number(rr.actual_price_eur ?? rr.car?.price_eur ?? 0).toLocaleString("bg-BG")} €</div>
                      {(rr.multiplayer_room_guesses || []).map((g: any) => (
                        <div key={g.guest_id} style={{ display: "flex", justifyContent: "space-between", gap: 12, paddingTop: 6 }}>
                          <span>{members.find((m: any) => m.guest_id === g.guest_id)?.guest_players?.display_name || "Играч"} ·
                            {" "}{g.timed_out ? "Без прогноза" : `${Number(g.guess_eur).toLocaleString("bg-BG")} €`}</span>
                          <b>{g.timed_out ? 0 : g.points} т.</b>
                        </div>
                      ))}
                    </div>
                  ))}
              </div>
            </>
          )}
        </section>
      )}
    </main>
  );
}
