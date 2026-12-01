// What the people counter last told us, kept in memory (one server process; refilled within ~3 s after a restart).
type Conn = { ok: boolean; error: string | null; at: number };
// downloadedAt / scriptAt / rejectedAt: setup progress shown to the admin when the counter never checks in
type Live = { counterAt: number; cams: Map<number, Conn>; downloadedAt: number; scriptAt: number; rejectedAt: number };
const g = globalThis as unknown as { survLive?: Live };
export const survLive = (g.survLive ??= { counterAt: 0, cams: new Map(), downloadedAt: 0, scriptAt: 0, rejectedAt: 0 });
