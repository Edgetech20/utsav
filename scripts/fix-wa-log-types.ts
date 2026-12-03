// Backfill: queue messages used to be logged as type "broadcast" whatever module sent them.
// Each such WaLog row gets the source of the WaQueue row it came from: same number + status,
// latest one queued before the log time. Only touches type="broadcast", so re-running is safe.
import { db } from "../src/lib/db";

async function main() {
  const logs = await db.waLog.findMany({ where: { type: "broadcast" } });
  let fixed = 0;
  for (const l of logs) {
    const q = await db.waQueue.findFirst({
      where: { whatsapp: l.whatsapp, status: l.status, createdAt: { lte: l.sentAt } },
      orderBy: { createdAt: "desc" },
      select: { source: true },
    });
    if (q && q.source !== "broadcast") {
      await db.waLog.update({ where: { id: l.id }, data: { type: q.source } });
      fixed++;
    }
  }
  console.log(`[fix-wa-log-types] ${fixed} of ${logs.length} "broadcast" log rows relabelled`);
}

main().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
