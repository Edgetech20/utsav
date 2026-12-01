# Parking Module — Plan

_Status: agreed design, not built yet · 2026-11-27_

## 1. Summary

New module at `/parking`. It manages parking lots, issues QR vehicle passes, auto-allots lots and runs the gate (scan or search → mark in / out). Vehicles come from the Accommodation form ("own vehicle = Yes"), volunteers/staff, VIPs and walk-in day visitors. Same sidebar shell, single `/login` and roles/permissions as the Medical Camp, Volunteer and Accommodation modules.

## 2. Vehicle sources

| Source | How it enters | Category |
| --- | --- | --- |
| Accommodation guests | Auto-imported from the Accommodation form when "Arriving by own vehicle? = Yes" | Guest |
| Volunteers & staff | Picked from the Volunteer module | Staff |
| VIP / guests of honour | Added manually by staff | VIP |
| Day visitors / public | Walk-in entry at the gate | Visitor |
| Parking registration form | Own dynamic form linked in Parking → Settings (`park_form_slug`); each response becomes a pending vehicle. Labels matched: name, mobile, vehicle type, vehicle number, optional category | Visitor (or VIP / Staff / Guest from the category field) |

## 3. Form change (Accommodation Registration)

The form builder has no conditional ("show only if") fields, so add two **optional** fields with a hint:

| New field | Type | Values |
| --- | --- | --- |
| Vehicle type (only if coming by own vehicle) | select | 2-wheeler / Car / Bus-Mini bus |
| Vehicle number (only if coming by own vehicle) | text | e.g. AS01AB1234 |

Old responses with "own vehicle = Yes" but no details → staff fill in on the request.

## 4. Features

1. **Lots** — name, address, map pin, contact, capacity per type (**2W / Car / Bus**), optional **reserved for** (VIP / Staff / Accommodation / General), gate tracking on/off, active on/off.
   - Capacity counts, not numbered slots (open ground). Numbered slots can come later for a VIP area.
2. **Vehicle pass** — vehicle number, type, owner name, phone, category, lot, **QR code**.
3. **Auto-assign** — "Auto-assign pending" button → proposal. Staff can override.
4. **Confirm & notify** — WhatsApp with QR image + lot + map link, printable dashboard sticker. Accommodation guests can get room + parking in one message.
5. **Reject** — optional WhatsApp "no parking available".
6. **Gate (phone page)** — **scan QR** or **search vehicle number** → shows vehicle, lot, status → **Mark In / Mark Out**.
   - Warnings: wrong lot, already inside, no pass, lot full.
   - **Walk-in**: one-tap entry (type + number → nearest lot with space), auto category Visitor.
7. **Live board** — per lot and type, e.g. "Field A · Cars 32/40", red when full so the gate redirects.
8. **Reports** — occupancy per lot, vehicles inside now, counts by category/type, CSV export.
9. **Settings** — form connect, WhatsApp templates (pass + reject) with `{name} {vehicle} {lot} {address} {map}`.

## 5. Workflow

```
Pre-registered (Accommodation form / Staff / VIP)
   ↓
PENDING ──(Reject)──────────────→ REJECTED (optional WhatsApp)
   ↓ Auto-assign / manual
PROPOSED (capacity held, not told yet)
   ↓ Staff: Confirm & notify
ALLOTTED → WhatsApp pass (QR) + sticker
   ↓ Gate: scan / search → Mark In
IN (parked)
   ↓ Gate: Mark Out
OUT   (can come back in → IN again)

Walk-in at gate → type + number → nearest lot with space → IN directly
```

## 6. Auto-assign rules

1. Match **vehicle type** to lots with free capacity for that type.
2. **Reserved lots first** for their category (VIP → VIP lot, Staff → Staff lot).
3. Accommodation guests → lot **nearest their allotted building** (lot ↔ building link set in Manage).
4. Otherwise fill lots in their **preferred order** (set in Manage).
5. Nothing fits → stays PENDING, flagged "no space".
6. Oldest request first.

## 7. Data model (draft)

| Table | Key fields |
| --- | --- |
| `ParkLot` | name, address, mapUrl, contactName, contactPhone, cap2w, capCar, capBus, reservedFor?, nearBuildingId?, tracking (bool), order, isActive |
| `ParkVehicle` | number (unique), type (2w/car/bus), ownerName, mobile, category (guest/staff/vip/visitor), accRequestId?, volunteerId?, lotId?, status, passCode (QR), notifiedAt, notes |
| `ParkMove` | vehicleId, lotId, direction (in/out), at, by — gate log |

Settings keys: `parking_enabled`, `park_wa_pass`, `park_wa_reject`.

## 8. Screens

| Route | Purpose |
| --- | --- |
| `/parking` | Live board — occupancy per lot and type |
| `/parking/vehicles` | Queue + list — auto-assign, assign/move, confirm & notify, reject, add Staff/VIP |
| `/parking/gate` | Phone gate — QR scan, number search, in/out, walk-in |
| `/parking/reports` | Occupancy, inside-now, CSV |
| `/parking/manage/lots` | Lots, capacities, reservations, settings |

## 9. Permissions

| Permission | Allows |
| --- | --- |
| `parking:view` | Live board, reports |
| `parking:allocate` | Auto-assign, assign/move, confirm & notify, reject, add vehicles |
| `parking:gate` | Gate page — scan, search, in/out, walk-in |
| `parking:manage` | Lots, settings |

Starter roles: **Parking Admin** (all), **Gate Volunteer** (view + gate).

## 10. Decisions taken

- Vehicle type + number added to the Accommodation form (optional fields).
- Serves accommodation guests, staff/volunteers, VIPs and day visitors.
- Gate supports QR scan **and** number search; in/out tracking can be turned off per lot.
- Vehicle types: 2-wheeler, Car, Bus/Mini-bus.
- Same propose → confirm → notify pattern as Accommodation.

## 11. Open items

- More than one vehicle per form response? (current plan: one from the form, staff add extras)
- Lot list, capacities and map links from the venue team.
- Final WhatsApp wording.
- Build order: Accommodation first, then Parking (parking reads accommodation requests).
