// Starts the people counter (edge/edge_counter.py) next to the web server, so cameras added on the
// site are counted with no other setup. It reads the camera list from /api/surveillance/ingest
// using SURV_WORKER_KEY: from .env when set, else a fresh random key per server start.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { newKey } from "@/lib/survDb";

export function startSurvWorker() {
  const g = globalThis as unknown as { survWorker?: boolean };
  if (g.survWorker || process.env.SURV_WORKER === "off") return;
  g.survWorker = true;
  process.env.SURV_WORKER_KEY ||= newKey();

  const root = process.cwd();
  // turbopackIgnore: runtime paths; tracing them pulls in .venv-surv (its symlinks break the build)
  const venv = path.join(/* turbopackIgnore: true */ root, ".venv-surv", process.platform === "win32" ? "Scripts/python.exe" : "bin/python");
  const py = process.env.SURV_PYTHON || (existsSync(venv) ? venv : process.platform === "win32" ? "python" : "python3");
  const site = `http://127.0.0.1:${process.env.PORT || (process.env.NODE_ENV === "production" ? 2000 : 3000)}`;

  const run = () => {
    const started = Date.now();
    // stdin stays open as a lifeline: the counter exits by itself when this server goes away
    const p = spawn(py, [path.join(/* turbopackIgnore: true */ root, "edge", "edge_counter.py"), site, process.env.SURV_WORKER_KEY!], {
      stdio: ["pipe", "inherit", "inherit"], env: { ...process.env, PYTHONUNBUFFERED: "1" },
    });
    p.on("error", e => console.error(`[surv] cannot start ${py}: ${e.message} — install Python 3.10+ and ultralytics`));
    p.on("close", code => {
      const wait = Date.now() - started < 20_000 ? 300_000 : 10_000; // crashed at start (missing packages?) → retry slowly
      console.error(`[surv] people counter stopped (code ${code}); restarting in ${wait / 1000} s`);
      setTimeout(run, wait);
    });
  };
  run();
}
