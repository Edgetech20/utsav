"use client";
// Walkie-talkie screen (volunteer app tab + admin panel page) and the small "on air" bar shown on other screens.
import { useEffect, useRef } from "react";
import { Radio as RadioIcon, Mic, MicOff, Volume2, VolumeX, LogOut, AlertTriangle, Wifi, WifiOff, Siren, Ear, X, Clock } from "lucide-react";
import { useRadio, type Channel } from "./RadioProvider";

const C = {
  bg: "#F5F7FA", surface: "#ffffff", border: "#E8ECF0", text: "#0F172A", textSub: "#64748B", textMuted: "#94A3B8",
  gold: "#C9A96E", goldText: "#9A7B45", goldBg: "rgba(201,169,110,0.12)", navy: "#1a1a2e", navy2: "#16213e",
  red: "#DC2626", redBg: "#FEF2F2", green: "#059669", greenBg: "#ECFDF5", orange: "#D97706", orangeBg: "#FFFBEB",
} as const;

const CSS = `
.rd-ptt { -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; touch-action: none; -webkit-tap-highlight-color: transparent; }
.rd-ptt:focus-visible, .rd-btn:focus-visible, .rd-ch:focus-visible { outline: 3px solid ${C.gold}; outline-offset: 3px; }
.rd-ring { animation: rd-ring 1.2s ease-out infinite; }
@keyframes rd-ring { from { transform: scale(1); opacity: .55; } to { transform: scale(1.35); opacity: 0; } }
.rd-bar { animation: rd-bar .9s ease-in-out infinite; transform-origin: bottom; }
@keyframes rd-bar { 0%,100% { transform: scaleY(.35); } 50% { transform: scaleY(1); } }
@media (prefers-reduced-motion: reduce) { .rd-ring, .rd-bar { animation: none; } }
`;

const panel: React.CSSProperties = { background: C.surface, border: `1px solid ${C.border}`, borderRadius: 14 };
const speaking: React.CSSProperties = { display: "flex", alignItems: "center", gap: 10, padding: "10px 12px", borderRadius: 10, background: C.redBg };
const small: React.CSSProperties = { fontSize: 12, fontWeight: 700, color: C.textMuted, textTransform: "uppercase", letterSpacing: "0.08em", margin: 0 };

function initials(n: string) { return n.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]!.toUpperCase()).join("") || "?"; }

function Avatar({ name, size = 36, live }: { name: string; size?: number; live?: boolean }) {
  return (
    <span aria-hidden style={{ width: size, height: size, borderRadius: 99, flexShrink: 0, display: "inline-flex", alignItems: "center", justifyContent: "center",
      fontSize: size * 0.38, fontWeight: 800, color: live ? "#fff" : C.goldText, background: live ? C.red : C.goldBg, boxShadow: live ? `0 0 0 3px ${C.redBg}` : "none" }}>
      {initials(name)}
    </span>
  );
}

function Bars({ color = C.red }: { color?: string }) {
  return (
    <span aria-hidden style={{ display: "inline-flex", alignItems: "flex-end", gap: 2, height: 14 }}>
      {[0, 0.15, 0.3, 0.1].map((d, i) => <span key={i} className="rd-bar" style={{ width: 3, height: 14, borderRadius: 2, background: color, animationDelay: `${d}s` }} />)}
    </span>
  );
}

function StatusPill() {
  const r = useRadio()!;
  const [txt, fg, bg, Icon] = r.status === "connected" ? ["Connected", C.green, C.greenBg, Wifi]
    : r.status === "connecting" ? ["Connecting…", C.orange, C.orangeBg, Wifi]
    : r.status === "reconnecting" ? ["Reconnecting…", C.orange, C.orangeBg, Wifi]
    : r.status === "offline" ? ["Offline", C.red, C.redBg, WifiOff]
    : ["Not joined", C.textSub, C.bg, WifiOff];
  return (
    <span role="status" style={{ display: "inline-flex", alignItems: "center", gap: 5, padding: "4px 10px", borderRadius: 99, fontSize: 12, fontWeight: 700, color: fg, background: bg }}>
      <Icon size={13} aria-hidden /> {txt}
    </span>
  );
}

// ── Push-to-talk button ──────────────────────────────────────────────────────
function PttButton() {
  const r = useRadio()!;
  const ch = r.channel!;
  const held = useRef(false);
  const offline = r.status !== "connected";
  const unavailable = offline || ch.access !== "talk" || r.mic === "denied" || r.mic === "missing";
  const busy = !!r.talker && r.ptt === "idle";
  const tx = r.ptt === "transmitting", asking = r.ptt === "requesting";
  const rec = r.ptt === "recording", sendingMsg = r.ptt === "sending";

  const down = (e: React.PointerEvent | React.KeyboardEvent) => {
    if ("button" in e && e.button !== 0) return;
    e.preventDefault();
    if ("pointerId" in e) (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    if (held.current) return;
    held.current = true;
    r.pttDown();
  };
  const up = () => { if (!held.current) return; held.current = false; r.pttUp(); };

  // let go if the app is hidden mid-transmission (phone locked, call came in)
  useEffect(() => {
    const h = () => { if (document.hidden) up(); };
    document.addEventListener("visibilitychange", h);
    return () => document.removeEventListener("visibilitychange", h);
  });

  const label = offline ? "Offline" : ch.access !== "talk" ? "Listen only" : r.mic === "denied" ? "Mic blocked" : r.mic === "missing" ? "No mic"
    : tx ? "Talking — release to stop" : rec ? "Recording — release to send" : sendingMsg ? "Playing your message" : asking ? "Getting channel…" : "Hold to talk";
  const live = tx || rec || sendingMsg;
  const bg = unavailable ? "#CBD5E1" : tx || sendingMsg ? C.red : rec ? C.orange : `linear-gradient(145deg,${C.navy},${C.navy2})`;

  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 12, padding: "8px 0 4px" }}>
      <div style={{ position: "relative", width: 176, height: 176 }}>
        {live && <span aria-hidden className="rd-ring" style={{ position: "absolute", inset: 0, borderRadius: 99, background: rec ? C.orange : C.red }} />}
        <button type="button" className="rd-ptt" disabled={unavailable}
          aria-label={label} aria-pressed={tx || rec}
          onPointerDown={down} onPointerUp={up} onPointerCancel={up} onLostPointerCapture={up}
          onKeyDown={e => { if ((e.key === " " || e.key === "Enter") && !e.repeat) down(e); }}
          onKeyUp={e => { if (e.key === " " || e.key === "Enter") up(); }}
          onContextMenu={e => e.preventDefault()}
          style={{ position: "relative", width: 176, height: 176, borderRadius: 99, border: `6px solid ${tx || sendingMsg ? "#FCA5A5" : rec ? "#FCD34D" : unavailable ? "#E2E8F0" : C.gold}`,
            background: bg, color: "#fff", cursor: unavailable ? "not-allowed" : "pointer", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 6,
            boxShadow: live ? "0 12px 40px -8px rgba(220,38,38,0.6)" : "0 12px 32px -12px rgba(15,23,42,0.55)", transform: tx || rec ? "scale(0.97)" : "none", transition: "transform .1s, background .15s" }}>
          {unavailable && r.mic !== "unknown" && r.mic !== "granted" ? <MicOff size={46} /> : <Mic size={46} />}
          <span style={{ fontSize: 13, fontWeight: 800, letterSpacing: "0.02em", padding: "0 18px", textAlign: "center", lineHeight: 1.25 }}>{tx ? "TALKING" : rec ? "RECORDING" : sendingMsg ? "SENDING" : unavailable ? label : "PUSH"}</span>
        </button>
      </div>
      <p style={{ margin: 0, fontSize: 13, color: tx || sendingMsg ? C.red : rec ? "#92400E" : C.textSub, fontWeight: live ? 700 : 500, textAlign: "center", minHeight: 18, lineHeight: 1.45 }} aria-live="polite">
        {tx ? "You're on air. Release to stop."
          : rec ? `Recording. It plays after ${r.waitingFor ?? "the current talker"} finishes.`
          : sendingMsg ? "Your recorded message is playing to the channel."
          : ch.access !== "talk" ? "You can listen on this channel."
          : unavailable ? label
          : busy ? `${r.talker} is talking. Hold to record; it plays after them.`
          : "Hold the button, wait for the beep, then speak."}
      </p>
      {r.queued > 0 && !sendingMsg && (
        <p style={{ margin: 0, fontSize: 12.5, fontWeight: 600, color: C.goldText, display: "flex", alignItems: "center", gap: 5 }}>
          <Clock size={13} /> {r.queued === 1 ? "Your message is waiting its turn" : `${r.queued} of your messages are waiting their turn`}
        </p>
      )}
    </div>
  );
}

// ── Main screen ──────────────────────────────────────────────────────────────
export default function RadioConsole({ title = true }: { title?: boolean }) {
  const r = useRadio();
  if (!r) return null;
  const s = r.session;

  if (r.loadError && !s) return <Msg icon={<WifiOff size={18} />} text={r.loadError} />;
  if (!s) return <p style={{ fontSize: 14, color: C.textMuted }}>Loading walkie-talkie…</p>;
  if (!s.configured) return <Msg icon={<AlertTriangle size={18} />} text="The walkie-talkie server isn't set up yet. The admin needs to add the LiveKit keys on the server." />;
  if (!s.available) return <Msg icon={<RadioIcon size={18} />} text={s.reason ?? "Walkie-talkie isn't available for you."} />;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <style>{CSS}</style>
      {title && (
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
          <h1 style={{ fontSize: 22, fontWeight: 800, color: C.text, margin: 0, display: "flex", alignItems: "center", gap: 8 }}><RadioIcon size={22} color={C.gold} /> Walkie-Talkie</h1>
          <StatusPill />
        </div>
      )}

      {r.notice && (
        <div role="alert" style={{ display: "flex", gap: 10, alignItems: "flex-start", padding: "10px 12px", borderRadius: 10, background: C.orangeBg, color: "#92400E", fontSize: 13, lineHeight: 1.45 }}>
          <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 1 }} /><span style={{ flex: 1 }}>{r.notice}</span>
          <button className="rd-btn" onClick={r.clearNotice} aria-label="Dismiss" style={{ border: "none", background: "none", color: "inherit", cursor: "pointer", padding: 0, display: "flex" }}><X size={15} /></button>
        </div>
      )}
      {r.audioBlocked && r.channel && (
        <button className="rd-btn" onClick={r.resumeAudio} style={{ padding: 12, borderRadius: 10, border: "none", background: C.navy, color: "#fff", fontSize: 14, fontWeight: 700, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}>
          <Volume2 size={17} /> Tap to turn on sound
        </button>
      )}

      {r.channel ? <Joined /> : (
        <section aria-label="Channels" style={{ ...panel, overflow: "hidden" }}>
          {/* admins pick any channel; everyone else only sees the one the admin assigned them */}
          <p style={{ ...small, padding: "12px 14px 8px" }}>{s.me.kind === "super" ? "Choose a channel" : s.channels.length > 1 ? "Your channels" : "Your channel"}</p>
          {s.channels.length === 0 && <p style={{ margin: 0, padding: "4px 14px 14px", fontSize: 13.5, color: C.textMuted }}>You haven&apos;t been given a channel yet. The admin assigns it.</p>}
          {s.channels.map((c, i) => <ChannelRow key={c.id} c={c} first={i === 0} />)}
        </section>
      )}

      <p style={{ fontSize: 12, color: C.textMuted, margin: 0, lineHeight: 1.6 }}>
        <Ear size={12} style={{ verticalAlign: -2 }} /> Once you join, you keep hearing the channel on other screens of this app and, on Android and computers, with the app in the background.
        On iPhone, keep the app open on screen: iOS pauses sound when the screen locks or you switch apps.
      </p>
    </div>
  );
}

function Msg({ icon, text }: { icon: React.ReactNode; text: string }) {
  return <div role="status" style={{ ...panel, padding: 16, display: "flex", gap: 10, alignItems: "center", fontSize: 14, color: C.textSub, lineHeight: 1.5 }}><span style={{ color: C.gold, display: "flex" }}>{icon}</span>{text}</div>;
}

function ChannelRow({ c, first }: { c: Channel; first: boolean }) {
  const r = useRadio()!;
  const on = r.channel?.id === c.id;
  return (
    <button className="rd-ch" onClick={() => r.join(c.id)} aria-current={on ? "true" : undefined}
      style={{ display: "flex", alignItems: "center", gap: 12, width: "100%", textAlign: "left", padding: "12px 14px", border: "none", borderTop: first ? "none" : `1px solid ${C.border}`,
        background: on ? C.goldBg : "transparent", cursor: "pointer", font: "inherit" }}>
      <span aria-hidden style={{ width: 36, height: 36, borderRadius: 10, flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center", background: c.priority ? C.redBg : on ? C.surface : C.bg, color: c.priority ? C.red : C.goldText }}>
        {c.priority ? <Siren size={17} /> : <RadioIcon size={17} />}
      </span>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 14.5, fontWeight: 700, color: C.text }}>
          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.name}</span>
          {c.access === "listen" && <span style={{ fontSize: 10.5, fontWeight: 700, color: C.textSub, background: C.bg, border: `1px solid ${C.border}`, borderRadius: 99, padding: "0 7px", flexShrink: 0 }}>Listen only</span>}
        </span>
        <span style={{ display: "block", fontSize: 12, color: c.speaker ? C.red : C.textMuted, marginTop: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontWeight: c.speaker ? 600 : 400 }}>
          {c.speaker ? `${c.speaker} is talking` : c.description || " "}
        </span>
      </span>
    </button>
  );
}

function Joined() {
  const r = useRadio()!;
  const ch = r.channel!;
  const talker = r.peers.find(p => p.talking && !p.local);
  const me = r.peers.find(p => p.local);
  return (
    <>
      <section aria-label={`Channel ${ch.name}`} style={{ ...panel, padding: 16, display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <p style={{ margin: 0, fontSize: 18, fontWeight: 800, color: C.text, display: "flex", alignItems: "center", gap: 6 }}>
              {ch.priority && <Siren size={17} color={C.red} aria-label="Emergency channel" />}{ch.name}
            </p>
            {ch.description && <p style={{ margin: "2px 0 0", fontSize: 13, color: C.textSub }}>{ch.description}</p>}
          </div>
          <button className="rd-btn" onClick={() => r.setMuted(!r.muted)} aria-pressed={r.muted} aria-label={r.muted ? "Unmute incoming audio" : "Mute incoming audio"}
            style={{ width: 40, height: 40, borderRadius: 10, border: `1px solid ${r.muted ? "#FCA5A5" : C.border}`, background: r.muted ? C.redBg : C.surface, color: r.muted ? C.red : C.textSub, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
            {r.muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
          </button>
          <button className="rd-btn" onClick={r.leave} aria-label="Leave channel" title="Leave (choose another channel)"
            style={{ width: 40, height: 40, borderRadius: 10, border: `1px solid ${C.border}`, background: C.surface, color: C.textSub, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
            <LogOut size={17} />
          </button>
        </div>

        <div aria-live="polite">
          {(r.ptt === "transmitting" || r.ptt === "sending") && me ? (
            <div style={speaking}><Avatar name={me.name} live /><span style={{ flex: 1, fontSize: 14, fontWeight: 700, color: C.red }}>{r.ptt === "sending" ? "Your message is playing" : "You are talking"}</span><Bars /></div>
          ) : talker ? (
            <div style={speaking}><Avatar name={talker.name} live /><span style={{ flex: 1, minWidth: 0 }}>
              <span style={{ display: "block", fontSize: 15, fontWeight: 800, color: C.text }}>{talker.name}</span>
              <span style={{ display: "block", fontSize: 12, color: C.textSub }}>{[talker.role, talker.department].filter(Boolean).join(" · ") || "Talking"}</span>
            </span><Bars /></div>
          ) : r.status !== "connected" ? <p style={{ margin: 0, fontSize: 13, color: C.textMuted }}>Connecting…</p> : null}
        </div>

        <PttButton />
      </section>

    </>
  );
}

/** Small bar on other screens while joined: who's talking, mute, open, and hold-to-talk. */
export function RadioBar({ onOpen, bottom = 16 }: { onOpen: () => void; bottom?: number }) {
  const r = useRadio();
  if (!r?.channel) return null;
  const tx = r.ptt === "transmitting" || r.ptt === "sending", rec = r.ptt === "recording";
  const canTalk = r.channel.access === "talk" && r.status === "connected";
  return (
    <div role="region" aria-label="Walkie-talkie" style={{ position: "fixed", left: 12, right: 12, bottom, zIndex: 30, display: "flex", justifyContent: "center", pointerEvents: "none" }}>
      <style>{CSS}</style>
      <div style={{ pointerEvents: "auto", width: "100%", maxWidth: 420, display: "flex", alignItems: "center", gap: 10, padding: "8px 8px 8px 12px", borderRadius: 14,
        background: rec ? C.orange : r.talker || tx ? C.red : C.navy, color: "#fff", boxShadow: "0 10px 30px -8px rgba(15,23,42,0.5)" }}>
        <button className="rd-btn" onClick={onOpen} style={{ flex: 1, minWidth: 0, display: "flex", alignItems: "center", gap: 8, background: "none", border: "none", color: "inherit", cursor: "pointer", textAlign: "left", padding: 0, font: "inherit" }}>
          {r.talker || tx || rec ? <Bars color="#fff" /> : <RadioIcon size={16} color={C.gold} />}
          <span style={{ minWidth: 0 }}>
            <span style={{ display: "block", fontSize: 13, fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{rec ? "Recording your message" : tx ? (r.ptt === "sending" ? "Your message is playing" : "You are talking") : r.talker ? `${r.talker} is talking` : r.channel.name}</span>
            <span style={{ display: "block", fontSize: 11, opacity: 0.75 }}>{r.status !== "connected" ? "Reconnecting…" : rec ? `Plays after ${r.waitingFor ?? "the current talker"}` : r.queued ? "Your message is waiting its turn" : r.muted ? "Muted" : `Listening · ${r.channel.name}`}</span>
          </span>
        </button>
        <button className="rd-btn" onClick={() => r.setMuted(!r.muted)} aria-label={r.muted ? "Unmute" : "Mute"} aria-pressed={r.muted}
          style={{ width: 36, height: 36, borderRadius: 10, border: "none", background: "rgba(255,255,255,0.12)", color: "#fff", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
          {r.muted ? <VolumeX size={17} /> : <Volume2 size={17} />}
        </button>
        {canTalk && <MiniPtt />}
      </div>
    </div>
  );
}

function MiniPtt() {
  const r = useRadio()!;
  const held = useRef(false);
  const tx = r.ptt === "transmitting" || r.ptt === "recording";
  const up = () => { if (held.current) { held.current = false; r.pttUp(); } };
  return (
    <button type="button" className="rd-ptt rd-btn" aria-label="Hold to talk" aria-pressed={tx}
      onPointerDown={e => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); if (!held.current) { held.current = true; r.pttDown(); } }}
      onPointerUp={up} onPointerCancel={up} onLostPointerCapture={up} onContextMenu={e => e.preventDefault()}
      style={{ width: 44, height: 44, borderRadius: 99, border: `2px solid ${tx ? "#fff" : C.gold}`, background: tx ? "#fff" : "rgba(255,255,255,0.08)", color: tx ? C.red : "#fff", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
      <Mic size={19} />
    </button>
  );
}
