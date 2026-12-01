# Surveillance Module — Plan

_Status: phases 1, 1b, 3 built (website + edge API + simulator) · 2026-11-28 — phase 2 (Python edge counter) and phase 4 (video) not built_

## 1. Summary

**Purpose: crowd management.** Cameras measure the crowd; when a place gets crowded, the admin mobilises volunteers to it in a few taps.

New standalone module at `/surveillance` (like Medical Camp). The event area is geofenced on a map and divided into zones (Entry Gate, Stage, Food Court…). CCTV cameras are linked to zones; an AI service at the venue counts people per zone and across gate lines, and the website shows live crowd status (**Green / Amber / Red**), footfall, alerts and live footage.

**Count only — no face recognition, no identifying people.** The AI keeps no recordings; the venue NVR records.

## 2. Architecture

The website cannot run video AI (it is on a remote server; cameras are on the venue LAN). So it is split into two parts:

```
 VENUE (local network)                                CLOUD (current server)
┌───────────────────────────────────────┐         ┌──────────────────────────────┐
│ CCTV cameras ──RTSP──► Edge box (GPU) │         │  /surveillance  (Next.js)     │
│                        ├ AI: detect + track ────► counts every 2–5 s ──► DB    │
│                        │  people per zone  │ HTTPS │  zones, thresholds, alerts  │
│                        └ Stream relay ──────────► live view (WebRTC/HLS)       │
└───────────────────────────────────────┘         └──────────────────────────────┘
```

| Part | Tech | Job |
| --- | --- | --- |
| Edge AI service | Python, YOLO (person) + ByteTrack, ~5 fps per camera | Count people in zone areas and in/out across gate lines; push numbers to the site |
| Stream relay | MediaMTX or go2rtc | RTSP → browser video (WebRTC/HLS), only while someone is watching |
| Website | Next.js module + Prisma | Map, zones, cameras, status, alerts, reports, permissions |
| Map | Leaflet + OpenStreetMap | Free, no API key |

Edge → site: authenticated HTTPS POST with a per-edge-box API key. Only numbers travel, not video.

## 3. Hardware & cameras

**Edge box (8–20 cameras):** desktop with RTX 4060/4070 (8–12 GB), 32 GB RAM, wired Ethernet to the camera network. Can be split into 2 boxes (~10 cameras each) for safety.

**Cameras (not decided — recommendation):**
- 1080p IP cameras with **RTSP + ONVIF** (Hikvision / CP Plus / Dahua).
- Wide angle, mounted **4–6 m high**, looking down ~30–45°. Overhead is far more accurate for crowds.
- Gate cameras look straight down or along the walking direction for accurate line counts.
- **Dual stream**: main stream for AI + local viewing, sub-stream for remote viewing.
- NVR for recording (outside this system).
- "CCTV in use" signage at entrances.

## 4. Features

1. **Geofence** — draw the event boundary polygon on the map.
2. **Zones** — polygons inside the geofence. Type (Entry Gate / Exit / Stage / Food / Parking / Medical / Other), icon, **safe capacity** (people) or area in m² for density, thresholds.
3. **Cameras** — name, RTSP URL (kept only on the edge box), map pin, **linked zone(s)**, edge box. On a camera snapshot, draw:
   - a **counting area** (people inside = zone occupancy),
   - a **gate line** with direction (crossing = in / out).
4. **Live crowd status** — each zone Green / Amber / Red from occupancy ÷ safe capacity. Default **< 60 % green, 60–85 % amber, > 85 % red**, editable per zone. Map coloured live; trend arrow and "full in ~N min" estimate.
5. **Footfall** — entries, exits and **inside now** (Σ in − Σ out) per gate and venue total; hourly chart, peak hour. One camera per zone can be the **headcount source** to avoid double counting overlapping views.
6. **Alerts** — zone turns red, filling fast, camera offline, edge box silent; later: sudden surge. Delivered as dashboard banner + sound + **WhatsApp to duty team** (existing bot). Acknowledge with name; all logged.
7. **Live video** — video wall (2×2 / 3×3) with count overlay; click a zone on the map to open its cameras.
   - **At the venue**: full quality over LAN, no internet.
   - **Remote**: on demand, low sub-stream (~0.5–1 Mbps each), cap on simultaneous remote streams.
   - Local vs remote chosen automatically.
8. **Volunteer mobilisation** (uses the Volunteer module) — see section 4a.
9. **TV mode** — full-screen control-room display (map + zone tiles + total inside + alerts).
10. **Reports** — footfall per gate per hour, peak occupancy per zone, alert log, deployments + response times, CSV export.

## 4a. Volunteer mobilisation (crowd management)

The core loop: **crowd high → alert → send volunteers → they confirm → zone back to green.**

**Duty posting (before / during the event)**
- Each volunteer on duty is **posted to a zone** (Stage, Gate 1…) or to the **Standby pool**.
- Each zone has a **minimum** and a **per-level** staffing rule, e.g. Stage: 4 normal, 8 at amber, 12 at red.
- Dashboard shows per zone: crowd status **and** volunteers present vs needed (e.g. "Stage · RED · 5/12 volunteers").

**Mobilise (when a zone goes amber/red)**
1. Alert appears with a **suggestion**: "Stage needs 7 more — 4 from Standby, 3 from Food Court (green)". Never pulls from another amber/red zone.
2. Admin adjusts and taps **Mobilise** (or picks volunteers by name / department, e.g. Security).
3. Selected volunteers get a **WhatsApp**: "Go to *Stage* now — crowd high. Tap to confirm: <link>".
4. Volunteer taps the link → **On my way** → **Reached** (one-tap mobile page, no login; signed per-volunteer link).
5. Dashboard tracks each deployment: sent → on the way → reached, with time taken. No reply in N min → shown in red, admin can resend or pick someone else.
6. Zone back to green → admin taps **Release** → volunteers get "Return to your post / standby" WhatsApp, posting restored.

**Also**
- **Broadcast** to all volunteers of a zone or department (e.g. "Open Gate 3").
- Volunteers can **raise an alert from the field** (same mobile page: "Crowd building at Gate 2" + optional photo) — works even where there's no camera.
- Optional: volunteer shares live location on the confirm page to show dots on the map (only while on duty, with consent).

**Data**

| Table | Key fields |
| --- | --- |
| `SurvPosting` | volunteerId, zoneId (null = standby), from, to |
| `SurvZoneStaffing` | zoneId, normal, amber, red |
| `SurvDeployment` | alertId?, volunteerId, fromZoneId, toZoneId, status (sent / on_way / reached / released / no_reply), sentAt, onWayAt, reachedAt, releasedAt, sentBy |
| `SurvFieldReport` | volunteerId, zoneId?, message, photo?, at |

**Permission:** `surveillance:mobilise` — post volunteers, mobilise, release, broadcast. Added to the **Control Room** role.

## 4b. Live dashboard — control-room standard

Designed to **ISA-101** (high-performance HMI) and **ISA-18.2 / EEMUA 191** (alarm management): calm when normal, impossible to miss when not.

**Layout (one screen, 1920×1080, no scrolling; dark theme for control rooms)**

```
┌──────────────────────────────────────────────────────────────────────────────┐
│ EVENT · 14:32:07 · ● LIVE (2s)   INSIDE 18,420 ▲  IN/hr 3,100  OUT/hr 1,250  │ ← status bar
│ Zones: 9 ● 2 ▲ 1 ■   Volunteers: 142 on duty · 18 deployed · 2 no reply     │
├───────────────────────────────┬──────────────────────────────────────────────┤
│                               │ ALARMS (active, by priority)          [ACK] │
│        LIVE MAP               │ ■ P1 Stage 91% · rising · 4m   5/12 vol     │
│  geofence + zones coloured    │ ▲ P2 Gate 2 72% · +8%/5min · 1m             │
│  by state · volunteer dots    │ ▲ P3 CAM-07 offline · 3m                     │
│  · camera pins                │                                              │
│                               ├──────────────────────────────────────────────┤
│                               │ DEPLOYMENTS  sent → on way → reached        │
├───────────────────────────────┴──────────────────────────────────────────────┤
│ ZONE TILES  [Stage 91% ■ ▲ 5/12] [Gate 1 40% ● ─ 4/4] [Food 66% ▲ ▼ 6/8] …    │
├──────────────────────────────────────────────────────────────────────────────┤
│ TREND (last 60 min): inside total + top 3 zones, thresholds drawn as lines   │
└──────────────────────────────────────────────────────────────────────────────┘
```

**Display rules (ISA-101)**
- **Grey is normal.** Neutral background and normal values in grey/white; colour appears *only* for abnormal states, so a red tile is instantly visible.
- **Colour is never the only signal** — every state also has a shape and word: ● normal, ▲ amber/warning, ■ red/critical (colour-blind safe, readable on a far TV).
- **Every number has context**: value + capacity bar with threshold marks + trend arrow (rising / steady / falling) + rate (+8 %/5 min).
- **Data freshness is always shown**: "LIVE (2s)" heartbeat; a zone or camera with no data for > 15 s greys out with "STALE" — a frozen number is never shown as current.
- Large tabular numerals, fixed positions (things never jump around), no animation except a blinking unacknowledged alarm.

**Alarm management (ISA-18.2)**
- **Priorities**: P1 critical (zone red, crowd surge), P2 high (amber + rising fast), P3 medium (camera/edge offline), P4 info.
- **States**: unacknowledged (blinking + sound) → acknowledged (steady) → cleared. Return-to-normal before ack is still shown until acked.
- **Acknowledge** with operator name + time; **shelve** a nuisance alarm for N minutes with a reason (logged).
- **Hysteresis + delay**: e.g. red raises at 85 % held 30 s, clears below 80 % — no flicker alarms at the threshold.
- **Flood control**: > 10 alarms in 10 min → grouped summary, highest priority first.
- **Audible**: distinct sound per priority; P1 repeats until acknowledged; mute per operator station.
- Full **alarm journal**: raised / acked / shelved / cleared, who and when — exportable for post-event review.

**Live performance**
- Push updates over **Server-Sent Events** (no page refresh); counts ≤ 2–5 s end to end; alarms instant.
- Auto-reconnect; offline banner if the dashboard loses the server.
- Works full-screen on a TV (`/surveillance/display`), with a **multi-monitor** split option (map on one screen, alarms + tiles on another).

**Operator actions from the dashboard**
- Click a zone → side panel: live count, trend, cameras (video), volunteers present, **Mobilise** button.
- Click an alarm → jumps to its zone with the suggested mobilisation pre-filled.
- Keyboard shortcuts for control rooms: `A` acknowledge selected, `M` mobilise, `1–9` jump to zone, `F` full screen.

## 5. Workflow

**Setup (before the event)**
1. Draw geofence → draw zones → set capacities and thresholds.
2. Register edge box(es) → get API key.
3. Add cameras → link to zones → draw counting areas / gate lines on snapshots.
4. Test: walk through a gate, check counts move.

**Event day**
1. Edge box starts → cameras online (status shown per camera).
2. Counts arrive every 2–5 s → zones change colour → footfall builds.
3. Zone goes amber/red → alert → duty team acknowledges → acts (open another gate, redirect crowd, announce).
4. Control room watches the TV mode / video wall; remote team sees counts and opens video on demand.

**After the event** — reports and CSV.

## 6. Data model (draft)

| Table | Key fields |
| --- | --- |
| `SurvSite` | name, geofence (GeoJSON polygon), center, zoom |
| `SurvZone` | siteId, name, type, polygon (GeoJSON), capacity, areaM2?, amberPct, redPct, order, isActive |
| `SurvEdge` | name, apiKeyHash, lastSeenAt, version |
| `SurvCamera` | edgeId, name, lat/lng, zoneIds, countArea (polygon, image coords), gateLine (2 points + direction)?, isHeadcount, streamPath, status, lastSeenAt |
| `SurvCount` | zoneId / cameraId, at, inside, inCount, outCount (2–5 s samples, rolled up per minute after 24 h) |
| `SurvAlert` | zoneId / cameraId, kind, level, message, at, ackBy, ackAt |

Settings keys: `surveillance_enabled`, `surv_alert_wa_numbers`, `surv_remote_stream_cap`.

## 7. Screens

| Route | Purpose |
| --- | --- |
| `/surveillance` | Command dashboard — map, zone tiles, total inside, active alerts |
| `/surveillance/live` | Video wall |
| `/surveillance/display` | TV mode (full screen) |
| `/surveillance/alerts` | Alert log, acknowledge |
| `/surveillance/reports` | Footfall, peaks, CSV |
| `/surveillance/manage/map` | Geofence + zones editor |
| `/surveillance/manage/cameras` | Cameras, zone links, counting area / gate line editor |
| `/surveillance/manage/edges` | Edge boxes, API keys, health |

## 8. Permissions

| Permission | Allows |
| --- | --- |
| `surveillance:view` | Dashboard, counts, reports |
| `surveillance:monitor` | + live video, acknowledge alerts |
| `surveillance:manage` | Map, zones, cameras, thresholds, edge boxes, settings |

Starter roles: **Surveillance Admin** (all), **Control Room** (view + monitor), **Surveillance Viewer** (view).

## 9. Build phases

| Phase | Delivers | Needs |
| --- | --- | --- |
| **1. Map + zones** | Geofence, zones, capacities, cameras registered + linked | Website only |
| **1b. Mobilisation** | Postings, staffing rules, mobilise / confirm / release over WhatsApp, field reports, manual zone status | Website + Volunteer module — **works before cameras exist** |
| **2. Edge counting** | Python service: RTSP → counts per zone / gate line → API | Edge box with GPU, RTSP access |
| **3. Status + alerts** | Green/Amber/Red map, footfall, WhatsApp alerts, TV mode, reports | Phases 1 + 2 |
| **4. Live video** | Video wall, local + remote viewing | Stream relay, venue upload bandwidth |
| **5. Smart extras** | Surge detection, heatmap, flow direction, crowd forecast | Later |

Phases 1 and 2 can be built in parallel. **Priority: phases 1–3 first.**

## 10. Decisions taken

- Standalone module, own nav and roles.
- Map-first setup: geofence → zones → cameras linked to zones.
- AI runs on an edge box at the venue; website gets numbers only.
- 8–20 cameras → one strong GPU desktop (or two boxes).
- Live view both at venue (LAN, full quality) and remote (on demand, sub-stream).
- Count only, no face recognition, no AI recordings.
- Live dashboard to control-room standards (ISA-101 display, ISA-18.2 alarm management), SSE push, dark theme, TV + multi-monitor.
- Main purpose is crowd management: alerts drive volunteer mobilisation through the Volunteer module.
- Build order: map + zones + mobilisation, then footfall + alerts, live video after.

## 11. Open items

- Camera model / count / mounting positions — with the venue team.
- Edge hardware: buy or rent; who keeps it running on event day.
- Venue internet upload speed (decides how many remote streams).
- Duty team WhatsApp numbers for alerts.
- Real safe capacities per zone (from area: ~2 people/m² comfortable, 4+/m² dangerous).
