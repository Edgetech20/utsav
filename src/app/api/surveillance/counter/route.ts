import { NextRequest, NextResponse } from "next/server";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { requirePerm } from "@/lib/auth";
import { newKey } from "@/lib/survDb";
import { survLive } from "@/lib/survLive";

/**
 * People counter for a PC on the cameras' network.
 *   ?file=py  the counter script itself (public: holds no secrets)
 *   (none)    Windows starter .bat with this site's address and the counter key filled in (managers only)
 */
export async function GET(req: NextRequest) {
  if (req.nextUrl.searchParams.get("file") === "py") {
    survLive.scriptAt = Date.now();
    const py = await readFile(path.join(process.cwd(), "edge", "edge_counter.py"));
    return new NextResponse(new Uint8Array(py), { headers: { "Content-Type": "text/x-python; charset=utf-8", "Cache-Control": "no-store" } });
  }
  const { err } = await requirePerm(req, "surveillance", "manage");
  if (err) return err;
  process.env.SURV_WORKER_KEY ||= newKey();
  survLive.downloadedAt = Date.now();
  // the address in that PC's browser bar (?site=, sent by the page): tunnels and proxies hide it from the server
  const asked = req.nextUrl.searchParams.get("site") ?? "";
  const site = /^https?:\/\/[\w.-]+(:\d+)?$/.test(asked) ? asked : req.nextUrl.origin;
  const bat = [
    "@echo off",
    "title People counter",
    'cd /d "%~dp0"',
    `set SITE=${site}`,
    `set KEY=${process.env.SURV_WORKER_KEY}`,
    "python --version >nul 2>&1 || (echo Python is not installed. Install Python 3.10 or newer, tick \"Add python.exe to PATH\", then double-click this file again. & start https://www.python.org/downloads/ & pause & exit /b)",
    "python -c \"import ultralytics\" >nul 2>&1 || (echo Installing the people counter - one time, takes a few minutes... & python -m pip install ultralytics || (pause & exit /b))",
    "echo Getting the latest counter...",
    "powershell -NoProfile -Command \"Invoke-WebRequest -UseBasicParsing -Headers @{'X-Tunnel-Skip-AntiPhishing-Page'='true'} '%SITE%/api/surveillance/counter?file=py' -OutFile edge_counter.py\" || (echo Cannot reach %SITE% & pause & exit /b)",
    "echo.",
    "echo Counting. Keep this window open - closing it stops the cameras.",
    "python edge_counter.py %SITE% %KEY% --show",
    "pause",
    "",
  ].join("\r\n");
  return new NextResponse(bat, {
    headers: { "Content-Type": "application/octet-stream", "Content-Disposition": 'attachment; filename="people-counter.bat"', "Cache-Control": "no-store" },
  });
}
