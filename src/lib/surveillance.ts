// Surveillance rules shared by API, UI and the self-check. No imports: client-safe.
// Check: npx jiti scripts/check-surveillance.ts

export const ZONE_TYPES = ["gate", "exit", "stage", "food", "parking", "medical", "other"] as const;
export type ZoneType = (typeof ZONE_TYPES)[number];
export const ZONE_TYPE_LABEL: Record<ZoneType, string> = {
  gate: "Entry Gate", exit: "Exit", stage: "Stage", food: "Food Court", parking: "Parking", medical: "Medical", other: "Other",
};

export type Level = "green" | "amber" | "red";
const RANK: Record<Level, number> = { green: 0, amber: 1, red: 2 };

/** Raise only after the level has held this long; clear this many % points below the threshold (no flicker). */
export const HOLD_MS = 30_000;
export const HYSTERESIS = 5;
/** A count older than this is never shown as current. */
export const STALE_MS = 15_000;
/** A camera / edge box silent this long raises an offline alarm. */
export const OFFLINE_MS = 60_000;

export const pctOf = (inside: number | null, capacity: number) => (inside == null || capacity <= 0 ? null : Math.round((inside / capacity) * 100));

/** Level for a %, sticky around the thresholds: an amber zone stays amber until it drops HYSTERESIS below amber. */
export function levelFor(pct: number | null, amberPct: number, redPct: number, current: Level = "green"): Level {
  if (pct == null) return "green";
  const red = pct >= redPct || (current === "red" && pct >= redPct - HYSTERESIS);
  if (red) return "red";
  const amber = pct >= amberPct || (RANK[current] >= 1 && pct >= amberPct - HYSTERESIS);
  return amber ? "amber" : "green";
}

export type ZoneLevelState = { level: Level; pendingLevel: Level | null; pendingSince: number | null };

/**
 * One step of the zone state machine. Going up waits HOLD_MS (the new level must hold);
 * going down is immediate. `raised` = the level just went up (alarm), `lowered` = just went down.
 */
export function stepLevel(s: ZoneLevelState, pct: number | null, amberPct: number, redPct: number, now: number) {
  const target = levelFor(pct, amberPct, redPct, s.level);
  if (RANK[target] < RANK[s.level]) return { level: target, pendingLevel: null, pendingSince: null, raised: false, lowered: true };
  if (target === s.level) return { level: s.level, pendingLevel: null, pendingSince: null, raised: false, lowered: false };
  // going up: start or keep the hold timer (a jump amber→red mid-hold keeps the original start)
  const since = s.pendingLevel && RANK[s.pendingLevel] > RANK[s.level] && s.pendingSince != null ? s.pendingSince : now;
  if (now - since >= HOLD_MS) return { level: target, pendingLevel: null, pendingSince: null, raised: true, lowered: false };
  return { level: s.level, pendingLevel: target, pendingSince: since, raised: false, lowered: false };
}

/** Rate (people per minute) from the oldest and newest sample, and minutes until capacity at that rate. */
export function trend(samples: Array<{ at: number; inside: number }>, capacity: number) {
  if (samples.length < 2) return { perMin: 0, fullInMin: null as number | null };
  const a = samples[0], b = samples[samples.length - 1];
  const mins = (b.at - a.at) / 60_000;
  if (mins <= 0) return { perMin: 0, fullInMin: null };
  const perMin = (b.inside - a.inside) / mins;
  const fullInMin = perMin > 0 && capacity > b.inside ? Math.round((capacity - b.inside) / perMin) : null;
  return { perMin: Math.round(perMin * 10) / 10, fullInMin };
}

export type Staffing = { normal: number; amber: number; red: number };
export const needFor = (s: Staffing, level: Level) => (level === "red" ? s.red : level === "amber" ? s.amber : s.normal);

export type SuggestZone = { id: number; level: Level; staffing: Staffing; posted: number[] }; // posted = volunteer ids
/**
 * Who to send to a zone that needs `count` more: Standby first, then green zones that have more
 * than their normal need (never below it), most surplus first. Never pulls from amber / red zones.
 */
export function suggest(count: number, standby: number[], zones: SuggestZone[], targetId: number) {
  const out: Array<{ volunteerId: number; fromZoneId: number | null }> = [];
  for (const v of standby) { if (out.length >= count) return out; out.push({ volunteerId: v, fromZoneId: null }); }
  const donors = zones
    .filter(z => z.id !== targetId && z.level === "green")
    .map(z => ({ z, spare: z.posted.length - z.staffing.normal }))
    .filter(d => d.spare > 0)
    .sort((a, b) => b.spare - a.spare);
  for (const d of donors)
    for (const v of d.z.posted.slice(0, d.spare)) { if (out.length >= count) return out; out.push({ volunteerId: v, fromZoneId: d.z.id }); }
  return out;
}

export const DEPLOY_STATUSES = ["sent", "on_way", "reached", "released"] as const;
export type DeployStatus = (typeof DEPLOY_STATUSES)[number];
/** No reply to a mobilise message after this long → shown red, admin can resend or pick someone else. */
export const NO_REPLY_MS = 5 * 60_000;

export type Priority = 1 | 2 | 3 | 4;
export const ALARM_KINDS = {
  zone_red:     { priority: 1 as Priority, label: "Zone critical" },
  zone_amber:   { priority: 2 as Priority, label: "Zone busy" },
  field_report: { priority: 2 as Priority, label: "Field report" },
  camera_offline: { priority: 3 as Priority, label: "Camera offline" },
  edge_offline: { priority: 3 as Priority, label: "Edge box silent" },
} as const;
export type AlarmKind = keyof typeof ALARM_KINDS;

/** "{zone}" style placeholders for WhatsApp templates; unknown ones stay as typed. */
export const fill = (tpl: string, vars: Record<string, string>) => tpl.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? vars[k] : m));
export const DEFAULT_MOBILISE_TPL = "🚨 {name}, please go to *{zone}* now — crowd is high.\n\nTap to confirm: {link}";
export const DEFAULT_RELEASE_TPL = "✅ {name}, {zone} is back to normal. Please return to {post}. Thank you!";
export const DEFAULT_ALERT_TPL = "⚠️ {level}: {zone} at {pct}% ({inside}/{capacity}). {time}";

/** Is [lng, lat] inside the ring? (ray casting; fine at venue scale) */
export function insideRing([x, y]: [number, number], ring: Array<[number, number]>) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Coordinates typed or pasted from Google Maps ("24.83, 92.77", ".../@24.83,92.77,17z", "...!3d24.83!4d92.77") → { lat, lng } or null. */
export function parseLatLng(s: string) {
  const m = s.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/) ?? s.match(/(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/);
  if (!m) return null;
  const lat = Number(m[1]), lng = Number(m[2]);
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
}
