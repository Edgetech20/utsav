"use strict";

// Load .env (standalone script — not run by Next.js)
try { require("dotenv").config(); } catch {}

const { Client, LocalAuth } = require("whatsapp-web.js");
const qrcode               = require("qrcode");
const { PrismaClient }     = require("@prisma/client");

const prisma = new PrismaClient();

// ── Phone → WhatsApp chat ID ──────────────────────────────────────────────────
function chatId(raw) {
  const digits = String(raw).replace(/\D/g, "");
  if (digits.length === 10) return `91${digits}@c.us`;
  if (digits.length === 12 && digits.startsWith("91")) return `${digits}@c.us`;
  return `${digits}@c.us`;
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

const CFG_DEFAULTS = { wa_interval_min: 90, wa_interval_max: 120, wa_daily_cap: 50, wa_hours_from: 9, wa_hours_to: 20 };

async function loadConfig() {
  try {
    const rows = await prisma.setting.findMany({ where: { key: { in: Object.keys(CFG_DEFAULTS) } } });
    const map  = Object.fromEntries(rows.map(r => [r.key, parseFloat(r.value)]));
    return Object.fromEntries(Object.entries(CFG_DEFAULTS).map(([k, def]) => [k, map[k] ?? def]));
  } catch { return { ...CFG_DEFAULTS }; }
}

// When the current gap between messages ends; the admin Analytics tab counts down to it (/api/wa-next).
let nextSendAt = 0;
function msgDelay(min, max) {
  const ms = min * 1000 + Math.random() * (max - min) * 1000;
  nextSendAt = Date.now() + ms;
  return sleep(ms);
}

function isBusinessHours(from, to) {
  const h = (new Date().getUTCHours() + 5.5) % 24; // IST hour
  return h >= from && h < to;
}

// Daily send cap — resets at midnight
let daySends = 0;
let dayKey = new Date().toDateString();
function checkCap(cap) {
  const today = new Date().toDateString();
  if (today !== dayKey) { daySends = 0; dayKey = today; }
  if (daySends >= cap) return false;
  daySends++;
  return true;
}
async function seedDaySends() {
  const start = new Date(); start.setHours(0, 0, 0, 0);
  daySends = await prisma.waLog.count({ where: { status: "sent", sentAt: { gte: start } } });
  console.log("[wa-bot] daySends seeded from DB:", daySends);
}

// Simulate typing for a human-looking pause before sending
async function sendWithTyping(client, id, msg) {
  const chat = await client.getChatById(id);
  await chat.sendStateTyping();
  await sleep(1500 + Math.random() * 2000); // "typing" 1.5–3.5 s
  await chat.clearState();
  await client.sendMessage(id, msg);
}

// ── WaStatus ─────────────────────────────────────────────────────────────────
let statusRowId = null;
let lastQr = null;

async function setStatus(status, qr = null) {
  if (statusRowId) {
    await prisma.waStatus.update({ where: { id: statusRowId }, data: { status, qr } });
  } else {
    const existing = await prisma.waStatus.findFirst({ orderBy: { id: "desc" } });
    if (existing) {
      statusRowId = existing.id;
      await prisma.waStatus.update({ where: { id: statusRowId }, data: { status, qr } });
    } else {
      const row = await prisma.waStatus.create({ data: { status, qr } });
      statusRowId = row.id;
    }
  }
  console.log("[wa-bot] status:", status);
}

// ── RSVP auto-messages ────────────────────────────────────────────────────────
async function sendRsvpAuto(client) {
  const cfg = await loadConfig();
  if (!isBusinessHours(cfg.wa_hours_from, cfg.wa_hours_to)) return;

  const tpl = await prisma.waTemplate.findUnique({ where: { key: "rsvp_auto" } });
  if (!tpl?.enabled) return;

  const rows = await prisma.rsvp.findMany({ where: { waSent: false }, orderBy: { submittedAt: "desc" }, take: 1 });
  for (const row of rows) {
    if (!checkCap(cfg.wa_daily_cap)) { console.log("[wa-bot] daily cap reached"); break; }
    const msg = tpl.body.replace(/\{name\}/gi, row.name.trim().split(" ")[0]);
    const id = chatId(row.whatsapp);
    try {
      await sendWithTyping(client, id, msg);
      await prisma.rsvp.update({ where: { id: row.id }, data: { waSent: true } });
      await prisma.waLog.create({ data: { type: "rsvp_auto", name: row.name, whatsapp: row.whatsapp, status: "sent" } });
      console.log("[wa-bot] rsvp_auto sent →", row.whatsapp);
    } catch (e) {
      if (e.message?.includes("detached Frame")) {
        console.warn("[wa-bot] rsvp_auto detached frame, will retry →", row.whatsapp);
        continue;
      }
      await prisma.waLog.create({ data: { type: "rsvp_auto", name: row.name, whatsapp: row.whatsapp, status: "failed", error: e.message } });
      console.error("[wa-bot] rsvp_auto failed →", row.whatsapp, e.message);
      // Mark done so we don't retry forever; log table has the failure reason
      await prisma.rsvp.update({ where: { id: row.id }, data: { waSent: true } }).catch(() => {});
    }
    await msgDelay(cfg.wa_interval_min, cfg.wa_interval_max);
  }
}

// ── Broadcast queue ───────────────────────────────────────────────────────────
async function sendQueue(client) {
  const cfg = await loadConfig();
  if (!isBusinessHours(cfg.wa_hours_from, cfg.wa_hours_to)) return;

  // Message types an admin stopped on the WhatsApp page stay pending and send after they press Start.
  // "Send now" picks (wa_send_now) are left to sendNowQueue.
  const st = Object.fromEntries((await prisma.setting.findMany({ where: { key: { in: ["wa_paused", "wa_send_now"] } } })).map(r => [r.key, r.value]));
  let paused = [], sendNow = [];
  try { paused = JSON.parse(st.wa_paused || "[]"); } catch {}
  try { sendNow = JSON.parse(st.wa_send_now || "[]"); } catch {}
  const rows = await prisma.waQueue.findMany({
    where: { status: "pending", ...(paused.length && { source: { notIn: paused } }), ...(sendNow.length && { id: { notIn: sendNow } }) },
    orderBy: { createdAt: "asc" },
    take: 1,
  });
  for (const row of rows) {
    if (!checkCap(cfg.wa_daily_cap)) { console.log("[wa-bot] daily cap reached"); break; }
    const id = chatId(row.whatsapp);
    try {
      await sendWithTyping(client, id, row.message);
      await prisma.waQueue.update({ where: { id: row.id }, data: { status: "sent", sentAt: new Date() } });
      await prisma.waLog.create({ data: { type: row.source || "broadcast", name: row.recipientName, whatsapp: row.whatsapp, status: "sent" } });
      console.log("[wa-bot] broadcast sent →", row.whatsapp);
    } catch (e) {
      if (e.message?.includes("detached Frame")) {
        console.warn("[wa-bot] broadcast detached frame, will retry →", row.whatsapp);
        continue;
      }
      await prisma.waQueue.update({ where: { id: row.id }, data: { status: "failed", error: e.message } });
      await prisma.waLog.create({ data: { type: row.source || "broadcast", name: row.recipientName, whatsapp: row.whatsapp, status: "failed", error: e.message } });
      console.error("[wa-bot] broadcast failed →", row.whatsapp, e.message);
    }
    await msgDelay(cfg.wa_interval_min, cfg.wa_interval_max);
  }
}

// ── "Send now" (Logs) ─────────────────────────────────────────────────────────
// Admin-picked messages skip every WhatsApp setting: stop, gap, daily cap, sending hours. Sent right away,
// alongside the normal sender (they still count toward today's total).
let nowSending = false;
async function sendNowQueue(client) {
  if (nowSending) return;
  nowSending = true;
  try {
    let ids = [];
    try { ids = JSON.parse((await prisma.setting.findUnique({ where: { key: "wa_send_now" } }))?.value || "[]"); } catch {}
    if (!ids.length) return;
    const rows = await prisma.waQueue.findMany({ where: { id: { in: ids }, status: "pending" }, orderBy: { createdAt: "asc" } });
    for (const row of rows) {
      try {
        await client.sendMessage(chatId(row.whatsapp), row.message);
        await prisma.waQueue.update({ where: { id: row.id }, data: { status: "sent", sentAt: new Date() } });
        await prisma.waLog.create({ data: { type: row.source || "broadcast", name: row.recipientName, whatsapp: row.whatsapp, status: "sent" } });
        console.log("[wa-bot] send-now sent →", row.whatsapp);
      } catch (e) {
        if (e.message?.includes("detached Frame")) continue; // stays picked, retried next poll
        await prisma.waQueue.update({ where: { id: row.id }, data: { status: "failed", error: e.message } });
        await prisma.waLog.create({ data: { type: row.source || "broadcast", name: row.recipientName, whatsapp: row.whatsapp, status: "failed", error: e.message } });
        console.error("[wa-bot] send-now failed →", row.whatsapp, e.message);
      }
      daySends++; // counts toward today's cap for the normal sender, but is never blocked by it
    }
  } finally {
    nowSending = false;
  }
}

// One sender at a time, so every message type shares the same interval / hours / cap from WhatsApp settings.
// RSVP and queue each send at most one per tick, so they alternate instead of starving each other.
let sending = false;
async function sendTick(client) {
  if (sending) return;
  sending = true;
  try {
    await sendRsvpAuto(client).catch(e => console.error("[wa-bot]", e.message));
    await sendQueue(client).catch(e => console.error("[wa-bot]", e.message));
  } finally {
    sending = false;
  }
}

// ── WhatsApp client ───────────────────────────────────────────────────────────
const client = new Client({
  authStrategy: new LocalAuth({ dataPath: "/var/wwebjs_auth_utsav" }),
  puppeteer: {
    headless: true,
args: [
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--disable-dev-shm-usage",
      "--disable-gpu",
      "--disable-extensions",
      "--disable-background-networking",
      "--disable-default-apps",
      "--disable-sync",
      "--no-first-run",
      "--no-zygote",
      "--mute-audio",
    ],
  },
});

client.on("qr", async qr => {
  if (qr === lastQr) return;
  lastQr = qr;
  const dataUrl = await qrcode.toDataURL(qr);
  await setStatus("qr", dataUrl).catch(console.error);
});

client.on("authenticated", () => setStatus("authenticated").catch(console.error));

let pollTimer = null;
client.on("ready", () => {
  setStatus("connected").catch(console.error);
  console.log("[wa-bot] ready — polling every 10s");
  seedDaySends().catch(e => console.error("[wa-bot] seedDaySends:", e.message));
  sendTick(client);
  sendNowQueue(client).catch(e => console.error("[wa-bot]", e.message));
  if (pollTimer) return; // "ready" can fire again after a reconnect: keep one poller
  pollTimer = setInterval(() => {
    // heartbeat: the admin page treats a status row older than 30s as "Not running"
    // only while really linked — after the phone unlinks, "disconnected" doesn't always fire
    client.getState().then(st => {
      if (st === "CONNECTED" && statusRowId) return prisma.waStatus.update({ where: { id: statusRowId }, data: { status: "connected" } });
      console.log("[wa-bot] heartbeat state:", st);
    }).catch(() => {});
    sendTick(client);
    sendNowQueue(client).catch(e => console.error("[wa-bot]", e.message));
  }, 10_000);
});

let loggingOut = false;
client.on("disconnected", async reason => {
  console.log("[wa-bot] disconnected:", reason);
  if (loggingOut) return; // admin-panel logout handles its own cleanup
  await setStatus("disconnected").catch(() => {});
  if (reason === "LOGOUT") {
    require("fs").rmSync("/var/wwebjs_auth_utsav", { recursive: true, force: true });
    console.log("[wa-bot] auth cleared after LOGOUT");
  }
  process.exit(1);
});

client.on("auth_failure", async msg => {
  console.error("[wa-bot] auth failure:", msg);
  await setStatus("auth_failed").catch(() => {});
  process.exit(1);
});

// ── Start ─────────────────────────────────────────────────────────────────────
let botStarted = false;

async function start() {
  if (botStarted) return;
  botStarted = true;
  await setStatus("starting");
  console.log("[wa-bot] initializing…");
  // a failed launch / WhatsApp Web load used to hang silently on "initializing…"
  client.initialize().catch(async e => {
    console.error("[wa-bot] initialize failed:", e.message);
    await setStatus("failed").catch(() => {});
    process.exit(1);
  });
}

// Admin-panel logout: unlink the device, wipe the saved session, go idle so Connect shows a fresh QR.
async function logout() {
  loggingOut = true;
  clearInterval(pollTimer); pollTimer = null;
  try { await client.logout(); } catch (e) { console.log("[wa-bot] logout:", e.message); }
  try { await client.destroy(); } catch {}
  require("fs").rmSync("/var/wwebjs_auth_utsav", { recursive: true, force: true });
  lastQr = null;
  botStarted = false;
  loggingOut = false;
  await setStatus("logged_out");
  console.log("[wa-bot] logged out, session cleared");
}

// System Load "Stop": close the browser to free CPU/RAM but KEEP the saved session, so Start reconnects with no QR.
async function stop() {
  if (!botStarted) return;
  loggingOut = true; // the "disconnected" handler must not exit the process
  clearInterval(pollTimer); pollTimer = null;
  try { await client.destroy(); } catch (e) { console.log("[wa-bot] stop:", e.message); }
  lastQr = null;
  botStarted = false;
  loggingOut = false;
  await setStatus("stopped").catch(() => {});
  console.log("[wa-bot] stopped (session kept)");
}

// Export for use as a module (combined server mode)
// sendNow: the "Send now" API calls this so the message goes at once instead of on the next 10s poll
const sendNow = () => client.info ? sendNowQueue(client).catch(e => console.error("[wa-bot]", e.message)) : undefined;
module.exports = { start, stop, running: () => botStarted, logout, client, nextSendAt: () => nextSendAt, sendNow };

// Auto-start only when run directly: node whatsapp-bot.js
if (require.main === module) {
  start().catch(e => {
    console.error("[wa-bot] DB error:", e.message);
    process.exit(1);
  });
}
