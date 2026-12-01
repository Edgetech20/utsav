"use client";
// Types + helpers shared by the surveillance pages.

import type { Level, ZoneType } from "@/lib/surveillance";

export async function api<T = unknown>(url: string, method = "GET", body?: unknown): Promise<{ ok: boolean; status: number; data: T & { error?: string } }> {
  // network drop → a normal failed result instead of an unhandled rejection
  const r = await fetch(url, { method, headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined }).catch(() => null);
  if (!r) return { ok: false, status: 0, data: { error: "Network error — check the connection" } as never };
  const data = await r.json().catch(() => ({ error: `Server error (${r.status})` }));
  return { ok: r.ok, status: r.status, data };
}

export type Ring = Array<[number, number]>; // [lng, lat]
export type MapViewCfg = { lat: number; lng: number; zoom: number };

export type LiveZone = {
  id: number; name: string; type: ZoneType; polygon: string | null; capacity: number; amberPct: number; redPct: number;
  inside: number | null; insideAt: string | null; manual: boolean; level: Level; pendingLevel: Level | null; stale: boolean; pct: number | null;
  trend: { perMin: number; fullInMin: number | null };
  staff: { present: number; incoming: number; need: number; normal: number; amber: number; red: number };
};
export type LiveAlarm = { id: number; kind: string; priority: number; message: string; zoneId: number | null; where: string | null; raisedAt: string; clearedAt: string | null; ackBy: string | null; ackAt: string | null };
export type LiveDeployment = {
  id: number; volunteerId: number; volunteer: { id: number; name: string; mobile: string; code: string } | null;
  toZoneId: number; fromZoneId: number | null; status: "sent" | "on_way" | "reached"; sentAt: string; onWayAt: string | null; reachedAt: string | null; noReply: boolean;
};
export type LiveCamera = { id: number; name: string; lat: number | null; lng: number | null; zoneId: number | null; online: boolean; isGate: boolean };
export type Live = {
  now: number; geofence: Ring | null; mapView: MapViewCfg | null;
  zones: LiveZone[]; alarms: LiveAlarm[]; deployments: LiveDeployment[]; cameras: LiveCamera[];
  totals: { inToday: number; outToday: number; insideVenue: number; inHour: number; outHour: number; zonesInside: number; onDuty: number; deployed: number; noReply: number };
  series: Array<{ t: number; inside: number }>;
};

export const parseRing = (s: string | null | undefined): Ring | null => {
  if (!s) return null;
  try { const r = JSON.parse(s); return Array.isArray(r) && r.length >= 3 ? r : null; } catch { return null; }
};

/** ISA-101: grey is normal; colour only for abnormal. Every state also has a shape + word. */
export const LEVEL = {
  green: { color: "#94A3B8", fill: "#64748B", shape: "●", word: "Normal" },
  amber: { color: "#F59E0B", fill: "#F59E0B", shape: "▲", word: "Busy" },
  red:   { color: "#EF4444", fill: "#EF4444", shape: "■", word: "Critical" },
} as const;
export const PRIORITY = {
  1: { label: "P1", color: "#EF4444", shape: "■" },
  2: { label: "P2", color: "#F59E0B", shape: "▲" },
  3: { label: "P3", color: "#38BDF8", shape: "◆" },
  4: { label: "P4", color: "#94A3B8", shape: "●" },
} as Record<number, { label: string; color: string; shape: string }>;

export const ago = (iso: string | null | undefined, now = Date.now()) => {
  if (!iso) return "—";
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m` : `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
};
export const time = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }) : "—";
export const dateTime = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "—";
export const fmtN = (n: number | null | undefined) => (n == null ? "—" : n.toLocaleString("en-IN"));

/** Download rows as CSV (Excel-friendly BOM). */
export function downloadCsv(name: string, rows: Array<Record<string, unknown>>) {
  if (!rows.length) return;
  const cols = Object.keys(rows[0]);
  const cell = (v: unknown) => { const s = v == null ? "" : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const csv = "﻿" + [cols.join(","), ...rows.map(r => cols.map(c => cell(r[c])).join(","))].join("\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  a.download = `${name}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}
