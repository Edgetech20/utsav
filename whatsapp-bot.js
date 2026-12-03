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
// ponytail: RSVP and queue senders share this, so with both busy it shows whichever started its gap last.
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
let rsvpSending = false;

async function sendRsvpAuto(client) {
  if (rsvpSending) return; // prevent overlap while waiting between msgs
  rsvpSending = true;
  try {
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
  } finally {
    rsvpSending = false;
  }
}

// ── Broadcast queue ───────────────────────────────────────────────────────────
let queueSending = false; // mirrors rsvpSending — prevents interval overlap

async function sendQueue(client) {
  if (queueSending) return;
  queueSending = true;
  try {
    const cfg = await loadConfig();
    if (!isBusinessHours(cfg.wa_hours_from, cfg.wa_hours_to)) return;

    // Message types an admin stopped on the WhatsApp page stay pending and send after they press Start
    let paused = [];
    try { paused = JSON.parse((await prisma.setting.findUnique({ where: { key: "wa_paused" } }))?.value || "[]"); } catch {}
    const rows = await prisma.waQueue.findMany({
      where: { status: "pending", ...(paused.length && { source: { notIn: paused } }) },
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
  } finally {
    queueSending = false;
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
  sendRsvpAuto(client).catch(e => console.error("[wa-bot]", e.message));
  sendQueue(client).catch(e => console.error("[wa-bot]", e.message));
  if (pollTimer) return; // "ready" can fire again after a reconnect: keep one poller
  pollTimer = setInterval(() => {
    // heartbeat: the admin page treats a status row older than 30s as "Not running"
    // only while really linked — after the phone unlinks, "disconnected" doesn't always fire
    client.getState().then(st => {
      if (st === "CONNECTED" && statusRowId) return prisma.waStatus.update({ where: { id: statusRowId }, data: { status: "connected" } });
      console.log("[wa-bot] heartbeat state:", st);
    }).catch(() => {});
    sendRsvpAuto(client).catch(e => console.error("[wa-bot]", e.message));
    sendQueue(client).catch(e => console.error("[wa-bot]", e.message));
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

// Export for use as a module (combined server mode)
module.exports = { start, logout, client, nextSendAt: () => nextSendAt };

// Auto-start only when run directly: node whatsapp-bot.js
if (require.main === module) {
  start().catch(e => {
    console.error("[wa-bot] DB error:", e.message);
    process.exit(1);
  });
}
