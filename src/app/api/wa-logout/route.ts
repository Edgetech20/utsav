import { NextRequest, NextResponse } from "next/server";
import { getSessionUser, can } from "@/lib/auth";

export async function POST(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Unauthorised" }, { status: 401 });
  if (!can(user, "whatsapp", "edit")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const logout = (globalThis as any).__waLogout;
  if (!logout) return NextResponse.json({ error: "The WhatsApp bot only runs on the server (utsav-start.js), not under next dev" }, { status: 503 });
  await logout();
  return NextResponse.json({ ok: true });
}
