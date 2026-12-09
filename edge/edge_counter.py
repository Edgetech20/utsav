"""
People counter. The web server starts this by itself (src/lib/survWorker.ts) — nothing to run by hand.

It asks the site which cameras exist (Surveillance → Manage → Cameras), opens each camera's RTSP
stream, counts people with YOLO every few seconds and posts the numbers back, plus a small
preview picture per camera every 10 s for the panel. A camera added or changed on the site is
picked up within a few seconds.

Needs once on the server:  python3 -m pip install ultralytics   (deploy.sh does this in .venv-surv)
By hand, for checking:     python edge_counter.py <site url> <SURV_WORKER_KEY> [--show]
                           --show opens a window per camera with the people boxes drawn.
Tuning (env): SURV_CONFIDENCE (0.35), SURV_MODEL (yolo11n.pt; yolo11s.pt with a GPU), SURV_SNAPSHOT_S (10, 0 = off)
"""
import json, os, ssl, sys, threading, time, urllib.request

os.environ.setdefault("OPENCV_FFMPEG_CAPTURE_OPTIONS", "rtsp_transport;tcp")  # TCP: no grey/smeared frames over Wi-Fi / internet
import cv2

ARGS = [a for a in sys.argv[1:] if not a.startswith("--")]
if len(ARGS) < 2:
    sys.exit("usage: python edge_counter.py <site url> <key> [--show]")
SITE, KEY = ARGS[0].rstrip("/"), ARGS[1]
EVERY_S = 3
IDLE_S = 30
SNAP_S = float(os.environ.get("SURV_SNAPSHOT_S", 10))
CONF = float(os.environ.get("SURV_CONFIDENCE", 0.35))  # calibration knob: lower finds more far/dark people, more false hits
SHOW = "--show" in sys.argv


def lifeline():
    """Started by the web server with stdin as a pipe: when the server stops, stdin closes and so do we."""
    if sys.stdin and not sys.stdin.isatty():
        sys.stdin.read()
        os._exit(0)


class Stream:
    """Keeps only the newest frame; reconnects on its own when the camera drops."""

    def __init__(self, name, url):
        self.name, self.url, self.frame, self.at, self.stopped, self.error = name, url, None, 0.0, False, None
        threading.Thread(target=self.run, daemon=True).start()

    def run(self):
        failing, fails = False, 0
        while not self.stopped:
            cap = cv2.VideoCapture(self.url, cv2.CAP_FFMPEG)
            if cap.isOpened():
                if failing:
                    print(f"[surv] {self.name}: connected")
                failing, fails = False, 0
            else:
                self.error = "Cannot open the stream — check IP, port, username, password and channel, and that this PC can reach that IP"
                if not failing:
                    print(f"[surv] {self.name}: cannot open {self.url.split('@')[-1]}; retrying")
                failing, fails = True, fails + 1
            while cap.isOpened() and not self.stopped:
                ok, f = cap.read()
                if not ok:
                    self.error = "Stream stopped sending video — reconnecting"
                    break
                self.frame, self.at, self.error = f, time.time(), None
            cap.release()
            # back off: a wrong password retried every few seconds makes Hikvision/Dahua lock this PC out (~30 min)
            wait = min(300, 5 * 2 ** min(fails, 6)) if fails else 5
            for _ in range(int(wait)):
                if self.stopped:
                    break
                time.sleep(1)

    def latest(self):
        return self.frame if time.time() - self.at < 10 else None  # stale = camera offline, send nothing


def post(path, data, ctype="application/json"):
    req = urllib.request.Request(f"{SITE}{path}", data=data, headers={"Authorization": f"Bearer {KEY}", "Content-Type": ctype, "X-Tunnel-Skip-AntiPhishing-Page": "true"})  # VS Code dev tunnels
    ctx = ssl._create_unverified_context() if "localhost" in SITE or "127.0.0.1" in SITE else None  # dev self-signed cert only
    with urllib.request.urlopen(req, timeout=10, context=ctx) as r:
        return json.loads(r.read())


def send_snapshot(cid, frame):
    h, w = frame.shape[:2]
    if w > 640:
        frame = cv2.resize(frame, (640, int(h * 640 / w)))
    ok, jpg = cv2.imencode(".jpg", frame, [cv2.IMWRITE_JPEG_QUALITY, 60])
    if ok:
        try:
            post(f"/api/surveillance/snapshot?cameraId={cid}", jpg.tobytes(), "image/jpeg")
        except Exception as e:
            print("[surv] preview send failed:", e)


def sync(streams, cams):
    """Follow the site's camera list: open new cameras, reopen changed ones, close removed ones."""
    want = {c["id"]: c for c in cams if c.get("url")}
    for cid in list(streams):
        if cid not in want or want[cid]["url"] != streams[cid].url:
            s = streams.pop(cid)
            s.stopped = True
            if SHOW:
                cv2.destroyWindow(s.name)
    for cid, c in want.items():
        if cid not in streams:
            streams[cid] = Stream(f"{c['name']} (#{cid})", c["url"])
            print(f"[surv] counting {streams[cid].name} → {c['url'].split('@')[-1]}")


def main():
    threading.Thread(target=lifeline, daemon=True).start()
    model, streams, snapped, down = None, {}, {}, False
    print(f"[surv] people counter → {SITE}")
    while True:
        t0, samples = time.time(), []
        if streams and model is None:  # load the model only once there is a camera to count
            from ultralytics import YOLO
            model = YOLO(os.environ.get("SURV_MODEL", "yolo11n.pt"))  # downloads on first run
        for cid, s in streams.items():
            frame = s.latest()
            if frame is None:
                continue
            res = model(frame, classes=[0], conf=CONF, verbose=False)[0]  # class 0 = person
            # ponytail: counts the whole frame; count-area polygon and gate in/out (tracking) come later
            samples.append({"cameraId": cid, "inside": len(res.boxes)})
            due = SNAP_S and time.time() - snapped.get(cid, 0) >= SNAP_S
            if SHOW or due:
                drawn = res.plot()
                if SHOW:
                    cv2.imshow(s.name, drawn)
                if due:
                    snapped[cid] = time.time()
                    send_snapshot(cid, drawn)
        if SHOW:
            cv2.waitKey(1)
        try:
            status = [{"cameraId": cid, "ok": s.latest() is not None, "error": s.error} for cid, s in streams.items()]
            body = post("/api/surveillance/ingest", json.dumps({"version": "counter-3", "samples": samples, "status": status}).encode())
            if down:
                print("[surv] site reachable again")
            down = False
            sync(streams, body.get("cameras", []))
        except Exception as e:  # site restarting: keep counting, try again next tick
            if not down:
                print("[surv] send failed:", e)
            down = True
        # no camera yet: just check for new ones every 30 s (every 3 s was ~20 requests/min to the site for nothing)
        time.sleep(max(0, (EVERY_S if streams else IDLE_S) - (time.time() - t0)))


if __name__ == "__main__":
    main()
