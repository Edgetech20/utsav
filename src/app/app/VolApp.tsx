"use client";

import { useEffect, useState } from "react";
import { BadgeCheck, LogOut, Crown, Phone, KeyRound, IdCard, Home, DoorOpen, UserRound, Users, Radio as RadioIcon, Download, Share, Mic, Bell, Check, ScanLine, Search as SearchIcon, PlusCircle } from "lucide-react";
import { ToastProvider } from "@/app/admin/dashboard/toast";
import GatePanel, { type GateStart } from "@/app/parking/(auth)/gate/GatePanel";
import { capOf, typeLabel, type LotsData } from "@/app/parking/(auth)/shared";
import { VTYPES } from "@/lib/parking";
import { leadTitle } from "@/lib/volRoles";
import RadioProvider from "@/app/radio/RadioProvider";
import RadioConsole, { RadioBar } from "@/app/radio/RadioConsole";

const C = {
  bg: "#F5F7FA", surface: "#ffffff", border: "#E8ECF0", text: "#0F172A", textSub: "#64748B", textMuted: "#94A3B8",
  gold: "#C9A96E", goldText: "#9A7B45", goldBg: "rgba(201,169,110,0.10)", navy: "#1a1a2e", navy2: "#16213e",
  red: "#DC2626", redBg: "#FEF2F2",
} as const;


const CSS = `
.va-input { width: 100%; box-sizing: border-box; padding: 13px 14px 13px 42px; border: 1px solid ${C.border}; border-radius: 10px;
  font: inherit; font-size: 16px; color: ${C.text}; background: ${C.surface}; }
.va-input:focus { outline: none; border-color: ${C.gold}; box-shadow: 0 0 0 3px ${C.goldBg}; }
.va-field { position: relative; }
.va-field svg { position: absolute; left: 14px; top: 50%; transform: translateY(-50%); color: ${C.textMuted}; pointer-events: none; }
.va-btn { width: 100%; padding: 14px; border: none; border-radius: 10px; font: inherit; font-size: 15px; font-weight: 700; color: #fff; background: ${C.text}; cursor: pointer; }
.va-btn:disabled { opacity: .55; cursor: not-allowed; }
.va-btn:focus-visible, .va-tile:focus-visible, .va-link:focus-visible { outline: 2px solid ${C.gold}; outline-offset: 2px; }
.va-nav:focus-visible { outline: 2px solid ${C.gold}; outline-offset: -4px; }
.va-tile { transition: border-color .15s; }
.va-tile:active { border-color: ${C.gold}; }
.va-icon { width: 36px; height: 36px; border: none; border-radius: 10px; display: flex; align-items: center; justify-content: center; cursor: pointer; flex-shrink: 0; }
.va-icon:focus-visible, .va-opt:focus-visible { outline: 2px solid ${C.gold}; outline-offset: 2px; }
.va-opt { display: flex; align-items: center; gap: 12px; width: 100%; padding: 10px 12px; border-radius: 12px; cursor: pointer; font: inherit; transition: border-color .15s, background .15s; }
.va-sheet-bg { position: fixed; inset: 0; z-index: 60; background: rgba(15,23,42,0.5); display: flex; align-items: flex-end; justify-content: center; }
.va-sheet { width: 100%; max-width: 460px; max-height: 85dvh; overflow-y: auto; box-sizing: border-box; background: #fff; border-radius: 18px 18px 0 0;
  padding: 10px 16px calc(16px + env(safe-area-inset-bottom)); box-shadow: 0 -12px 40px -12px rgba(15,23,42,0.3); animation: va-up .28s cubic-bezier(.16,1,.3,1); }
@keyframes va-up { from { transform: translateY(24px); opacity: 0; } }
@media (prefers-reduced-motion: reduce) { .va-sheet { animation: none; } }
`;

type Lead = { name: string; mobile: string; title: string };
type Me = {
  name: string; code: string; mobile: string; department: string; isLeader: boolean; leadTitle: string | null;
  leads: Lead[]; canGate: boolean; canParking: boolean; canAddVehicle: boolean; gateLotId: number | null;
  canRadio: boolean; // walkie-talkie tab (radio on and my role let in)
  admin?: boolean;   // a super admin's ADM-xxx login: walkie-talkie only
};

export default function VolApp({ event, me, version }: { event: string; me?: Me; version: string }) {
  return (
    <main style={{ minHeight: "100dvh", background: C.bg, display: "flex", justifyContent: "center", padding: "24px 16px", fontFamily: "system-ui, -apple-system, sans-serif" }}>
      <style>{CSS}</style>
      <UpdateBar version={version} />
      <div style={{ width: "100%", maxWidth: 420 }}>
        <InstallGate event={event}>{me ? <AppShell event={event} me={me} /> : <Login event={event} />}</InstallGate>
      </div>
    </main>
  );
}

function Login({ event }: { event: string }) {
  const [code, setCode] = useState("");
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError("");
    const res = await fetch("/api/volunteer/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code, pin }) });
    const data = await res.json().catch(() => ({}));
    if (res.ok) { window.location.reload(); return; }
    setBusy(false);
    setError(data.error ?? "Sign-in failed");
  }

  return (
    <form onSubmit={submit} style={{ marginTop: "8vh" }}>
      <div style={{ textAlign: "center", marginBottom: 28 }}>
        <span style={{ width: 56, height: 56, borderRadius: 16, display: "inline-flex", alignItems: "center", justifyContent: "center", background: `linear-gradient(135deg,${C.navy},${C.navy2})` }}>
          <BadgeCheck size={26} color={C.gold} />
        </span>
        <p style={{ fontSize: 13, color: C.textSub, margin: "14px 0 0" }}>{event}</p>
        <h1 style={{ fontSize: 22, fontWeight: 800, color: C.text, margin: "4px 0 0" }}>Volunteer sign in</h1>
      </div>
      <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 16, padding: 20, display: "flex", flexDirection: "column", gap: 12 }}>
        <label style={{ fontSize: 12, fontWeight: 600, color: C.textSub }}>
          Volunteer ID
          <span className="va-field" style={{ display: "block", marginTop: 6 }}>
            <IdCard size={17} />
            <input className="va-input" value={code} onChange={e => setCode(e.target.value.toUpperCase())} placeholder="SEC-001"
              autoCapitalize="characters" autoComplete="username" required />
          </span>
        </label>
        <label style={{ fontSize: 12, fontWeight: 600, color: C.textSub }}>
          4-digit PIN
          <span className="va-field" style={{ display: "block", marginTop: 6 }}>
            <KeyRound size={17} />
            <input className="va-input" value={pin} onChange={e => setPin(e.target.value.replace(/\D/g, "").slice(0, 4))} placeholder="••••"
              type="password" inputMode="numeric" autoComplete="current-password" required style={{ letterSpacing: "0.3em" }} />
          </span>
        </label>
        {error && <p role="alert" style={{ margin: 0, padding: "10px 12px", borderRadius: 8, background: C.redBg, color: C.red, fontSize: 13 }}>{error}</p>}
        <button className="va-btn" disabled={busy || !code.trim() || pin.length !== 4}>{busy ? "Signing in…" : "Sign in"}</button>
      </div>
      <p style={{ textAlign: "center", fontSize: 12, color: C.textMuted, marginTop: 16, lineHeight: 1.6 }}>
        Your ID and PIN were sent to you on WhatsApp.<br />Lost them? Ask your coordinator to resend.
      </p>
    </form>
  );
}

// ── Signed-in app: tabs + bottom nav ─────────────────────────────────────────
type Tab = "home" | "gate" | "radio" | "team" | "profile";
const TABS: Array<{ key: Tab; label: string; icon: React.ElementType }> = [
  { key: "home",    label: "Home",    icon: Home },
  { key: "gate",    label: "Gate",    icon: DoorOpen },
  { key: "radio",   label: "Radio",   icon: RadioIcon },
  { key: "team",    label: "Team",    icon: Users },
  { key: "profile", label: "Profile", icon: UserRound },
];

// Tab lives in the URL hash so the phone's back button and reloads keep it
function useTab(tabs: typeof TABS): [Tab, (t: Tab) => void] {
  const [tab, setTab] = useState<Tab>("home");
  useEffect(() => {
    const read = () => { const h = location.hash.slice(1) as Tab; setTab(tabs.some(t => t.key === h) ? h : "home"); };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, [tabs]);
  return [tab, t => { location.hash = t === "home" ? "" : t; setTab(t); window.scrollTo(0, 0); }];
}

const h1: React.CSSProperties = { fontSize: 22, fontWeight: 800, color: C.text, margin: "0 0 16px" };
const h2: React.CSSProperties = { fontSize: 12, fontWeight: 700, color: C.textMuted, textTransform: "uppercase", letterSpacing: "0.08em", margin: "24px 0 10px" };
const panel: React.CSSProperties = { background: C.surface, border: `1px solid ${C.border}`, borderRadius: 14 };

// Gate only for departments whose role has gate access; Radio only when the walkie-talkie is open to me
const tabsFor = (me: Me) => TABS.filter(t => me.admin ? ["home", "radio", "profile"].includes(t.key) // super admin: walkie-talkie only, for now
  : (t.key !== "gate" || me.canGate) && (t.key !== "radio" || me.canRadio));

function AppShell({ event, me }: { event: string; me: Me }) {
  // the radio wraps every tab, so the channel keeps playing while you use Home, Gate or Team
  const shell = <><Shell event={event} me={me} /><PermissionSheet mic={me.canRadio} /></>;
  return me.canRadio ? <RadioProvider as="app">{shell}</RadioProvider> : shell;
}

/* ── Update: after a deploy, offer to load the new version ─────────────────────────────────── */

function UpdateBar({ version }: { version: string }) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (version === "dev") return; // next dev rebuilds on its own
    const check = () => fetch("/api/app-version", { cache: "no-store" }).then(r => r.json())
      .then(d => { if (d.v && d.v !== version) setReady(true); }).catch(() => {});
    const t = setInterval(check, 3 * 60_000);
    const back = () => { if (document.visibilityState === "visible") check(); }; // reopened from the home screen
    document.addEventListener("visibilitychange", back);
    check();
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", back); };
  }, [version]);
  if (!ready) return null;
  return (
    <div role="status" style={{ position: "fixed", top: 0, left: 0, right: 0, zIndex: 70, display: "flex", justifyContent: "center", padding: "calc(8px + env(safe-area-inset-top)) 12px 8px", pointerEvents: "none" }}>
      <div style={{ pointerEvents: "auto", width: "100%", maxWidth: 420, display: "flex", alignItems: "center", gap: 10, padding: "10px 10px 10px 14px", borderRadius: 14, background: C.navy, color: "#fff", boxShadow: "0 10px 30px -8px rgba(15,23,42,0.5)" }}>
        <Download size={17} color={C.gold} style={{ flexShrink: 0 }} />
        <span style={{ flex: 1, fontSize: 13.5, fontWeight: 600 }}>A new version of the app is ready.</span>
        <button onClick={() => location.reload()} className="va-btn" style={{ width: "auto", padding: "8px 14px", fontSize: 13, background: C.gold, color: C.navy }}>Update</button>
      </div>
    </div>
  );
}

/* ── Install: /app is the only installable part of the site (manifest scope /app) ───────────── */

type InstallEvent = Event & { prompt(): Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };
let installEvent: InstallEvent | null = null; // Chrome fires this once, maybe before React mounts — keep it
if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", e => { e.preventDefault(); installEvent = e as InstallEvent; window.dispatchEvent(new Event("va-installable")); });
}
const standalone = () => matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
const BROWSER_KEY = "va_use_browser";

/** In a browser tab: an install screen first. Installed (or "continue in browser"): the app. */
function InstallGate({ event, children }: { event: string; children: React.ReactNode }) {
  const [mode, setMode] = useState<"wait" | "app" | "install">("wait");
  const [canPrompt, setCanPrompt] = useState(false);
  const [installed, setInstalled] = useState(false);

  useEffect(() => {
    navigator.serviceWorker?.register("/radio-sw.js").catch(() => {}); // needed for install + walkie-talkie alerts
    const sync = () => setCanPrompt(!!installEvent);
    const done = () => setInstalled(true);
    sync();
    window.addEventListener("va-installable", sync);
    window.addEventListener("appinstalled", done);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads browser-only state once on mount
    setMode(standalone() || localStorage.getItem(BROWSER_KEY) ? "app" : "install");
    return () => { window.removeEventListener("va-installable", sync); window.removeEventListener("appinstalled", done); };
  }, []);

  if (mode === "wait") return null;
  if (mode === "app") return <>{children}</>;

  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  async function install() {
    if (!installEvent) return;
    await installEvent.prompt();
    if ((await installEvent.userChoice).outcome === "accepted") setInstalled(true);
    installEvent = null; setCanPrompt(false);
  }
  const step = (n: number, text: React.ReactNode) => (
    <li style={{ display: "flex", gap: 10, alignItems: "flex-start", fontSize: 14, color: C.text, lineHeight: 1.5 }}>
      <span style={{ flexShrink: 0, width: 22, height: 22, borderRadius: 11, background: C.goldBg, color: C.goldText, fontSize: 12, fontWeight: 800, display: "flex", alignItems: "center", justifyContent: "center" }}>{n}</span>
      <span>{text}</span>
    </li>
  );

  return (
    <section style={{ marginTop: "8vh", textAlign: "center" }}>
      <img src="/app-icon/192" alt="" width={72} height={72} style={{ display: "block", margin: "0 auto", borderRadius: 18, boxShadow: "0 10px 30px -10px rgba(15,23,42,0.5)" }} />
      <p style={{ fontSize: 13, color: C.textSub, margin: "16px 0 0" }}>{event}</p>
      <h1 style={{ fontSize: 22, fontWeight: 800, color: C.text, margin: "4px 0 8px" }}>Install the Volunteer App</h1>
      <p style={{ fontSize: 14, color: C.textSub, margin: "0 auto 22px", maxWidth: 320, lineHeight: 1.55 }}>
        Add it to your phone&apos;s home screen. It opens like an app, keeps you signed in and runs the walkie-talkie.
      </p>
      <div style={{ ...panel, padding: 20, textAlign: "left" }}>
        {installed ? (
          <p style={{ margin: 0, fontSize: 14, color: C.text, lineHeight: 1.6, display: "flex", gap: 10 }}>
            <Check size={20} color="#047857" style={{ flexShrink: 0 }} />
            <span>Installed. Open <strong>Volunteer</strong> from your home screen or app list to sign in.</span>
          </p>
        ) : canPrompt ? (
          <button onClick={install} className="va-btn" style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}>
            <Download size={18} /> Install app
          </button>
        ) : ios ? (
          <ol style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 12 }}>
            {step(1, <>Open this page in <strong>Safari</strong>.</>)}
            {step(2, <>Tap <Share size={15} style={{ verticalAlign: "-2px" }} aria-label="Share" /> <strong>Share</strong> at the bottom.</>)}
            {step(3, <>Choose <strong>Add to Home Screen</strong>, then <strong>Add</strong>.</>)}
          </ol>
        ) : (
          <ol style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 12 }}>
            {step(1, <>Open this page in <strong>Chrome</strong>.</>)}
            {step(2, <>Tap the <strong>⋮</strong> menu at the top right.</>)}
            {step(3, <>Choose <strong>Install app</strong> or <strong>Add to Home screen</strong>.</>)}
          </ol>
        )}
      </div>
      <button onClick={() => { localStorage.setItem(BROWSER_KEY, "1"); setMode("app"); }} className="va-link"
        style={{ marginTop: 18, background: "none", border: "none", color: C.textMuted, fontSize: 13, textDecoration: "underline", cursor: "pointer" }}>
        Continue in the browser instead
      </button>
    </section>
  );
}

/* ── After install: ask once for what the app needs ───────────────────────────────────────── */

type Perm = "granted" | "denied" | "prompt";
const PERMS_KEY = "va_perms_asked";

/** Where to turn a blocked permission back on (web apps: the browser's site settings, not the phone's app list). */
// Browsers don't let a website open the phone's or Chrome's settings, so: the shortest steps there.
function unblockSteps(): React.ReactNode[] {
  const ua = navigator.userAgent, site = <strong>{location.host}</strong>;
  if (/iphone|ipad|ipod/i.test(ua)) return [
    <>Open the <strong>Settings</strong> app → <strong>Apps</strong> → <strong>Safari</strong>.</>,
    <>Tap <strong>Microphone</strong> → <strong>Allow</strong>.</>,
    <>Close this app fully and open it again.</>,
  ];
  if (/android/i.test(ua)) return [
    <>Open <strong>Chrome</strong> and go to {site}.</>,
    <>Tap the <strong>🔒</strong> (or <strong>ⓘ</strong>) to the left of the address.</>,
    <>Tap <strong>Permissions</strong> → <strong>Microphone</strong> → <strong>Allow</strong>.</>,
    <>Come back here and tap <strong>Check again</strong>.</>,
  ];
  return [<>Click the icon left of the address bar.</>, <><strong>Microphone</strong> → <strong>Allow</strong>.</>, <>Tap <strong>Check again</strong>.</>];
}

type PermState = { mic: Perm | "insecure"; notif: Perm | "none" };
async function readPerms(mic: boolean): Promise<PermState> {
  if (!window.isSecureContext) return { mic: mic ? "insecure" : "granted", notif: "none" }; // http:// address: browsers turn both off
  const notif = "Notification" in window ? (Notification.permission === "default" ? "prompt" : Notification.permission) as Perm : "none";
  if (!mic) return { mic: "granted", notif };
  const m = await navigator.permissions?.query({ name: "microphone" as PermissionName }).then(r => r.state as Perm).catch(() => "prompt" as Perm) ?? "prompt";
  return { mic: m, notif };
}

/** Microphone (needed for the walkie-talkie) + notifications (optional), each one tap. In the first-run sheet and on Profile. */
function PermissionList({ mic, onChange }: { mic: boolean; onChange?: (allGood: boolean) => void }) {
  const [st, setSt] = useState<PermState | null>(null);
  const [failed, setFailed] = useState(false); // the phone refused when tapped: show the fix
  useEffect(() => {
    const read = () => readPerms(mic).then(setSt);
    read();
    const back = () => { if (document.visibilityState === "visible") read(); }; // back from the phone's settings
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [mic]);
  useEffect(() => { if (st) onChange?.(st.mic === "granted"); }, [st, onChange]);
  if (!st) return null;

  if (st.mic === "insecure") return (
    <p style={{ margin: 0, padding: "14px 0", fontSize: 13.5, color: C.text, lineHeight: 1.5 }}>
      The walkie-talkie microphone only works when the app is opened from its link in your WhatsApp message (starting with <strong>https://</strong>).
    </p>
  );

  // ask even if the browser says "denied": a tap is the only way to find out, and often it just works
  const askMic = () => navigator.mediaDevices.getUserMedia({ audio: true })
    .then(s => { s.getTracks().forEach(t => t.stop()); setFailed(false); setSt(x => x && { ...x, mic: "granted" }); })
    .catch(() => setFailed(true));
  const askNotif = () => Notification.requestPermission().then(p => setSt(x => x && { ...x, notif: p === "default" ? "prompt" : p })).catch(() => {});
  const allowed = <span style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 13, fontWeight: 700, color: "#047857", flexShrink: 0 }}><Check size={16} /> Allowed</span>;
  const btn = (onClick: () => void) => <button onClick={onClick} className="va-btn" style={{ width: "auto", padding: "8px 16px", fontSize: 13, flexShrink: 0 }}>Allow</button>;
  const icon = (I: typeof Mic) => <span style={{ width: 38, height: 38, borderRadius: 10, background: C.goldBg, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}><I size={18} color={C.goldText} /></span>;
  const rowStyle: React.CSSProperties = { display: "flex", alignItems: "center", gap: 12, padding: "12px 0" };

  return (
    <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
      {mic && (
        <li style={{ padding: 0 }}>
          <div style={rowStyle}>
            {icon(Mic)}
            <span style={{ flex: 1, minWidth: 0 }}>
              <span style={{ display: "block", fontSize: 14, fontWeight: 700, color: C.text }}>Microphone</span>
              <span style={{ display: "block", fontSize: 12.5, color: failed && st.mic !== "granted" ? C.red : C.textSub, lineHeight: 1.45 }}>
                {failed && st.mic !== "granted" ? "Your phone blocked it. Turn it on like this:" : "Needed to talk on the walkie-talkie."}
              </span>
            </span>
            {st.mic === "granted" ? allowed : failed ? null : btn(askMic)}
          </div>
          {failed && st.mic !== "granted" && (
            <div style={{ margin: "0 0 14px", padding: 12, borderRadius: 12, background: C.bg }}>
              <ol style={{ margin: 0, paddingLeft: 22, listStyle: "decimal", fontSize: 13.5, color: C.text, lineHeight: 1.45 }}>
                {unblockSteps().map((x, i) => <li key={i} style={{ marginTop: i ? 6 : 0 }}>{x}</li>)}
              </ol>
              <button onClick={askMic} className="va-btn" style={{ marginTop: 12 }}>Check again</button>
            </div>
          )}
        </li>
      )}
      {st.notif !== "none" && (
        <li style={{ ...rowStyle, borderTop: mic ? `1px solid ${C.border}` : "none" }}>
          {icon(Bell)}
          <span style={{ flex: 1, minWidth: 0 }}>
            <span style={{ display: "block", fontSize: 14, fontWeight: 700, color: C.text }}>Notifications <span style={{ fontWeight: 500, color: C.textMuted }}>· optional</span></span>
            <span style={{ display: "block", fontSize: 12.5, color: C.textSub, lineHeight: 1.45 }}>
              {st.notif === "denied" ? "Off. You'll still hear the walkie-talkie." : "Alerts when someone talks while the app is in the background."}
            </span>
          </span>
          {st.notif === "granted" ? allowed : st.notif === "prompt" && btn(askNotif)}
        </li>
      )}
    </ul>
  );
}

/** First launch of the installed app: ask once. Later: Profile → App permissions. */
function PermissionSheet({ mic }: { mic: boolean }) {
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState(false);
  useEffect(() => {
    if (!standalone() || localStorage.getItem(PERMS_KEY)) return;
    readPerms(mic).then(p => { if ((p.mic !== "granted" && p.mic !== "insecure") || p.notif === "prompt") setOpen(true); });
  }, [mic]);
  if (!open) return null;
  const close = () => { localStorage.setItem(PERMS_KEY, "1"); setOpen(false); };
  return (
    <div className="va-sheet-bg">
      <div role="dialog" aria-modal="true" aria-labelledby="va-perm-title" className="va-sheet">
        <h2 id="va-perm-title" style={{ fontSize: 18, fontWeight: 800, color: C.text, margin: "10px 0 4px" }}>Allow what the app needs</h2>
        <p style={{ fontSize: 13, color: C.textSub, margin: "0 0 8px" }}>Your phone will ask you to confirm each one.</p>
        <PermissionList mic={mic} onChange={setAll} />
        <button onClick={close} className="va-btn" style={{ marginTop: 12, ...(all ? {} : { background: C.surface, color: C.text, border: `1px solid ${C.border}` }) }}>
          {all ? "Done" : "Not now"}
        </button>
        {!all && <p style={{ fontSize: 12, color: C.textMuted, margin: "10px 0 0", textAlign: "center" }}>You can do this later in Profile → App permissions.</p>}
      </div>
    </div>
  );
}

function Shell({ event, me }: { event: string; me: Me }) {
  const [tabs] = useState(() => tabsFor(me));
  const [tab, goTab] = useTab(tabs);
  const [gateStart, setGateStart] = useState<GateStart>();
  // a Home shortcut fires once; any other tab change clears it so returning to Gate doesn't reopen the scanner
  const go = (t: Tab) => { setGateStart(undefined); goTab(t); };
  const openGate = (s?: GateStart) => { goTab("gate"); setGateStart(s); };
  return (
    <>
      <div style={{ paddingBottom: me.canRadio ? 150 : 84 }}>
        {tab === "home" && <HomeTab event={event} me={me} go={go} openGate={openGate} />}
        {tab === "gate" && <GateTab fixedLotId={me.gateLotId} start={gateStart} canRegister={me.canAddVehicle} />}
        {tab === "radio" && <RadioConsole />}
        {tab === "team" && <TeamTab me={me} />}
        {tab === "profile" && <ProfileTab me={me} />}
      </div>
      {me.canRadio && tab !== "radio" && <RadioBar onOpen={() => go("radio")} bottom={80} />}
      <nav aria-label="App" style={{ position: "fixed", left: 0, right: 0, bottom: 0, zIndex: 20, background: C.surface, borderTop: `1px solid ${C.border}`, paddingBottom: "env(safe-area-inset-bottom)" }}>
        <div style={{ maxWidth: 420, margin: "0 auto", display: "grid", gridTemplateColumns: `repeat(${tabs.length}, 1fr)` }}>
          {tabs.map(t => {
            const on = tab === t.key, Icon = t.icon;
            return (
              <button key={t.key} onClick={() => go(t.key)} aria-current={on ? "page" : undefined} className="va-nav"
                style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 3, padding: "9px 0 8px", border: "none", background: "none", cursor: "pointer", color: on ? C.goldText : C.textMuted, fontSize: 11, fontWeight: on ? 700 : 500 }}>
                <span style={{ padding: "3px 16px", borderRadius: 20, background: on ? C.goldBg : "transparent", display: "flex" }}>
                  <Icon size={20} strokeWidth={on ? 2.3 : 1.8} />
                </span>
                {t.label}
              </button>
            );
          })}
        </div>
      </nav>
    </>
  );
}

function VolCard({ event, me, big }: { event?: string; me: Me; big?: boolean }) {
  return (
    <section aria-label="Your volunteer card" style={{ borderRadius: 18, padding: big ? 26 : 20, color: "#fff", background: `linear-gradient(135deg,${C.navy},${C.navy2})`, boxShadow: "0 10px 30px -10px rgba(15,23,42,0.5)" }}>
      {event && <p style={{ fontSize: 12, color: C.gold, margin: "0 0 14px", fontWeight: 600 }}>{event}</p>}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
        <div style={{ minWidth: 0 }}>
          <p style={{ fontSize: 11, letterSpacing: "0.12em", textTransform: "uppercase", color: "rgba(255,255,255,0.55)", margin: 0 }}>{me.admin ? "Event control" : "Volunteer"}</p>
          <p style={{ fontSize: big ? 22 : 19, fontWeight: 700, margin: "4px 0 0", overflowWrap: "anywhere" }}>{me.name}</p>
        </div>
        {me.isLeader && (
          <span style={{ display: "inline-flex", alignItems: "center", gap: 4, padding: "3px 9px", borderRadius: 20, fontSize: 11, fontWeight: 700, background: "rgba(201,169,110,0.18)", color: C.gold, whiteSpace: "nowrap" }}>
            <Crown size={11} /> {me.leadTitle}
          </span>
        )}
      </div>
      <p style={{ fontSize: big ? 38 : 30, fontWeight: 800, letterSpacing: "0.08em", color: C.gold, margin: "18px 0 2px", fontVariantNumeric: "tabular-nums" }}>{me.code}</p>
      <p style={{ fontSize: 14, color: "rgba(255,255,255,0.8)", margin: 0 }}>{me.department}</p>
      {big && <p style={{ fontSize: 13, color: "rgba(255,255,255,0.6)", margin: "14px 0 0", fontVariantNumeric: "tabular-nums" }}>{me.mobile}</p>}
    </section>
  );
}

function LeaderRow({ leader }: { leader: Lead }) {
  return (
    <a href={`tel:${leader.mobile}`} className="va-tile" style={{ ...panel, display: "flex", alignItems: "center", gap: 12, padding: "12px 16px", textDecoration: "none" }}>
      <Crown size={18} color={C.goldText} />
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: "block", fontSize: 11, color: C.textMuted }}>{leader.title}</span>
        <span style={{ display: "block", fontSize: 14, fontWeight: 600, color: C.text }}>{leader.name}</span>
      </span>
      <Phone size={17} color={C.textSub} aria-label="Call" />
    </a>
  );
}

// Team leader view: live parking occupancy. occupied = inside now, reserved = pass held but not arrived,
// available = capacity − held (the same rule the gate uses for "full").
function ParkingNow() {
  const [data, setData] = useState<LotsData | null>(null);
  const [err, setErr] = useState(false);
  useEffect(() => {
    let alive = true;
    const load = () => fetch("/api/parking/lots").then(r => r.ok ? r.json() : Promise.reject())
      .then(d => { if (alive) { setData(d); setErr(false); } }).catch(() => alive && setErr(true));
    load();
    const t = setInterval(load, 15000);
    return () => { alive = false; clearInterval(t); };
  }, []);

  const lots = (data?.lots ?? []).filter(l => l.isActive && l.tracking);
  const sum = (f: (l: (typeof lots)[number]) => number) => lots.reduce((a, l) => a + f(l), 0);
  const cap = sum(l => VTYPES.reduce((a, t) => a + capOf(l, t), 0));
  const inside = sum(l => VTYPES.reduce((a, t) => a + l.inside[t], 0));
  const held = sum(l => VTYPES.reduce((a, t) => a + l.held[t], 0));
  const reserved = Math.max(0, held - inside);
  const free = Math.max(0, cap - held);

  return (
    <section aria-label="Parking now" style={{ marginTop: 4 }}>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between" }}>
        <h2 style={h2}>Parking now</h2>
        {data && <span style={{ fontSize: 11, color: C.textMuted }}>Live · updates every 15s</span>}
      </div>
      {err && !data ? (
        <p style={{ ...panel, padding: 16, margin: 0, fontSize: 13, color: C.red }}>Couldn&apos;t load parking. Check your connection.</p>
      ) : !data ? (
        <p style={{ ...panel, padding: 16, margin: 0, fontSize: 13, color: C.textMuted }}>Loading…</p>
      ) : !lots.length ? (
        <p style={{ ...panel, padding: 16, margin: 0, fontSize: 13, color: C.textSub }}>No parking lots are being tracked.</p>
      ) : (
        <>
          <div style={{ ...panel, padding: 16 }}>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 6, textAlign: "center", fontVariantNumeric: "tabular-nums" }}>
              {([["Slots", cap, C.text], ["Occupied", inside, C.navy], ["Reserved", reserved, C.goldText], ["Available", free, free ? "#047857" : C.red]] as const).map(([l, n, col]) => (
                <div key={l}>
                  <p style={{ fontSize: 22, fontWeight: 800, color: col, margin: 0, lineHeight: 1.1 }}>{n}</p>
                  <p style={{ fontSize: 11, color: C.textMuted, margin: "3px 0 0" }}>{l}</p>
                </div>
              ))}
            </div>
            <OccBar cap={cap} inside={inside} reserved={reserved} />
          </div>

          <ul style={{ listStyle: "none", margin: "10px 0 0", padding: 0, display: "flex", flexDirection: "column", gap: 8 }}>
            {lots.map(l => {
              const lc = VTYPES.reduce((a, t) => a + capOf(l, t), 0);
              const li = VTYPES.reduce((a, t) => a + l.inside[t], 0);
              const lh = VTYPES.reduce((a, t) => a + l.held[t], 0);
              const lf = Math.max(0, lc - lh);
              return (
                <li key={l.id} style={{ ...panel, padding: "12px 14px" }}>
                  <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 8 }}>
                    <p style={{ fontSize: 14, fontWeight: 700, color: C.text, margin: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{l.name}</p>
                    <p style={{ fontSize: 13, fontWeight: 700, margin: 0, whiteSpace: "nowrap", color: lf ? "#047857" : C.red, fontVariantNumeric: "tabular-nums" }}>
                      {lf ? `${lf} free` : "Full"}
                    </p>
                  </div>
                  <OccBar cap={lc} inside={li} reserved={Math.max(0, lh - li)} />
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 10 }}>
                    {VTYPES.filter(t => capOf(l, t) > 0).map(t => {
                      const f = capOf(l, t) - l.held[t];
                      return (
                        <span key={t} style={{ fontSize: 12, fontWeight: 600, padding: "3px 9px", borderRadius: 20, fontVariantNumeric: "tabular-nums",
                          background: f > 0 ? "#F1F5F9" : C.redBg, color: f > 0 ? C.textSub : C.red }}>
                          {typeLabel(t)} {l.inside[t]}/{capOf(l, t)}{f <= 0 ? " · full" : ` · ${f} free`}
                        </span>
                      );
                    })}
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}

/** Occupied (navy) + reserved (gold) on the capacity track; the rest is free. */
function OccBar({ cap, inside, reserved }: { cap: number; inside: number; reserved: number }) {
  const w = (n: number) => `${cap ? Math.min(100, (n / cap) * 100) : 0}%`;
  return (
    <div aria-hidden style={{ display: "flex", height: 8, borderRadius: 99, overflow: "hidden", background: "#E2E8F0", marginTop: 12 }}>
      <span style={{ width: w(inside), background: C.navy }} />
      <span style={{ width: w(reserved), background: C.gold }} />
    </div>
  );
}

function HomeTab({ event, me, go, openGate }: { event: string; me: Me; go: (t: Tab) => void; openGate: (s?: GateStart) => void }) {
  if (me.admin) return (
    <>
      <p style={{ fontSize: 13, color: C.textSub, margin: 0 }}>{event}</p>
      <h1 style={{ ...h1, margin: "4px 0 16px" }}>Namaskar, {me.name.split(" ")[0]}</h1>
      <VolCard me={me} />
      {me.canRadio && (
        <button onClick={() => go("radio")} className="va-btn" style={{ marginTop: 16, display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}>
          <RadioIcon size={18} /> Open walkie-talkie
        </button>
      )}
    </>
  );
  return (
    <>
      <p style={{ fontSize: 13, color: C.textSub, margin: 0 }}>{event}</p>
      <h1 style={{ ...h1, margin: "4px 0 16px" }}>Namaskar, {me.name.split(" ")[0]}</h1>
      <VolCard me={me} />
      {me.leads.map(l => <div key={l.mobile} style={{ marginTop: 12 }}><LeaderRow leader={l} /></div>)}
      {me.canGate && (
        <div style={{ marginTop: 16, display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8 }}>
          {([["scan", ScanLine, "Scan"], ["search", SearchIcon, "Search"], ["add", PlusCircle, "Add"]] as const).map(([s, Icon, label]) => (
            <button key={s} onClick={() => openGate(s)} className="va-btn" style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 4, padding: "12px 4px" }}>
              <Icon size={20} /> {label}
            </button>
          ))}
        </div>
      )}
      {me.isLeader && me.canParking && <ParkingNow />}
    </>
  );
}

function GateTab({ fixedLotId, start, canRegister }: { fixedLotId: number | null; start?: GateStart; canRegister: boolean }) {
  return (
    <ToastProvider bottom={90}>
      <h1 style={h1}>Gate</h1>
      <GatePanel fixedLotId={fixedLotId} start={start} canRegister={canRegister} />
    </ToastProvider>
  );
}

type Member = { id: number; code: string; name: string; mobile: string | null; isLeader: boolean; leadRank: number | null; present?: boolean | null; gateLotId?: number | null };

// Team list for everyone; the team leader also marks today's attendance here
function TeamTab({ me }: { me: Me }) {
  const [data, setData] = useState<{ date: string; isLeader: boolean; open: { label: string | null } | null; next: { date: string; label: string | null } | null; members: Member[] } | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState<number | null>(null);
  const [lots, setLots] = useState<Array<{ id: number; name: string }>>([]);
  const [pickFor, setPickFor] = useState<Member | null>(null); // gate picker sheet open for this member
  const lotName = (id: number) => lots.find(l => l.id === id)?.name ?? "Lot";

  useEffect(() => {
    fetch("/api/volunteer/team").then(r => r.ok ? r.json() : Promise.reject()).then(setData).catch(() => setErr("Couldn't load your team. Reload the page to retry."));
  }, []);
  // Leaders of a parking team post members at a lot's gate
  const postsGates = !!data?.isLeader && me.canParking;
  useEffect(() => {
    if (!postsGates) return;
    fetch("/api/parking/lots").then(r => r.ok ? r.json() : null)
      .then((d: LotsData | null) => d && setLots(d.lots.filter(l => l.isActive && l.tracking).map(l => ({ id: l.id, name: l.name }))));
  }, [postsGates]);

  async function postGate(m: Member, gateLotId: number | null) {
    setBusy(m.id);
    const res = await fetch("/api/volunteer/team", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ volunteerId: m.id, gateLotId }) });
    setBusy(null);
    if (!res.ok) { setErr("Couldn't save the gate. Check your connection and try again."); return; }
    setErr("");
    setData(d => d && { ...d, members: d.members.map(x => x.id === m.id ? { ...x, gateLotId } : x) });
    setPickFor(null);
  }

  async function mark(m: Member, present: boolean) {
    const next = m.present === present ? null : present; // tap the chosen one again to clear
    setBusy(m.id);
    const res = await fetch("/api/volunteer/team", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ volunteerId: m.id, present: next }) });
    setBusy(null);
    if (!res.ok) { setErr("Couldn't save. Check your connection and try again."); return; }
    setErr("");
    setData(d => d && { ...d, members: d.members.map(x => x.id === m.id ? { ...x, present: next } : x) });
  }

  const leader = data?.isLeader && !!data.open; // P/A only on a scheduled attendance day
  const counts = data?.members.reduce((a, m) => (m.present === true ? a.p++ : m.present === false ? a.a++ : a.u++, a), { p: 0, a: 0, u: 0 });
  const dateLabel = data && new Date(data.date + "T00:00:00").toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });

  return (
    <>
      <h1 style={{ ...h1, margin: "0 0 4px" }}>Team</h1>
      <p style={{ fontSize: 13, color: C.textSub, margin: "0 0 16px" }}>
        {me.department}{data && ` · ${data.members.length} member${data.members.length === 1 ? "" : "s"}`}
      </p>

      {data?.isLeader && !data.open && (
        <p role="status" style={{ ...panel, padding: "12px 16px", margin: "0 0 12px", fontSize: 13, color: C.textSub, lineHeight: 1.6 }}>
          Attendance is closed today.
          {data.next ? <> Next attendance day: <strong style={{ color: C.text }}>{new Date(data.next.date + "T00:00:00").toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" })}</strong>{data.next.label && ` (${data.next.label})`}.</> : " No attendance day is scheduled yet."}
        </p>
      )}

      {leader && counts && (
        <div style={{ ...panel, padding: "12px 16px", marginBottom: 12 }}>
          <p style={{ fontSize: 12, fontWeight: 700, color: C.textMuted, textTransform: "uppercase", letterSpacing: "0.08em", margin: "0 0 8px" }}>Attendance · {dateLabel}{data?.open?.label && ` · ${data.open.label}`}</p>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", textAlign: "center", fontVariantNumeric: "tabular-nums" }}>
            {([["Present", counts.p, "#047857"], ["Absent", counts.a, C.red], ["Not marked", counts.u, C.textSub]] as const).map(([l, n, col]) => (
              <div key={l}><p style={{ fontSize: 22, fontWeight: 800, color: col, margin: 0 }}>{n}</p><p style={{ fontSize: 11.5, color: C.textMuted, margin: 0 }}>{l}</p></div>
            ))}
          </div>
        </div>
      )}

      {err && <p role="alert" style={{ margin: "0 0 12px", padding: "10px 12px", borderRadius: 8, background: C.redBg, color: C.red, fontSize: 13 }}>{err}</p>}
      {!data && !err && <p style={{ fontSize: 14, color: C.textMuted }}>Loading…</p>}

      {data && (
        <ul style={{ ...panel, listStyle: "none", margin: 0, padding: 0 }}>
          {data.members.map((m, i) => (
            <li key={m.id} style={{ padding: "12px 14px", borderTop: i ? `1px solid ${C.border}` : "none", opacity: busy === m.id ? 0.6 : 1 }}>
             <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <p style={{ fontSize: 14, fontWeight: 600, color: C.text, margin: 0, display: "flex", alignItems: "center", gap: 6 }}>
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{m.name}</span>
                  {m.isLeader && <Crown size={13} color={C.goldText} aria-label={leadTitle(m) ?? ""} style={{ flexShrink: 0 }}><title>{leadTitle(m)}</title></Crown>}
                  {m.code === me.code && <span style={{ fontSize: 11, color: C.textMuted, fontWeight: 500 }}>(you)</span>}
                </p>
                <p style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, color: C.textMuted, margin: "2px 0 0", fontVariantNumeric: "tabular-nums" }}>
                  {m.code}
                  {postsGates && !m.isLeader && m.gateLotId && (
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 3, padding: "1px 7px", borderRadius: 20, fontSize: 11, fontWeight: 600, background: C.goldBg, color: C.goldText, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      <DoorOpen size={11} aria-hidden /> {lotName(m.gateLotId)}
                    </span>
                  )}
                </p>
              </div>
              {postsGates && !m.isLeader && (
                <button className="va-icon" onClick={() => setPickFor(m)} disabled={busy === m.id}
                  aria-label={m.gateLotId ? `Change gate for ${m.name} (now ${lotName(m.gateLotId)})` : `Assign a gate to ${m.name}`}
                  style={{ color: m.gateLotId ? C.goldText : C.textSub, background: m.gateLotId ? C.goldBg : "transparent" }}>
                  <DoorOpen size={17} />
                </button>
              )}
              {m.mobile && m.code !== me.code && (
                <a href={`tel:${m.mobile}`} aria-label={`Call ${m.name}`} style={{ padding: 8, color: C.textSub, display: "flex" }}><Phone size={17} /></a>
              )}
              {leader && (
                <div role="group" aria-label={`Attendance for ${m.name}`} style={{ display: "flex", gap: 6 }}>
                  {([[true, "P", "#047857", "#ECFDF5"], [false, "A", C.red, C.redBg]] as const).map(([val, l, col, bg]) => {
                    const on = m.present === val;
                    return (
                      <button key={l} onClick={() => mark(m, val)} disabled={busy === m.id} aria-pressed={on} aria-label={val ? "Present" : "Absent"}
                        style={{ width: 40, height: 40, borderRadius: 10, fontSize: 15, fontWeight: 800, cursor: "pointer", border: `2px solid ${on ? col : C.border}`, background: on ? bg : C.surface, color: on ? col : C.textMuted }}>
                        {l}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
            </li>
          ))}
        </ul>
      )}
      {pickFor && (
        <div className="va-sheet-bg" onClick={() => setPickFor(null)}>
          <div role="dialog" aria-modal="true" aria-labelledby="va-gate-title" className="va-sheet" onClick={e => e.stopPropagation()} onKeyDown={e => e.key === "Escape" && setPickFor(null)}>
            <div style={{ width: 36, height: 4, borderRadius: 99, background: C.border, margin: "0 auto 14px" }} aria-hidden />
            <p id="va-gate-title" style={{ fontSize: 16, fontWeight: 700, color: C.text, margin: 0 }}>Gate for {pickFor.name.split(" ")[0]}</p>
            <p style={{ fontSize: 12.5, color: C.textSub, margin: "2px 0 14px" }}>They can only check vehicles in at this lot.</p>
            <div role="radiogroup" aria-label="Parking lot" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {[{ id: 0, name: "Not assigned", hint: "They choose the lot themselves" }, ...lots.map(l => ({ ...l, hint: "" }))].map(l => {
                const on = (pickFor.gateLotId ?? 0) === l.id;
                return (
                  <button key={l.id} role="radio" aria-checked={on} className="va-opt" autoFocus={on} disabled={busy === pickFor.id}
                    onClick={() => on ? setPickFor(null) : postGate(pickFor, l.id || null)}
                    style={{ border: `1.5px solid ${on ? C.gold : C.border}`, background: on ? C.goldBg : C.surface }}>
                    <span style={{ width: 36, height: 36, borderRadius: 10, flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center", background: l.id ? `linear-gradient(135deg,${C.navy},${C.navy2})` : "#F1F5F9" }}>
                      <DoorOpen size={17} color={l.id ? C.gold : C.textMuted} />
                    </span>
                    <span style={{ flex: 1, minWidth: 0, textAlign: "left" }}>
                      <span style={{ display: "block", fontSize: 14.5, fontWeight: 600, color: C.text }}>{l.name}</span>
                      {l.hint && <span style={{ display: "block", fontSize: 12, color: C.textMuted }}>{l.hint}</span>}
                    </span>
                    <span aria-hidden style={{ width: 20, height: 20, borderRadius: 99, flexShrink: 0, border: `2px solid ${on ? C.gold : C.border}`, display: "flex", alignItems: "center", justifyContent: "center" }}>
                      {on && <span style={{ width: 10, height: 10, borderRadius: 99, background: C.gold }} />}
                    </span>
                  </button>
                );
              })}
              {!lots.length && <p style={{ fontSize: 13, color: C.textMuted, margin: "4px 0 0" }}>No parking lots are open.</p>}
            </div>
            <button className="va-btn" onClick={() => setPickFor(null)} style={{ marginTop: 14, background: "#F1F5F9", color: C.text }}>Close</button>
          </div>
        </div>
      )}

      {leader && <p style={{ fontSize: 12, color: C.textMuted, margin: "12px 0 0", lineHeight: 1.6 }}>Tap P or A for each member. Tap again to clear. Saved instantly.</p>}
    </>
  );
}

function ProfileTab({ me }: { me: Me }) {
  const [leaving, setLeaving] = useState(false);
  async function signOut() {
    setLeaving(true);
    await fetch("/api/volunteer/login", { method: "DELETE" }).catch(() => {});
    window.location.assign("/app");
  }
  const rows: Array<[string, string]> = me.admin
    ? [["Name", me.name], ["App ID", me.code], ["Role", "Super Admin"]]
    : [["Name", me.name], ["Volunteer ID", me.code], ["Mobile", me.mobile], ["Department", me.department], ["Role", me.leadTitle ?? "Volunteer"]];
  return (
    <>
      <h1 style={h1}>Profile</h1>
      <dl style={{ ...panel, margin: 0, padding: "4px 16px" }}>
        {rows.map(([k, v], i) => (
          <div key={k} style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "12px 0", borderTop: i ? `1px solid ${C.border}` : "none" }}>
            <dt style={{ fontSize: 13, color: C.textSub }}>{k}</dt>
            <dd style={{ margin: 0, fontSize: 14, fontWeight: 600, color: C.text, textAlign: "right", overflowWrap: "anywhere" }}>{v}</dd>
          </div>
        ))}
      </dl>
      <h2 style={h2}>App permissions</h2>
      <div style={{ ...panel, padding: "0 16px" }}><PermissionList mic={me.canRadio} /></div>
      {me.leads.length > 0 && <><h2 style={h2}>Team leads</h2><div style={{ display: "flex", flexDirection: "column", gap: 10 }}>{me.leads.map(l => <LeaderRow key={l.mobile} leader={l} />)}</div></>}
      <p style={{ fontSize: 12.5, color: C.textMuted, margin: "16px 0 0", lineHeight: 1.6 }}>
        {me.admin ? "Forgot your PIN? Make a new one in the admin panel: Volunteers → Settings." : "Details wrong or forgot your PIN? Ask your coordinator."}
      </p>
      <button onClick={signOut} disabled={leaving} className="va-link" style={{ ...panel, width: "100%", marginTop: 20, display: "flex", alignItems: "center", justifyContent: "center", gap: 8, padding: 13, color: C.red, fontSize: 14, fontWeight: 600, cursor: "pointer" }}>
        <LogOut size={16} /> {leaving ? "Signing out…" : "Sign out"}
      </button>
    </>
  );
}
