"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import { ScanLine, LogIn, LogOut, X, AlertTriangle, CheckCircle2, Search as SearchIcon, PlusCircle } from "lucide-react";
import { C, Card, Button, Spinner } from "@/app/admin/dashboard/ui";
import { useToast } from "@/app/admin/dashboard/toast";
import { VTYPES, CATEGORIES, CATEGORY_LABEL, type VType, type Category, type PStatus } from "@/lib/parking";
import { api, capOf, typeLabel, StatusBadge, type LotsData, type Lot } from "../shared";

type GateVehicle = { id: number; number: string | null; type: VType; ownerName: string; mobile: string | null; category: Category; status: PStatus; lotId: number | null; passCode: string; lot: { id: number; name: string } | null };
type Problem = { error: string; code?: string; passLot?: { id: number; name: string }; alternatives?: Array<{ id: number; name: string; free: number }>; vehicle?: GateVehicle };
const LS_LOT = "park_gate_lot";
const SHEET_CSS = `
.gate-sheet-bg { position: fixed; inset: 0; z-index: 55; background: rgba(15,23,42,0.5); display: flex; align-items: flex-end; justify-content: center; }
.gate-sheet { width: 100%; max-width: 520px; max-height: 92dvh; overflow-y: auto; box-sizing: border-box; background: #fff;
  display: flex; flex-direction: column; gap: 12px; padding: 18px 16px calc(18px + env(safe-area-inset-bottom));
  border-radius: 18px 18px 0 0; box-shadow: 0 -12px 40px -12px rgba(15,23,42,0.3); animation: gate-up .28s cubic-bezier(.16,1,.3,1); }
@media (min-width: 640px) {
  .gate-sheet-bg { align-items: center; padding: 16px; }
  .gate-sheet { border-radius: 16px; padding: 20px; box-shadow: 0 24px 64px -12px rgba(15,23,42,0.3); }
}
@keyframes gate-up { from { transform: translateY(24px); opacity: 0; } }
@media (prefers-reduced-motion: reduce) { .gate-sheet { animation: none; } }
`;

// Native QR reader where the browser has one (Chrome Android / macOS); elsewhere jsQR on canvas frames.
type Detector = { detect: (src: HTMLVideoElement) => Promise<Array<{ rawValue: string }>> };
async function getDetector(): Promise<Detector> {
  const BD = (globalThis as { BarcodeDetector?: (new (o: { formats: string[] }) => Detector) & { getSupportedFormats?: () => Promise<string[]> } }).BarcodeDetector;
  if (BD && (await BD.getSupportedFormats?.().catch((): string[] => []))?.includes("qr_code")) return new BD({ formats: ["qr_code"] });
  const jsQR = (await import("jsqr")).default; // loaded only when scanning without a native reader
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  return {
    async detect(v) {
      if (!v.videoWidth) return [];
      const scale = Math.min(1, 640 / v.videoWidth); // smaller frame = faster decode, still plenty for a pass QR
      canvas.width = v.videoWidth * scale; canvas.height = v.videoHeight * scale;
      ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
      const code = jsQR(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height, { inversionAttempts: "dontInvert" });
      return code?.data ? [{ rawValue: code.data }] : [];
    },
  };
}

function Scanner({ onCode, onClose }: { onCode: (c: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    let stream: MediaStream | null = null, stop = false;
    (async () => {
      try {
        const det = await getDetector();
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
        if (stop || !video.current) { stream.getTracks().forEach(t => t.stop()); return; } // closed while the camera was starting
        video.current.srcObject = stream;
        await video.current.play();
        while (!stop) {
          const found = await det.detect(video.current).catch(() => []);
          if (found[0]?.rawValue) { onCode(found[0].rawValue); return; }
          await new Promise(r => setTimeout(r, 250));
        }
      } catch {
        setErr("Camera not available — allow camera access (needs https), or type the number.");
      }
    })();
    return () => { stop = true; stream?.getTracks().forEach(t => t.stop()); };
  }, [onCode]);

  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 60, background: "#000", display: "flex", flexDirection: "column" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: 14, color: "#fff" }}>
        <span style={{ fontSize: 15, fontWeight: 700 }}>Scan parking pass</span>
        <button onClick={onClose} aria-label="Close scanner" style={{ border: "none", background: "rgba(255,255,255,0.15)", color: "#fff", borderRadius: 8, padding: 8, display: "flex", cursor: "pointer" }}><X size={18} /></button>
      </div>
      {err ? <p style={{ color: "#fff", padding: 20, fontSize: 15 }}>{err}</p> : (
        <div style={{ flex: 1, position: "relative", display: "flex", alignItems: "center", justifyContent: "center" }}>
          <video ref={video} playsInline muted style={{ width: "100%", height: "100%", objectFit: "cover" }} />
          <div aria-hidden style={{ position: "absolute", width: "64vw", maxWidth: 300, aspectRatio: "1", border: "3px solid #C9A96E", borderRadius: 16, boxShadow: "0 0 0 100vmax rgba(0,0,0,0.45)" }} />
        </div>
      )}
    </div>
  );
}

// Gate desk: scan / search a pass, mark vehicles in / out, walk-ins. Used by /parking/gate and the volunteer app's Gate tab.
/** fixedLotId: lot this person is posted at by their team leader — "I am at" is locked to it.
 *  start: open straight into scan / search / manual add (the app's Home shortcuts).
 *  canRegister: role has parking:allocate → can register a vehicle (with a pass) without checking it in. */
export type GateStart = "scan" | "search" | "add";
type Walk = { mode: "walkin" | "register"; type: VType; number: string; ownerName: string; mobile: string; people: string; category: Category };
const newWalk = (mode: Walk["mode"], number = ""): Walk => ({ mode, type: "car", number, ownerName: "", mobile: "", people: "", category: "visitor" });
export default function GatePanel({ fixedLotId = null, start, canRegister = false }: { fixedLotId?: number | null; start?: GateStart; canRegister?: boolean } = {}) {
  const { toast } = useToast();
  const [lots,    setLots]    = useState<Lot[]>([]);
  const [lotId,   setLotId]   = useState<number | null>(null);
  const [q,       setQ]       = useState("");
  const [results, setResults] = useState<GateVehicle[] | null>(null);
  const [problem, setProblem] = useState<(Problem & { forId?: number }) | null>(null);
  const [busy,    setBusy]    = useState(false);
  const [scan,    setScan]    = useState(start === "scan");
  const [walk,    setWalk]    = useState<Walk | null>(() => start === "add" ? newWalk("walkin") : null);
  /** Mark-in form open on one vehicle: plate (editable) + how many people came. */
  const [entry,   setEntry]   = useState<{ id: number; number: string; people: string; force: boolean } | null>(null);

  const loadLots = useCallback(async () => {
    const r = await api<LotsData>("/api/parking/lots");
    if (r.ok) setLots(r.data.lots.filter(l => l.isActive && l.tracking));
  }, []);
  useEffect(() => { loadLots(); const t = setInterval(loadLots, 15000); return () => clearInterval(t); }, [loadLots]);
  useEffect(() => {
    if (fixedLotId) { setLotId(fixedLotId); return; }
    try { const v = Number(localStorage.getItem(LS_LOT)); if (v) setLotId(v); } catch {}
  }, [fixedLotId]);
  const chooseLot = (id: number) => { setLotId(id); try { localStorage.setItem(LS_LOT, String(id)); } catch {} };
  const lot = lots.find(l => l.id === lotId) ?? null;

  async function lookup(term: string) {
    const t = term.trim();
    if (!t) return;
    setProblem(null); setWalk(null); setEntry(null); setBusy(true);
    const r = await api<GateVehicle[]>(`/api/parking/gate?q=${encodeURIComponent(t)}`);
    setBusy(false);
    setResults(r.ok ? r.data : []);
  }
  const onScanned = useCallback((code: string) => { setScan(false); setQ(code.replace(/^.*\/p\//, "")); lookup(code); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function post(body: object, forId?: number) {
    if (!lot) { toast("Pick the lot you are standing at", "error"); return null; }
    setBusy(true); setProblem(null);
    const r = await api<GateVehicle & Problem>("/api/parking/gate", "POST", { lotId: lot.id, ...body });
    setBusy(false);
    if (!r.ok) { setProblem({ ...r.data, forId }); return null; }
    loadLots();
    return r.data;
  }
  function markIn(v: GateVehicle, force = false) {
    setProblem(null);
    setEntry({ id: v.id, number: v.number ?? "", people: "", force });
  }
  async function confirmIn(v: GateVehicle) {
    if (!entry) return;
    if (await post({ action: "in", id: v.id, force: entry.force, number: entry.number, people: entry.people }, v.id)) {
      toast(`${entry.number.toUpperCase() || v.ownerName} parked in ${lot!.name}`, "success"); reset();
    }
  }
  async function markOut(v: GateVehicle) {
    if (await post({ action: "out", id: v.id }, v.id)) { toast(`${v.number ?? v.ownerName} marked out`, "success"); reset(); }
  }
  async function walkIn() {
    if (!walk) return;
    if (walk.mode === "register") {
      setBusy(true); setProblem(null);
      const { mode: _m, people: _p, ...body } = walk; // eslint-disable-line @typescript-eslint/no-unused-vars
      const r = await api<GateVehicle & Problem>("/api/parking/vehicles", "POST", body);
      setBusy(false);
      if (!r.ok) { setProblem(r.data); return; }
      toast(`${r.data.number ?? r.data.ownerName} registered — pass ${r.data.passCode}`, "success");
      setWalk(null); setQ(r.data.number ?? ""); setResults([r.data]); // show it so they can mark it in now if it's here
      return;
    }
    const res = await post({ action: "walkin", ...walk });
    if (res) { toast(`${res.number} added and checked in to ${lot!.name}`, "success"); reset(); }
  }
  const closeWalk = () => { setWalk(null); setProblem(null); };
  function reset() { setQ(""); setResults(null); setWalk(null); setProblem(null); setEntry(null); }

  const big: React.CSSProperties = { padding: "14px 16px", fontSize: 16, borderRadius: 12, border: `1px solid ${C.border}`, width: "100%", boxSizing: "border-box", fontFamily: "inherit", color: C.text, background: C.surface, outline: "none" };

  const ProblemBox = ({ p }: { p: Problem & { forId?: number } }) => (
    <div role="alert" style={{ background: p.code === "inside" ? C.blueBg : C.redBg, border: `1px solid ${p.code === "inside" ? "#C7D2FE" : "#FECACA"}`, borderRadius: 10, padding: "12px 14px", display: "flex", flexDirection: "column", gap: 8 }}>
      <p style={{ fontSize: 14, fontWeight: 700, color: p.code === "inside" ? C.blue : C.red, margin: 0, display: "flex", alignItems: "center", gap: 6 }}><AlertTriangle size={15} /> {p.error}</p>
      {p.code === "wrong_lot" && (
        <p style={{ fontSize: 13, color: C.text, margin: 0 }}>Send them to <strong>{p.passLot?.name}</strong>, or park here if there is space.</p>
      )}
      {p.code === "full" && (p.alternatives?.length
        ? <p style={{ fontSize: 13, color: C.text, margin: 0 }}>Send to: {p.alternatives.map(a => <strong key={a.id}>{a.name} ({a.free} free) </strong>)}</p>
        : <p style={{ fontSize: 13, color: C.text, margin: 0 }}>No other lot has space for this type.</p>)}
    </div>
  );

  // a render function, not a component: a component defined here would remount (and drop input focus) on every keystroke
  const vehicleCard = (v: GateVehicle) => {
    const mine = problem?.forId === v.id ? problem : null;
    const wrongLot = v.lotId && lot && v.lotId !== lot.id && v.status !== "in";
    return (
      <Card key={v.id} style={{ display: "flex", flexDirection: "column", gap: 10, padding: 16, borderColor: wrongLot ? "#FCD34D" : undefined }}>
        <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <p style={{ fontSize: 24, fontWeight: 900, letterSpacing: 1, color: C.text, margin: 0 }}>{v.number ?? "No number"}</p>
            <p style={{ fontSize: 13, color: C.textSub, margin: "2px 0 0" }}>{typeLabel(v.type)} · {v.ownerName} · {CATEGORY_LABEL[v.category]}</p>
          </div>
          <StatusBadge s={v.status} />
        </div>
        <p style={{ fontSize: 14, margin: 0, color: wrongLot ? "#B45309" : C.text, fontWeight: 600 }}>
          {v.lot ? (v.status === "in" ? `Parked in ${v.lot.name}` : `Pass for ${v.lot.name}`) : "No lot assigned"}
          {wrongLot && " — not this lot"}
        </p>
        {mine && <ProblemBox p={mine} />}
        {entry?.id === v.id ? (
          <form onSubmit={e => { e.preventDefault(); confirmIn(v); }} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: 8 }}>
              <input aria-label="Vehicle number" value={entry.number} onChange={e => setEntry({ ...entry, number: e.target.value })} placeholder="Vehicle number *" required autoFocus={!entry.number}
                autoCapitalize="characters" style={{ ...big, textTransform: "uppercase", fontWeight: 700, letterSpacing: 1 }} />
              <input aria-label="People who came" type="number" inputMode="numeric" min={1} value={entry.people} onChange={e => setEntry({ ...entry, people: e.target.value })} placeholder="People *" required autoFocus={!!entry.number}
                style={{ ...big, fontWeight: 700, textAlign: "center" }} />
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <Button size="lg" variant="ghost" type="button" onClick={() => setEntry(null)}>Cancel</Button>
              <Button size="lg" type="submit" icon={<CheckCircle2 size={17} />} loading={busy} style={{ flex: 1 }}>Confirm in</Button>
            </div>
          </form>
        ) : (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" as const }}>
          {v.status === "in"
            ? <Button size="lg" variant="secondary" icon={<LogOut size={17} />} loading={busy} onClick={() => markOut(v)} style={{ flex: 1 }}>Mark out</Button>
            : v.status !== "rejected" && (mine?.code === "wrong_lot" || (wrongLot && mine))
              ? <Button size="lg" icon={<LogIn size={17} />} loading={busy} onClick={() => markIn(v, true)} style={{ flex: 1 }}>Park here anyway</Button>
              : v.status !== "rejected" && <Button size="lg" icon={<LogIn size={17} />} loading={busy} onClick={() => markIn(v)} style={{ flex: 1 }}>Mark in</Button>}
        </div>
        )}
      </Card>
    );
  };

  return (
    <div style={{ maxWidth: 560, margin: "0 auto", display: "flex", flexDirection: "column", gap: 14 }}>
      <style>{SHEET_CSS}</style>
      {/* Where am I */}
      <Card style={{ padding: 14, display: "flex", flexDirection: "column", gap: 10 }}>
        <label htmlFor="gate-lot" style={{ fontSize: 11, fontWeight: 700, color: C.textMuted, textTransform: "uppercase", letterSpacing: "0.08em" }}>I am at</label>
        {fixedLotId ? (
          <div id="gate-lot" style={{ ...big, fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, background: "#F8FAFC" }}>
            <span>{lot?.name ?? (lots.length ? "Your assigned lot is not open" : "Loading…")}</span>
            <span style={{ fontSize: 11.5, fontWeight: 600, color: C.textMuted, whiteSpace: "nowrap" }}>Set by team leader</span>
          </div>
        ) : (
          <select id="gate-lot" value={lotId ?? ""} onChange={e => chooseLot(Number(e.target.value))} style={{ ...big, fontWeight: 700 }}>
            <option value="">Choose your lot…</option>
            {lots.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        )}
        {lot && (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" as const }}>
            {VTYPES.filter(t => capOf(lot, t) > 0).map(t => {
              const free = capOf(lot, t) - lot.held[t];
              return (
                <span key={t} style={{ fontSize: 13, fontWeight: 700, padding: "5px 10px", borderRadius: 20, background: free > 0 ? C.greenBg : C.redBg, color: free > 0 ? "#047857" : C.red, fontVariantNumeric: "tabular-nums" }}>
                  {typeLabel(t)}: {lot.inside[t]}/{capOf(lot, t)}{free <= 0 ? " FULL" : ""}
                </span>
              );
            })}
          </div>
        )}
      </Card>

      {/* Find */}
      <div style={{ display: "flex", gap: 8 }}>
        <Button size="lg" icon={<ScanLine size={18} />} onClick={() => setScan(true)} disabled={!lot} style={{ flexShrink: 0 }}>Scan</Button>
        <form onSubmit={e => { e.preventDefault(); lookup(q); }} style={{ flex: 1, display: "flex", gap: 8 }}>
          <input autoFocus={start === "search"} aria-label="Vehicle number, pass code or name" value={q} onChange={e => setQ(e.target.value)} placeholder="Number / pass / name"
            style={{ ...big, textTransform: "uppercase", letterSpacing: 0.5 }} autoCapitalize="characters" />
          <button type="submit" aria-label="Search" disabled={!q.trim()} style={{ ...big, width: 56, padding: 0, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}>
            {busy && !results ? <Spinner size={16} /> : <SearchIcon size={18} />}
          </button>
        </form>
      </div>

      {!lot && !fixedLotId && <p style={{ fontSize: 13, color: C.orange, margin: 0, fontWeight: 600 }}>Choose your lot first — it decides where vehicles are marked in.</p>}

      {results && results.length > 0 && results.map(vehicleCard)}

      {results && results.length === 0 && !walk && (
        <Card style={{ padding: 16, display: "flex", flexDirection: "column", gap: 10 }}>
          <p style={{ fontSize: 14, fontWeight: 700, color: C.text, margin: 0 }}>No pass found for “{q.toUpperCase()}”.</p>
          <Button size="lg" icon={<PlusCircle size={17} />} disabled={!lot} onClick={() => setWalk(newWalk("walkin", q))}>Add &amp; check in</Button>
          {canRegister && <Button size="lg" variant="secondary" icon={<PlusCircle size={17} />} onClick={() => setWalk(newWalk("register", q))}>Register vehicle (pass only)</Button>}
        </Card>
      )}

      {walk && (
        // Manual add as a dialog: bottom sheet on phones, centred on wider screens
        <div className="gate-sheet-bg" onClick={closeWalk}>
        <div role="dialog" aria-modal="true" aria-labelledby="gate-walk-title" className="gate-sheet" onClick={e => e.stopPropagation()}
          onKeyDown={e => e.key === "Escape" && closeWalk()}>
          <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
            <div style={{ flex: 1 }}>
              <p id="gate-walk-title" style={{ fontSize: 16, fontWeight: 700, color: C.text, margin: 0 }}>{walk.mode === "register" ? "Register vehicle" : "Add vehicle manually"}</p>
              <p style={{ fontSize: 12.5, color: C.textSub, margin: "2px 0 0" }}>{walk.mode === "register"
                ? "Creates a parking pass. Not checked in — mark it in when it arrives."
                : `For a vehicle without a QR pass. It is checked in to ${lot?.name ?? "this lot"}.`}</p>
            </div>
            <button onClick={closeWalk} aria-label="Close" style={{ border: "none", background: "#F1F5F9", color: C.textSub, borderRadius: 8, padding: 7, display: "flex", cursor: "pointer" }}><X size={16} /></button>
          </div>
          <div role="radiogroup" aria-label="Vehicle type" style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8 }}>
            {VTYPES.map(t => (
              <button key={t} role="radio" aria-checked={walk.type === t} onClick={() => setWalk({ ...walk, type: t })} style={{
                padding: "14px 6px", borderRadius: 12, fontSize: 14, fontWeight: 700, cursor: "pointer", fontFamily: "inherit",
                border: `2px solid ${walk.type === t ? C.gold : C.border}`, background: walk.type === t ? C.goldBg : C.surface, color: C.text,
              }}>{typeLabel(t)}</button>
            ))}
          </div>
          <div style={{ display: "grid", gridTemplateColumns: walk.mode === "register" ? "1fr" : "2fr 1fr", gap: 8 }}>
            <input aria-label="Vehicle number" autoFocus value={walk.number} onChange={e => setWalk({ ...walk, number: e.target.value })} placeholder="Vehicle number *" style={{ ...big, textTransform: "uppercase", fontWeight: 700, letterSpacing: 1 }} />
            {walk.mode === "walkin" && <input aria-label="People who came" type="number" inputMode="numeric" min={1} value={walk.people} onChange={e => setWalk({ ...walk, people: e.target.value })} placeholder="People *" style={{ ...big, fontWeight: 700, textAlign: "center" }} />}
          </div>
          {walk.mode === "register" && (
            <select aria-label="Category" value={walk.category} onChange={e => setWalk({ ...walk, category: e.target.value as Category })} style={big}>
              {CATEGORIES.map(c => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}
            </select>
          )}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            <input aria-label="Visitor name" value={walk.ownerName} onChange={e => setWalk({ ...walk, ownerName: e.target.value })} placeholder={walk.mode === "register" ? "Owner name *" : "Visitor name *"} autoComplete="off" style={big} />
            <input aria-label="Mobile" type="tel" inputMode="tel" value={walk.mobile} onChange={e => setWalk({ ...walk, mobile: e.target.value.replace(/[^\d+ ]/g, "") })} placeholder="Mobile" style={big} />
          </div>
          {problem && !problem.forId && (problem.code === "exists" && problem.vehicle ? vehicleCard(problem.vehicle) : <ProblemBox p={problem} />)}
          <div style={{ display: "flex", gap: 8 }}>
            <Button size="lg" variant="ghost" onClick={closeWalk}>Cancel</Button>
            <Button size="lg" icon={<CheckCircle2 size={17} />} loading={busy} disabled={!walk.number.trim() || !walk.ownerName.trim() || (walk.mode === "walkin" && !(Number(walk.people) >= 1))} onClick={walkIn} style={{ flex: 1 }}>{walk.mode === "register" ? "Register" : "Add & check in"}</Button>
          </div>
        </div>
        </div>
      )}

      {!results && !walk && lot && (
        <Button size="lg" variant="secondary" icon={<PlusCircle size={17} />} onClick={() => setWalk(newWalk("walkin"))}
          style={{ width: "100%", color: C.text, background: C.surface }}>
          Manual add (no QR pass)
        </Button>
      )}
      {!results && !walk && canRegister && (
        <Button size="lg" variant="secondary" icon={<PlusCircle size={17} />} onClick={() => setWalk(newWalk("register"))}
          style={{ width: "100%", color: C.text, background: C.surface }}>
          Register vehicle (pass only)
        </Button>
      )}

      {scan && <Scanner onCode={onScanned} onClose={() => setScan(false)} />}
    </div>
  );
}
