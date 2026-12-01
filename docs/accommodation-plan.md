# Accommodation Module — Plan

_Status: agreed design, not built yet · 2026-11-27_

## 1. Summary

New module at `/accommodation`. It turns submissions of the existing **Accommodation Registration** form into room allotments. Rooms are auto-assigned with one button, staff review and confirm, then guests get a WhatsApp message and a printable slip. Same sidebar shell, single `/login` and roles/permissions as the Medical Camp and Volunteer modules.

## 2. Source form (`accommodation-registration`)

Each response = one **group request**.

| Field | Used for |
| --- | --- |
| Primary Requester Name, Mobile Number | Guest identity, WhatsApp |
| Coming From | Shown on lists and slip |
| Male, Female, Senior | **Beds needed** (1 bed each) |
| Children | Info only — children share a parent's bed |
| Arrival Date, Departure Date | Info only, shown at the desk |
| Elderly / Special Needs? | Prefer ground-floor / accessible rooms |
| Arriving by own vehicle? | Kept for the Parking module |
| Additional Information | Notes for staff |

Beds needed = **Male + Female + Senior**.

## 3. Features

1. **Setup** — connect the form once (like Volunteer / Camp pre-registration). New responses appear in the request queue automatically. Walk-ins can be added manually.
2. **Rooms**
   - **Building / venue** — name, address, contact person + phone.
   - **Room type** — e.g. Double Room, Dormitory, VIP. Default beds.
   - **Room** — number/name, building, type, beds, gender (**Male / Female / Family / Any**), ground-floor / accessible flag, notes, active on/off.
   - A dormitory is simply a room with many beds (e.g. 40). CSV import for bulk rooms.
3. **One allotment per bed for the whole event** — no date-wise reuse. A bed is free or taken.
4. **Auto-assign** — "Auto-assign pending" button. Result is a *proposal*, not final.
5. **Manual override** — assign, move, split a group across rooms, unassign. Occupancy shown per room (e.g. 3/4).
6. **Confirm & notify** — staff confirm proposals (single or bulk) → WhatsApp sent + allotment slip printable.
7. **Reject** — mark a request rejected, optionally send a WhatsApp "sorry, no accommodation available".
8. **Check-in desk** — search by name / mobile, mark Arrived / Departed, list of who hasn't arrived.
9. **Reports** — occupancy per building, room-wise guest list, counts by status, CSV export.
10. **Settings** — editable WhatsApp templates (allotment + sorry) with `{name} {building} {room} {address} {contact}`.

## 4. Workflow

```
Form submitted
   ↓
PENDING  ──(Reject)──────────────→ REJECTED  (optional "sorry" WhatsApp)
   ↓ Auto-assign / manual assign
PROPOSED (room held, guest not told yet)
   ↓ Staff: Confirm & notify
ALLOTTED  → WhatsApp + slip
   ↓ Desk: Arrived
CHECKED IN
   ↓ Desk: Departed
CHECKED OUT
```

- A proposed or allotted group can be moved / unassigned → goes back to PENDING (or new PROPOSED room).
- Moving an already-notified group should offer to re-send the WhatsApp.

## 5. Auto-assign rules

1. **Mixed group** (men + women, or any children) → **Family** room with enough free beds; whole group together.
2. **Men only** → Male room/dorm. **Women only** → Female room/dorm. "Any" rooms accept all.
3. **Seniors or special needs** → ground-floor / accessible rooms first.
4. **Best fit** — fill the fullest room that still fits the group, so rooms aren't left half-empty.
5. **Nothing fits** → stays PENDING and flagged "no room fits" — never split silently. Staff split manually.
6. Requests processed oldest first (first come, first served).

## 6. Data model (draft)

| Table | Key fields |
| --- | --- |
| `AccBuilding` | name, address, contactName, contactPhone, isActive, order |
| `AccRoomType` | name, defaultBeds |
| `AccRoom` | buildingId, typeId, name, beds, gender (male/female/family/any), accessible, notes, isActive |
| `AccRequest` | responseId? (form link), name, mobile, comingFrom, male, female, children, senior, arrival, departure, specialNeeds, ownVehicle, notes, status, notifiedAt |
| `AccAllotment` | requestId, roomId, beds (supports a split group across rooms), checkedInAt, checkedOutAt |

Settings keys: `acc_form_slug`, `acc_wa_allot`, `acc_wa_reject`, `accommodation_enabled`.

## 7. Screens

| Route | Purpose |
| --- | --- |
| `/accommodation` | Dashboard — room grid per building with occupancy, free beds, filters |
| `/accommodation/requests` | Request queue — Auto-assign, assign/move, confirm & notify, reject |
| `/accommodation/desk` | Check-in / check-out |
| `/accommodation/reports` | Occupancy, guest list, CSV |
| `/accommodation/manage/buildings` · `/room-types` · `/rooms` | Setup, CSV import |

## 8. Permissions

| Permission | Allows |
| --- | --- |
| `accommodation:view` | Dashboard, reports |
| `accommodation:allocate` | Auto-assign, assign/move, confirm & notify, reject |
| `accommodation:checkin` | Desk check-in / check-out |
| `accommodation:manage` | Buildings, room types, rooms, settings, form connect |

Starter roles: **Accommodation Admin** (all), **Accommodation Desk** (view + checkin).

## 9. Decisions taken

- Guests come from the Accommodation Registration form (+ manual walk-ins).
- Auto-assign + manual override; auto-assign runs on a button only.
- One allotment per bed for the whole event (no dates).
- Children share a parent's bed.
- WhatsApp goes out only after staff confirm; slip printable too.
- Reject allowed, with optional "sorry" WhatsApp.

## 10. Open items / next

- Final WhatsApp message wording (allotment + sorry).
- Parking module — will reuse "Arriving by own vehicle?" from this form.
- Room list per building to import before the event.
