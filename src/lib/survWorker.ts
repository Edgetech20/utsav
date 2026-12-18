// Starts the people counter (edge/edge_counter.py) next to the web server, so cameras added on the
// site are counted with no other setup. It reads the camera list from /api/surveillance/ingest
// using SURV_WORKER_KEY: from .env when set, else a fresh random key per server start.
// System Load can stop / start it; "stopped" is kept in the svc_surv_stopped setting across restarts.
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { newKey } from "@/lib/survDb";
import { db } from "@/lib/db";

const g = globalThis as unknown as { survWorker?: { proc: ChildProcess | null; wanted: boolean; timer?: NodeJS.Timeout } };

export const survRunning = () => !!g.survWorker?.proc;

/** Boot: start unless disabled by env or stopped from System Load. */
export async function bootSurvWorker() {
  if (process.env.SURV_WORKER === "off") return;
  const stopped = (await db.setting.findUnique({ where: { key: "svc_surv_stopped" } }).catch(() => null))?.value === "1";
  if (stopped) { console.log("[surv] people counter stopped from System Load — not starting"); return; }
  startSurvWorker();
}

export function startSurvWorker() {
  const w = (g.survWorker ??= { proc: null, wanted: false });
  if (w.wanted) return;
  w.wanted = true;
  process.env.SURV_WORKER_KEY ||= newKey();

  const root = process.cwd();
  // turbopackIgnore: runtime paths; tracing them pulls in .venv-surv (its symlinks break the build)
  const venv = path.join(/* turbopackIgnore: true */ root, ".venv-surv", process.platform === "win32" ? "Scripts/python.exe" : "bin/python");
  const py = process.env.SURV_PYTHON || (existsSync(venv) ? venv : process.platform === "win32" ? "python" : "python3");
  const site = `http://127.0.0.1:${process.env.PORT || (process.env.NODE_ENV === "production" ? 2000 : 3000)}`;

  const run = () => {
    if (!w.wanted) return;
    const started = Date.now();
    // stdin stays open as a lifeline: the counter exits by itself when this server goes away
    const p = spawn(py, [path.join(/* turbopackIgnore: true */ root, "edge", "edge_counter.py"), site, process.env.SURV_WORKER_KEY!], {
      stdio: ["pipe", "inherit", "inherit"], env: { ...process.env, PYTHONUNBUFFERED: "1" },
    });
    w.proc = p;
    p.on("error", e => console.error(`[surv] cannot start ${py}: ${e.message} — install Python 3.10+ and ultralytics`));
    p.on("close", code => {
      w.proc = null;
      if (!w.wanted) { console.log("[surv] people counter stopped"); return; }
      const wait = Date.now() - started < 20_000 ? 300_000 : 10_000; // crashed at start (missing packages?) → retry slowly
      console.error(`[surv] people counter stopped (code ${code}); restarting in ${wait / 1000} s`);
      w.timer = setTimeout(run, wait);
    });
  };
  run();
}

export function stopSurvWorker() {
  const w = g.survWorker;
  if (!w) return;
  w.wanted = false;
  clearTimeout(w.timer);
  w.proc?.kill();
}
