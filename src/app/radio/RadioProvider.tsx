"use client";
// Walkie-talkie connection, kept above the page so it survives tab / page changes inside the app.
// Voice: LiveKit (WebRTC). Push-to-talk: server floor lock (one talker per channel), mic published only while held.
// Pressed while someone else talks: the message is recorded on the phone and plays to the channel when its turn comes
// (server keeps the line, first come first served), so nobody is cut off and nothing is lost.
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { Room, RoomEvent, Track, DisconnectReason, ConnectionState, AudioPresets, type RemoteParticipant, type Participant } from "livekit-client";

export type Channel = { id: number; name: string; description: string | null; priority: boolean; access: "talk" | "listen"; online: number; speaker: string | null };
type Session = {
  configured: boolean; url: string; available: boolean; reason: string | null;
  me: { name: string; role: string; kind: "super" | "leader" | "volunteer"; identity: string };
  channels: Channel[];
};
export type Peer = { identity: string; name: string; role: string; department: string | null; talking: boolean; local: boolean };
export type Status = "idle" | "connecting" | "connected" | "reconnecting" | "offline";
export type Ptt = "idle" | "requesting" | "transmitting" | "recording" | "sending";
export type Mic = "unknown" | "granted" | "denied" | "missing";

type Radio = {
  as: "app" | "staff";
  session: Session | null; loadError: string | null;
  channel: Channel | null; status: Status; peers: Peer[];
  talker: string | null;   // name of whoever is talking now (not me)
  ptt: Ptt; mic: Mic; muted: boolean; notice: string | null; audioBlocked: boolean;
  queued: number;          // my recorded messages still waiting to play
  waitingFor: string | null; // who I'm recording behind
  join: (id: number) => Promise<void>; leave: () => void;
  pttDown: () => void; pttUp: () => void;
  setMuted: (m: boolean) => void; clearNotice: () => void; resumeAudio: () => void; refresh: () => void;
};

const Ctx = createContext<Radio | null>(null);
export const useRadio = () => useContext(Ctx);

// 10 s of silence (8 kHz, 8-bit), looped while connected: keeps the phone's audio session — and so the app — alive in the background.
// Must be ≥ 5 s: Android Chrome treats shorter clips as sound effects (no media notification), then pauses the minimized app.
function silentWav() {
  const n = 8000 * 10, b = new DataView(new ArrayBuffer(44 + n));
  const str = (o: number, t: string) => [...t].forEach((c, i) => b.setUint8(o + i, c.charCodeAt(0)));
  str(0, "RIFF"); b.setUint32(4, 36 + n, true); str(8, "WAVE"); str(12, "fmt ");
  b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true); b.setUint32(24, 8000, true); b.setUint32(28, 8000, true);
  b.setUint16(32, 1, true); b.setUint16(34, 8, true); str(36, "data"); b.setUint32(40, n, true);
  for (let i = 0; i < n; i++) b.setUint8(44 + i, 128); // 128 = silence for 8-bit PCM
  return URL.createObjectURL(new Blob([b.buffer], { type: "audio/wav" }));
}

// Short radio chirps from Web Audio — no files to load
let actx: AudioContext | null = null;
function chirp(kind: "start" | "end" | "busy") {
  try {
    actx ??= new AudioContext();
    if (actx.state === "suspended") actx.resume();
    const notes = kind === "start" ? [880, 1320] : kind === "end" ? [1320, 880] : [440, 440, 440];
    notes.forEach((f, i) => {
      const o = actx!.createOscillator(), g = actx!.createGain(), t = actx!.currentTime + i * 0.09;
      o.frequency.value = f; o.type = "sine";
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.18, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.08);
      o.connect(g).connect(actx!.destination); o.start(t); o.stop(t + 0.09);
    });
  } catch { /* no audio output: chirps are a nicety */ }
}

const micBlocked = (as: "app" | "staff") => as === "app"
  ? "Your phone blocked the microphone. In the app: Profile → App permissions → Allow."
  : "Your browser blocked the microphone. Click the icon left of the address bar → Microphone → Allow, then try again.";

function meta(p: Participant) {
  try { return JSON.parse(p.metadata || "{}") as { role?: string; department?: string | null }; } catch { return {}; }
}
const isTalking = (p: Participant) => { const pub = p.getTrackPublication(Track.Source.Microphone); return !!pub && !pub.isMuted; };

export default function RadioProvider({ as, children }: { as: "app" | "staff"; children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [channelId, setChannelId] = useState<number | null>(null);
  const [status, setStatus] = useState<Status>("idle");
  const [peers, setPeers] = useState<Peer[]>([]);
  const [ptt, setPtt] = useState<Ptt>("idle");
  const [mic, setMic] = useState<Mic>("unknown");
  const [muted, setMutedState] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [queued, setQueued] = useState(0);
  const [waitingFor, setWaitingFor] = useState<string | null>(null);

  const room = useRef<Room | null>(null);
  const wanted = useRef<number | null>(null);      // channel we should be in (drives auto-rejoin)
  const retry = useRef<{ n: number; t?: ReturnType<typeof setTimeout> }>({ n: 0 });
  const keepAlive = useRef<HTMLAudioElement | null>(null);
  const renew = useRef<ReturnType<typeof setInterval> | undefined>(undefined);
  const releaseAsked = useRef(false);               // PTT let go while the floor / mic were still being acquired
  const lastTalker = useRef<string | null>(null);
  const lastNotified = useRef<Record<number, number>>({});
  const mutedRef = useRef(false);
  const recorder = useRef<MediaRecorder | null>(null);
  const outbox = useRef<Blob[]>([]);                 // recorded messages, oldest first
  const sending = useRef(false);
  const sessionRef = useRef<Session | null>(null);
  sessionRef.current = session;

  const q = `as=${as}`;
  const channel = session?.channels.find(c => c.id === channelId) ?? null;

  // ── Session (channels, access) ─────────────────────────────────────────────
  const refresh = useCallback(async () => {
    const r = await fetch(`/api/radio/session?${q}`, { cache: "no-store" }).catch(() => null);
    if (!r) { setLoadError("Can't reach the server. Check your connection."); return; }
    if (!r.ok) { setLoadError(r.status === 401 ? "Your session has ended. Sign in again." : "Walkie-talkie is unavailable right now."); return; }
    const s: Session = await r.json();
    setLoadError(null); setSession(s);
    // lost access while connected (role turned off, channel archived or restricted) → leave
    const cur = wanted.current;
    if (cur && !s.channels.some(c => c.id === cur)) {
      const name = sessionRef.current?.channels.find(c => c.id === cur)?.name ?? "this channel";
      hangUp();
      setNotice(s.available ? `You no longer have access to ${name}.` : (s.reason ?? "Walkie-talkie was turned off."));
    }
  }, [q]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch-and-poll; state is set after the await
    refresh();
    const id = setInterval(refresh, 15_000);
    return () => clearInterval(id);
  }, [refresh]);

  // ── Room helpers ───────────────────────────────────────────────────────────
  const syncPeers = useCallback(() => {
    const r = room.current;
    if (!r) { setPeers([]); return; }
    const list: Peer[] = [r.localParticipant, ...r.remoteParticipants.values()].map(p => {
      const m = meta(p);
      return { identity: p.identity, name: p.name || p.identity, role: m.role ?? "", department: m.department ?? null, talking: isTalking(p), local: p === r.localParticipant };
    });
    setPeers(list);
    const talker = list.find(p => p.talking && !p.local)?.name ?? null;
    if (talker !== lastTalker.current) {
      if (!mutedRef.current) chirp(talker ? "start" : "end");
      if (talker) notify(talker);
      lastTalker.current = talker;
      mediaSession(talker);
    }
  }, []);  

  function notify(talker: string) {
    const ch = sessionRef.current?.channels.find(c => c.id === wanted.current);
    if (!ch || !document.hidden || typeof Notification === "undefined" || Notification.permission !== "granted") return;
    const now = Date.now();
    if (!ch.priority && now - (lastNotified.current[ch.id] ?? 0) < 30_000) return; // one per 30 s per channel, emergencies always
    lastNotified.current[ch.id] = now;
    navigator.serviceWorker?.getRegistration("/radio-sw.js").then(reg => reg?.showNotification(`${talker} · ${ch.name}`, {
      body: ch.priority ? "Emergency channel" : "Talking on the walkie-talkie", tag: `radio-${ch.id}`, silent: true, icon: "/apple-icon",
    })).catch(() => {});
  }

  function mediaSession(talker: string | null) {
    if (!("mediaSession" in navigator)) return;
    const ch = sessionRef.current?.channels.find(c => c.id === wanted.current);
    if (!ch) { navigator.mediaSession.metadata = null; navigator.mediaSession.playbackState = "none"; return; }
    navigator.mediaSession.metadata = new MediaMetadata({ title: talker ? `${talker} is talking` : `Listening · ${ch.name}`, artist: ch.name, album: "Walkie-Talkie" });
    navigator.mediaSession.playbackState = mutedRef.current ? "paused" : "playing";
  }

  function applyVolume(r: Room | null = room.current) {
    r?.remoteParticipants.forEach((p: RemoteParticipant) => p.setVolume(mutedRef.current ? 0 : 1));
  }

  function stopTalking() {
    clearInterval(renew.current); renew.current = undefined;
    const r = room.current;
    const pub = r?.localParticipant.getTrackPublication(Track.Source.Microphone);
    // unpublish (not just mute): frees the mic, so phones drop the "recording" audio mode and play at full volume
    if (r && pub?.track) r.localParticipant.unpublishTrack(pub.track, true).catch(() => {});
    setPtt(p => { if (p === "transmitting") chirp("end"); return "idle"; });
    if (wanted.current) fetch(`/api/radio/floor?${q}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ channelId: wanted.current, action: "release" }), keepalive: true }).catch(() => {});
  }

  function hangUp() {
    wanted.current = null;
    outbox.current = []; setQueued(0);
    if (recorder.current?.state === "recording") { recorder.current.ondataavailable = null; recorder.current.stop(); }
    clearTimeout(retry.current.t);
    stopTalking();
    const r = room.current; room.current = null;
    r?.disconnect();
    document.querySelectorAll("audio[data-radio]").forEach(el => el.remove());
    keepAlive.current?.pause();
    setChannelId(null); setStatus("idle"); setPeers([]); lastTalker.current = null; mediaSession(null);
  }

  const connect = useCallback(async (id: number) => {
    clearTimeout(retry.current.t);
    setStatus(room.current ? "reconnecting" : "connecting");
    const res = await fetch(`/api/radio/token?${q}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ channelId: id }) }).catch(() => null);
    if (wanted.current !== id) return;
    if (!res) return scheduleRetry(id, "No connection. Retrying…");
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (res.status >= 500) return scheduleRetry(id, data.error ?? "Server unavailable. Retrying…");
      hangUp(); setNotice(data.error ?? "Can't join this channel."); refresh(); return;
    }

    actx ??= new AudioContext();
    const r = new Room({
      adaptiveStream: false, dynacast: false, disconnectOnPageLeave: true,
      // voices play through our already-running AudioContext (unlocked in the join tap, kept alive by the silent loop):
      // Android won't START a new <audio> element while the app is minimized, and every press is a new track
      webAudioMix: { audioContext: actx },
      audioCaptureDefaults: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      publishDefaults: { dtx: true, red: true, audioPreset: AudioPresets.speech },
    });
    const sync = () => syncPeers();
    r.on(RoomEvent.ParticipantConnected, sync).on(RoomEvent.ParticipantDisconnected, sync)
      .on(RoomEvent.TrackPublished, sync).on(RoomEvent.TrackUnpublished, sync)
      .on(RoomEvent.TrackMuted, sync).on(RoomEvent.TrackUnmuted, sync)
      .on(RoomEvent.LocalTrackPublished, sync).on(RoomEvent.LocalTrackUnpublished, sync)
      // livekit-client doesn't play remote audio by itself: each track needs an <audio> element
      .on(RoomEvent.TrackSubscribed, (track, _pub, p) => {
        if (track.kind === Track.Kind.Audio) { const el = track.attach(); el.dataset.radio = "1"; document.body.appendChild(el); (p as RemoteParticipant).setVolume(mutedRef.current ? 0 : 1); }
        sync();
      })
      .on(RoomEvent.TrackUnsubscribed, track => { track.detach().forEach(el => el.remove()); sync(); })
      .on(RoomEvent.AudioPlaybackStatusChanged, () => setAudioBlocked(!r.canPlaybackAudio))
      .on(RoomEvent.Reconnecting, () => setStatus("reconnecting"))
      .on(RoomEvent.Reconnected, () => { setStatus("connected"); sync(); })
      .on(RoomEvent.ParticipantPermissionsChanged, () => { if (!r.localParticipant.permissions?.canPublish) stopTalking(); refresh(); })
      .on(RoomEvent.Disconnected, reason => {
        if (room.current !== r) return; // replaced or left on purpose
        room.current = null; stopTalking(); setPeers([]);
        const why = reason === DisconnectReason.PARTICIPANT_REMOVED ? "You were removed from this channel. Your access changed."
          : reason === DisconnectReason.ROOM_DELETED ? "This channel was closed."
          : reason === DisconnectReason.DUPLICATE_IDENTITY ? "You joined this channel on another device or tab."
          : null;
        if (why || reason === DisconnectReason.CLIENT_INITIATED) { wanted.current = null; setChannelId(null); setStatus("idle"); keepAlive.current?.pause(); if (why) setNotice(why); refresh(); return; }
        scheduleRetry(id, "Connection lost. Reconnecting…");
      });

    try {
      await r.connect(data.url, data.token, { autoSubscribe: true });
    } catch {
      return scheduleRetry(id, "Can't reach the walkie-talkie server. Retrying…");
    }
    if (wanted.current !== id) { r.disconnect(); return; }
    room.current?.disconnect();
    room.current = r;
    retry.current.n = 0;
    setStatus("connected"); setNotice(null);
    await r.startAudio().catch(() => {});
    setAudioBlocked(!r.canPlaybackAudio);
    applyVolume(r);
    syncPeers();
    mediaSession(null); mediaSession(lastTalker.current);
  }, [q, refresh, syncPeers]); // eslint-disable-line react-hooks/exhaustive-deps

  function scheduleRetry(id: number, msg: string) {
    if (wanted.current !== id) return;
    setStatus("offline"); setNotice(msg);
    const wait = Math.min(30_000, 2000 * 2 ** retry.current.n++);
    retry.current.t = setTimeout(() => { if (wanted.current === id) connect(id); }, wait);
  }

  // ── Public actions ─────────────────────────────────────────────────────────
  const join = useCallback(async (id: number) => {
    if (wanted.current === id && room.current) return;
    if (room.current) { stopTalking(); const old = room.current; room.current = null; old.disconnect(); }
    wanted.current = id; retry.current.n = 0;
    setChannelId(id); setNotice(null); setPeers([]); lastTalker.current = null;
    // this runs inside the tap: the only moment phones allow starting audio and asking for notifications
    keepAlive.current ??= Object.assign(new Audio(silentWav()), { loop: true });
    keepAlive.current.play().catch(() => {});
    actx ??= new AudioContext(); actx.resume().catch(() => {});
    if (typeof Notification !== "undefined" && Notification.permission === "default") Notification.requestPermission().catch(() => {});
    await connect(id);
  }, [connect]); // eslint-disable-line react-hooks/exhaustive-deps

  const leave = useCallback(() => { hangUp(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Queue: record now, play when it's my turn ─────────────────────────────
  const floor = (id: number, action: "take" | "queue") => fetch(`/api/radio/floor?${q}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ channelId: id, action }) });

  async function record(behind: string) {
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      setMic("granted");
    } catch (e) {
      const name = (e as Error).name;
      setMic(name === "NotAllowedError" ? "denied" : name === "NotFoundError" ? "missing" : "unknown");
      setPtt("idle"); setNotice(name === "NotAllowedError" ? micBlocked(as) : "Couldn't start the microphone."); return;
    }
    if (releaseAsked.current) { stream.getTracks().forEach(t => t.stop()); setPtt("idle"); return; } // just a tap
    const rec = new MediaRecorder(stream), chunks: Blob[] = [], started = Date.now();
    recorder.current = rec;
    rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
    rec.onstop = () => {
      stream.getTracks().forEach(t => t.stop());
      recorder.current = null; setPtt(p => p === "recording" ? "idle" : p); setWaitingFor(null);
      if (Date.now() - started < 600 || !chunks.length) return; // too short to be a message
      outbox.current.push(new Blob(chunks, { type: rec.mimeType })); setQueued(outbox.current.length);
      sendQueued();
    };
    rec.start();
    setPtt("recording"); setWaitingFor(behind); setNotice(null); chirp("start");
    setTimeout(() => { if (rec.state === "recording") rec.stop(); }, 30_000); // one message: 30 s max
  }

  async function sendQueued() {
    if (sending.current) return;
    sending.current = true;
    const id = wanted.current;
    try {
      while (outbox.current.length && wanted.current === id && id) {
        // wait in line: the server grants channels in the order messages were recorded
        const gaveUp = Date.now() + 120_000;
        let ok = false;
        while (wanted.current === id && Date.now() < gaveUp) {
          const res = await floor(id, "queue").catch(() => null);
          if (res?.ok) { ok = true; break; }
          if (res?.status === 403) break;
          await new Promise(r => setTimeout(r, 1000));
        }
        const r = room.current;
        if (!ok || !r || wanted.current !== id) { if (wanted.current === id) setNotice("Couldn't send your recorded message. The channel stayed busy."); outbox.current = []; break; }
        setPtt(p => p === "recording" ? p : "sending");
        // play the recording into the channel as my microphone, so listeners see my name as the speaker
        actx ??= new AudioContext(); await actx.resume().catch(() => {});
        const buf = await actx.decodeAudioData(await outbox.current[0].arrayBuffer());
        const src = actx.createBufferSource(), dest = actx.createMediaStreamDestination();
        src.buffer = buf; src.connect(dest);
        const track = dest.stream.getAudioTracks()[0];
        const keep = setInterval(() => { floor(id, "take").catch(() => {}); }, 5000);
        try {
          await r.localParticipant.publishTrack(track, { source: Track.Source.Microphone, dtx: false });
          await new Promise<void>(done => { src.onended = () => done(); src.start(); setTimeout(done, buf.duration * 1000 + 1500); });
        } finally {
          clearInterval(keep);
          await r.localParticipant.unpublishTrack(track, true).catch(() => {});
          fetch(`/api/radio/floor?${q}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ channelId: id, action: "release" }), keepalive: true }).catch(() => {});
        }
        outbox.current.shift(); setQueued(outbox.current.length);
      }
    } catch {
      setNotice("Couldn't play your recorded message."); outbox.current = [];
    } finally {
      sending.current = false; setQueued(outbox.current.length);
      setPtt(p => p === "sending" ? "idle" : p);
    }
  }

  const pttDown = useCallback(async () => {
    const r = room.current, id = wanted.current;
    const ch = sessionRef.current?.channels.find(c => c.id === id);
    if (!r || !id || !ch) return;
    if (ch.access !== "talk") { setNotice("You can listen on this channel but not talk."); return; }
    if (!navigator.mediaDevices?.getUserMedia) { setNotice("The microphone only works on the app's https:// link. Open it from your WhatsApp message."); return; }
    if (mic === "missing") { setNotice("No microphone found on this device."); return; }
    if (recorder.current) return; // "denied" is still tried: the browser's answer can be stale, and a press is the real test
    releaseAsked.current = false;
    // my earlier messages are still waiting: this one joins the line behind them
    if (sending.current) { setPtt("recording"); return record(lastTalker.current ?? "your earlier message"); }
    setPtt("requesting");
    const res = await floor(id, "take").catch(() => null);
    const d = await res?.json().catch(() => ({}));
    if (!res?.ok) {
      if (res?.status === 409) { setPtt("recording"); return record(d?.holder ?? "the current talker"); } // busy: record, play after them
      setPtt("idle"); chirp("busy");
      setNotice(d?.error ?? "Couldn't get the channel. Try again.");
      return;
    }
    if (releaseAsked.current || room.current !== r) { stopTalking(); return; }
    try {
      await r.localParticipant.setMicrophoneEnabled(true);
      setMic("granted");
    } catch (e) {
      const name = (e as Error).name;
      setMic(name === "NotAllowedError" || name === "SecurityError" ? "denied" : name === "NotFoundError" ? "missing" : "unknown");
      setNotice(name === "NotAllowedError" ? micBlocked(as) : name === "NotFoundError" ? "No microphone found on this device." : "Couldn't start the microphone.");
      stopTalking(); return;
    }
    if (releaseAsked.current) { stopTalking(); return; }
    setPtt("transmitting"); setNotice(null);
    chirp("start"); // "go ahead" cue: speak after the beep
    renew.current = setInterval(() => {
      fetch(`/api/radio/floor?${q}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ channelId: id, action: "take" }) })
        .then(r2 => { if (r2.status === 409 || r2.status === 403) stopTalking(); }).catch(() => {});
    }, 5000);
  }, [mic, q]); // eslint-disable-line react-hooks/exhaustive-deps

  const pttUp = useCallback(() => {
    releaseAsked.current = true;
    if (recorder.current?.state === "recording") { recorder.current.stop(); return; }
    if (ptt === "recording" || ptt === "sending") return; // mic still starting for a recording, or a queued message playing
    if (ptt !== "idle" || renew.current) stopTalking();
  }, [ptt]); // eslint-disable-line react-hooks/exhaustive-deps

  const setMuted = useCallback((m: boolean) => { mutedRef.current = m; setMutedState(m); applyVolume(); mediaSession(lastTalker.current); }, []);  
  const resumeAudio = useCallback(() => { room.current?.startAudio().then(() => setAudioBlocked(false)).catch(() => {}); keepAlive.current?.play().catch(() => {}); }, []);

  // ── Page lifecycle ─────────────────────────────────────────────────────────
  useEffect(() => {
    // notifications need a service worker on Android; it only shows them and focuses the app on tap
    navigator.serviceWorker?.register("/radio-sw.js").catch(() => {});
    if ("mediaSession" in navigator) {
      navigator.mediaSession.setActionHandler("pause", () => setMuted(true));
      navigator.mediaSession.setActionHandler("play", () => setMuted(false));
      navigator.mediaSession.setActionHandler("stop", () => hangUp());
    }
    const back = () => {
      if (document.visibilityState !== "visible") return;
      refresh();
      room.current?.startAudio().catch(() => {});
      if (wanted.current && !room.current) connect(wanted.current); // phone woke up after the connection died
    };
    const online = () => { if (wanted.current && !room.current) { retry.current.n = 0; connect(wanted.current); } };
    document.addEventListener("visibilitychange", back);
    window.addEventListener("online", online);
    navigator.permissions?.query({ name: "microphone" as PermissionName }).then(p => {
      const set = () => setMic(p.state === "granted" ? "granted" : p.state === "denied" ? "denied" : "unknown");
      set(); p.onchange = set;
    }).catch(() => {});
    return () => {
      document.removeEventListener("visibilitychange", back);
      window.removeEventListener("online", online);
      hangUp();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const talker = peers.find(p => p.talking && !p.local)?.name ?? null;
  const value: Radio = {
    as, session, loadError, channel, status: status === "connected" && room.current?.state !== ConnectionState.Connected ? "reconnecting" : status,
    peers, talker, ptt, mic, muted, notice, audioBlocked, queued, waitingFor,
    join, leave, pttDown, pttUp, setMuted, clearNotice: () => setNotice(null), resumeAudio, refresh,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
