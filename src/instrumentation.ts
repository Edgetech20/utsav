export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  (await import("./lib/survWorker")).bootSurvWorker();
  (await import("./lib/sysMetrics")).startSampler();
}
