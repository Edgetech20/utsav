#!/bin/bash
set -e

# ── MySQL ───────────────────────────────────────────────────
if ! command -v mysql &> /dev/null; then
  echo "==> Installing MySQL..."
  apt-get update -qq
  apt-get install -y mysql-server
  systemctl enable mysql
  systemctl start mysql
else
  echo "==> MySQL already installed."
  systemctl start mysql 2>/dev/null || true
fi

echo "==> Ensuring database 'priobodhi' exists..."
mysql -u root <<'SQL'
CREATE DATABASE IF NOT EXISTS priobodhi CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
GRANT ALL PRIVILEGES ON priobodhi.* TO 'databind'@'localhost';
FLUSH PRIVILEGES;
SQL

# ── Git ─────────────────────────────────────────────────────
echo "==> Pulling latest changes..."
git stash 2>/dev/null || true
git pull origin master

# ── Node deps ───────────────────────────────────────────────
# Always run: npm install is a no-op when nothing changed, and skipping it misses new deps.
echo "==> Installing dependencies..."
npm install --production=false

echo "==> Installing WhatsApp bot dependencies..."
npm install whatsapp-web.js qrcode-terminal qrcode nodemailer mysql2

# ── Prisma ──────────────────────────────────────────────────
echo "==> Generating Prisma client..."
node node_modules/prisma/build/index.js generate

echo "==> Syncing DB schema..."
node node_modules/prisma/build/index.js db push --accept-data-loss

# ── One-time data migrations ────────────────────────────────
# Roles & permissions (v3): converts old per-user permissions to roles and shares RSVPs
# among callers. Records itself in Settings and is a no-op on later deploys.
echo "==> Running roles migration (one-time)..."
npx --no-install jiti scripts/migrate-roles.ts

# WhatsApp log: old queue messages were all typed "broadcast" — relabel by sending module (safe to re-run)
echo "==> Relabelling old WhatsApp log types..."
npx --no-install jiti scripts/fix-wa-log-types.ts

# Attraction photos uploaded before upload-time compression → WebP (safe to re-run)
echo "==> Compressing attraction photos..."
npx --no-install jiti scripts/compress-attractions.ts

# ── People counter (Python, started by the server itself) ──
# ponytail: CPU-only torch keeps it ~1 GB; drop the index-url line on a GPU server
if [ ! -x ".venv-surv/bin/python" ]; then
  echo "==> Setting up people counter (one time, a few minutes)..."
  apt-get install -y python3-venv >/dev/null 2>&1 || true
  python3 -m venv .venv-surv
  .venv-surv/bin/pip install -q torch torchvision --index-url https://download.pytorch.org/whl/cpu
  .venv-surv/bin/pip install -q ultralytics
fi

# ── Build ───────────────────────────────────────────────────
echo "==> Building..."
npm run build

# ── PM2 ─────────────────────────────────────────────────────
if ! command -v pm2 &> /dev/null; then
  echo "==> Installing PM2 globally..."
  npm install -g pm2
fi

# Clean up old separate wa-bot processes if they exist
pm2 delete wa-bot 2>/dev/null || true
pm2 delete wa-bot-utsav 2>/dev/null || true

echo "==> Starting / restarting combined server (Next.js + WA bot)..."
# 768 MB heap: the old 256 MB cap left the app (~230 MB) collecting garbage constantly, slowing every request.
# --update-env so an existing process picks the new NODE_OPTIONS up (plain restart keeps the old ones).
export NODE_OPTIONS="--max-old-space-size=768"
if pm2 describe utsav &> /dev/null; then
  pm2 restart utsav --update-env
else
  pm2 start utsav-start.js --name utsav --max-memory-restart 1G
fi

echo "==> Saving PM2 process list..."
pm2 save

echo ""
echo "==> Done."
echo "    Logs → pm2 logs utsav"
echo ""
echo "    To auto-start on server reboot: pm2 startup"
