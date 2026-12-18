"use client";
// Types + small helpers shared by the accommodation pages.

import { Badge } from "@/app/admin/dashboard/ui";
import { bedsNeeded, type Gender, type Status } from "@/lib/accommodation";

export type Building = { id: number; name: string; address: string | null; mapUrl: string | null; contactName: string | null; contactPhone: string | null; isActive: boolean; order: number };
export type RoomType = { id: number; name: string; defaultBeds: number };
export type Guest    = { id: number; name: string; mobile: string; status: Status; beds: number };
export type Room     = { id: number; buildingId: number; typeId: number | null; type: { name: string } | null; name: string; beds: number; gender: Gender; accessible: boolean; dorm: boolean; notes: string | null; isActive: boolean; used: number; guests: Guest[] };
export type RoomsData = { buildings: Building[]; types: RoomType[]; rooms: Room[] };
export type Allotment = { id: number; roomId: number; beds: number; room: { id: number; name: string; gender: Gender; building: Building } };
export type AccRequest = {
  id: number; responseId: number | null; name: string; mobile: string; comingFrom: string | null;
  male: number; female: number; children: number; senior: number;
  arrival: string | null; departure: string | null; specialNeeds: boolean; ownVehicle: boolean; notes: string | null;
  status: Status; noFit: boolean; notifiedAt: string | null; checkedInAt: string | null; checkedOutAt: string | null; createdAt: string;
  allotments: Allotment[];
};

export const STATUS_META: Record<Status, { label: string; variant: "orange" | "blue" | "green" | "gray" | "red" | "purple" }> = {
  pending:     { label: "Pending",     variant: "orange" },
  proposed:    { label: "Proposed",    variant: "blue" },
  allotted:    { label: "Allotted",    variant: "purple" },
  checked_in:  { label: "Checked in",  variant: "green" },
  checked_out: { label: "Checked out", variant: "gray" },
  rejected:    { label: "Rejected",    variant: "red" },
};
export const StatusBadge = ({ s }: { s: Status }) => <Badge variant={STATUS_META[s].variant} dot>{STATUS_META[s].label}</Badge>;

export const GENDER_LABEL: Record<Gender, string> = { male: "Male", female: "Female", family: "Family", any: "Any" };

/** "2M · 3F · 1 child · 1 senior" */
export function groupText(r: Pick<AccRequest, "male" | "female" | "children" | "senior">) {
  return [r.male && `${r.male}M`, r.female && `${r.female}F`, r.children && `${r.children} child${r.children > 1 ? "ren" : ""}`, r.senior && `${r.senior} senior${r.senior > 1 ? "s" : ""}`]
    .filter(Boolean).join(" · ") || "—";
}
export const beds = (r: AccRequest) => bedsNeeded(r);

/** "Guest House A · 101" or "A · 101 (3), A · 102 (2)" for a split group. */
export function roomText(a: Allotment[]) {
  if (!a.length) return "";
  return a.map(x => `${x.room.building.name} · ${x.room.name}${a.length > 1 ? ` (${x.beds})` : ""}`).join(", ");
}

/** Desk token — the request id, so it's stable and unique: "T-012". */
export const tokenText = (id: number) => `T-${String(id).padStart(3, "0")}`;

const esc = (v: string) => v.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** Printable allotment slips — one per request, A6-ish, several per page. */
export function printSlips(reqs: AccRequest[], eventTitle: string) {
  const w = window.open("", "_blank", "width=720,height=860");
  if (!w) return;
  const slip = (r: AccRequest) => {
    const b = r.allotments[0]?.room.building;
    return `<div class="slip">
      <div class="ev">${esc(eventTitle)} · Accommodation<span class="tok">${tokenText(r.id)}</span></div>
      <div class="name">${esc(r.name)}</div>
      <div class="meta">${esc(r.mobile)}${r.comingFrom ? " · " + esc(r.comingFrom) : ""}</div>
      <div class="meta">${esc(groupText(r))}</div>
      <div class="room">${esc(r.allotments.map(a => a.room.name + (r.allotments.length > 1 ? ` (${a.beds} beds)` : "")).join(", ") || "—")}</div>
      <div class="bld">${esc(b?.name ?? "")}</div>
      ${b?.address ? `<div class="meta">${esc(b.address)}</div>` : ""}
      ${b?.contactName || b?.contactPhone ? `<div class="meta">Contact: ${esc([b.contactName, b.contactPhone].filter(Boolean).join(" "))}</div>` : ""}
    </div>`;
  };
  w.document.write(`<!DOCTYPE html><html><head><title>Allotment slips</title><style>
    *{box-sizing:border-box;margin:0;padding:0} body{font-family:system-ui,sans-serif;color:#0F172A;padding:12mm}
    .grid{display:grid;grid-template-columns:1fr 1fr;gap:6mm}
    .slip{border:1.5px dashed #94A3B8;border-radius:8px;padding:14px 16px;break-inside:avoid}
    .ev{font-size:10px;font-weight:700;color:#64748B;text-transform:uppercase;letter-spacing:.08em;margin-bottom:8px;display:flex;justify-content:space-between;gap:8px}
    .tok{font-size:14px;font-weight:900;color:#0F172A;letter-spacing:.04em}
    .name{font-size:17px;font-weight:800} .meta{font-size:12px;color:#475569;margin-top:3px}
    .room{font-size:30px;font-weight:900;margin-top:12px;letter-spacing:1px} .bld{font-size:14px;font-weight:700;color:#0F172A}
  </style></head><body><div class="grid">${reqs.map(slip).join("")}</div></body></html>`);
  w.document.close(); w.focus(); w.print(); w.close();
}

export async function api<T = unknown>(url: string, method = "GET", body?: unknown): Promise<{ ok: boolean; data: T & { error?: string } }> {
  // network drop (offline, page reloading) → a normal failed result instead of an unhandled rejection
  const r = await fetch(url, { method, headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined }).catch(() => null);
  if (!r) return { ok: false, data: { error: "Network error — check the connection and try again" } as never };
  const data = await r.json().catch(() => ({ error: `Server error (${r.status})` }));
  return { ok: r.ok, data };
}
