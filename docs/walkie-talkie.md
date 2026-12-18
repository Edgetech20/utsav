# Walkie-Talkie

Push-to-talk voice channels in the volunteer app (`/app` → Radio tab), managed in the Volunteers panel (`/volunteer/radio`, super admin).
Voice runs on LiveKit Cloud (WebRTC, Opus). The utsav server only signs join tokens and checks permissions,
so voice traffic doesn't load the VPS.

## Setup (once)

1. Sign up at https://cloud.livekit.io and create a project (the free tier is enough for testing).
2. Project → **Settings → Keys** → create a key. Copy the WebSocket URL, API key and secret.
3. On the server, add to `/var/www/html/utsav/.env`:
   ```
   LIVEKIT_URL=wss://<your-project>.livekit.cloud
   LIVEKIT_API_KEY=<key>
   LIVEKIT_API_SECRET=<secret>
   ```
   The secret stays on the server and never reaches the browser.
4. Run `deploy.sh`. It installs `livekit-client` / `livekit-server-sdk` and creates the `RadioChannel` / `RadioMember` tables.
5. Volunteers → Walkie-Talkie: the "Voice server not set up" banner should be gone.

## Talking at the same time

One person talks per channel. If you press while someone else is talking, the app records your message (up to 30 s) on your phone.
The server keeps a first-come, first-served line, and each recording plays to the channel in turn under the sender's name, so nothing is lost or cut off.
The super admin still breaks in live over anyone.

## Install

`/app` is the only part of the site that can be installed (manifest scope `/app`). In a browser tab it opens on an install screen:
- **Android / Chrome:** an **Install app** button.
- **iPhone:** Safari steps (Share → Add to Home Screen).

"Continue in the browser instead" is there for laptops. The first time the installed app opens, it asks once for microphone and notification access.

## Who can do what

| | Admins (super admin, radio managers) | Leader | Volunteer |
|---|---|---|---|
| Use the radio | Always | Unless "Admins only" or radio off | Only with "All users" |
| Channels | See and switch between all | Only the one the admin assigned | Only the one the admin assigned |
| Talk | Everywhere, can break in over others | As assigned: Talk / Listen only | As assigned: Talk / Listen only |
| Manage channels, assignments, access | Yes (Volunteers → Walkie-Talkie) | No | No |

Staff can manage it too: give their role **Manage walkie-talkie** (plus View volunteers) in Roles. They get the same full radio access as the super admin. Volunteers never get management, whatever their department role says.

- **Assign people** on a channel: pick a whole department or search people. Each person has one channel; assigning moves them out of their old one, live. Unassigned leaders/volunteers see "You haven't been given a channel yet".
- **Channel admin**: always joins and talks in that channel.
- **Emergency** channels: listed first, notify on every transmission.
- Every check runs on the server. A listen-only token can't publish audio at all. Changing a setting re-checks everyone connected: people who lose access are disconnected, and talk ↔ listen switches live.

Super Admin on a phone: every super admin gets an app ID (`ADM-001`, `ADM-002`…) automatically. In **Volunteers → Settings → Super admin app logins**, click **Generate PIN**, then sign in to `/app` with that ID and PIN.
That login is walkie-talkie only for now (every channel, full talk rights). It can't open the admin panel.

## Test before the event (2–3 phones, 15 minutes)

1. Admin on a laptop, one leader and one volunteer on phones, all on mobile data or venue Wi-Fi.
2. Everyone joins **General Communication**. Leader holds the button, waits for the beep, speaks. Others hear it and see the name.
3. Volunteer presses while the leader is talking: their button turns orange (RECORDING). When the leader stops, everyone hears the volunteer's message.
4. Admin switches access to **Leaders only**: the volunteer is disconnected within seconds and the Radio tab says it isn't enabled.
5. Android: join, press Home, have someone talk. You should still hear it. Lock the screen and try again.
6. Turn airplane mode on for 10 s, then off: the app reconnects by itself.
7. iPhone: listening works with the app open. Expect it to stop when locked (see below).

## Limits

- **iPhone / iPad**: Safari and home-screen apps pause audio when the screen locks or you switch apps. Listening there needs the app on screen. Real locked-screen listening on iOS needs a native app (CallKit / background audio). That's weeks of work, not a setting.
- **Android**: Chrome keeps playing in the background and with the screen locked (a silent audio loop and the Media Session keep it alive). Battery savers on some phones (Xiaomi, Oppo, Vivo) may still kill it after a while. Set the browser to "No restrictions" in battery settings.
- **Notifications** ("X is talking") need notification permission and only show while the app is in the background. They supplement the live audio; they don't replace it.
- **Floor control** is kept in memory by the one utsav process (`src/lib/radio.ts`). Right for one PM2 instance; move it to Redis if you ever run several.
- The first words can be clipped if someone speaks before the beep. That's why the button says "wait for the beep".

## Files

- `src/lib/radio.ts`: access rule, tokens, floor, presence, revocation. Self-check: `npx tsx --tsconfig tsconfig.json scripts/check-radio.ts`
- `src/app/api/radio/*`: session, token, floor (everyone); channels, members, settings (super admin)
- `src/app/radio/*`: connection provider, console UI, admin wrapper. `public/radio-sw.js`: notification service worker
- `src/app/admin/dashboard/radio/page.tsx`: admin console and management
