// Staff login lookups (session → user → roles → permissions: ~5 queries) cached briefly, since every API call
// and page needs one. Any login / logout / user / role change clears it (logChange calls clearAuthCache).
const TTL_MS = 15_000;
const MAX = 5_000; // random bad tokens can't grow it forever

type Entry<T> = { v: T; at: number };
const g = globalThis as unknown as { authCache?: Map<string, Entry<unknown>> };
const cache = (g.authCache ??= new Map());

export async function cachedAuth<T>(token: string, load: () => Promise<T>): Promise<T> {
  const hit = cache.get(token);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.v as T;
  const v = await load();
  if (cache.size >= MAX) cache.clear();
  cache.set(token, { v, at: Date.now() });
  return v;
}

export function clearAuthCache() { cache.clear(); }
