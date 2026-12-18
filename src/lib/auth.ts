import { NextRequest } from "next/server";
import { cookies } from "next/headers";
import { db } from "@/lib/db";
import { splitPerm } from "@/lib/permissions";
import { cachedAuth } from "@/lib/authCache";

export type SessionUser = {
  email: string;
  name: string | null;
  role: string;
  roles: string[];
  permissions: Array<{ resource: string; action: string }>;
  volunteerId?: number; // set when signed in through the volunteer app (ID + PIN)
  appAdmin?: boolean;   // super admin signed in to the volunteer app with their ADM-xxx ID: app-only powers, never site-wide super
};


// Staff and the volunteer app sign in separately, each with its own cookie
export const STAFF_COOKIE = "admin_session";
export const VOL_COOKIE = "vol_session";

/** Volunteer app session → user whose permissions come from their department's role. */
export async function getVolunteerByToken(token: string | undefined): Promise<SessionUser | null> {
  if (!token) return null;
  const s = await db.volSession.findUnique({
    where: { token },
    include: {
      volunteer: { include: { department: { include: { role: { include: { permissions: true } } } } } },
      admin: { select: { email: true, name: true, role: true, appCode: true } },
    },
  });
  if (!s) return null;
  if (s.expiresAt < new Date()) {
    await db.volSession.delete({ where: { token } }).catch(() => {});
    return null;
  }
  if (s.adminEmail) {
    const a = s.admin;
    if (!a || a.role !== "super" || !a.appCode) return null; // no longer super admin → app login ends
    return { email: `volunteer:${a.appCode}`, name: a.name || a.email.split("@")[0], role: "volunteer", roles: [], permissions: [], appAdmin: true }; // walkie-talkie only, for now
  }
  const { volunteer: v } = s;
  if (!v) return null;
  const role = v.department.isActive ? v.department.role : null; // inactive department = no access
  return {
    email: `volunteer:${v.code}`, // shown in change log; not a real address
    name: v.name,
    role: "volunteer",
    roles: role ? [role.name] : [],
    permissions: (role?.permissions ?? []).map(p => splitPerm(p.perm)),
    volunteerId: v.id,
  };
}

/** Resolve a session token to the user with permissions flattened from their roles. */
export async function getUserByToken(token: string | undefined): Promise<SessionUser | null> {
  if (!token) return null;
  return cachedAuth(token, () => loadUser(token));
}

async function loadUser(token: string): Promise<SessionUser | null> {
  const session = await db.adminSession.findUnique({
    where: { token },
    include: { user: { include: {
      roles: { include: { role: { include: { permissions: true } } } },
    } } },
  });

  if (!session) return null;

  if (session.expiresAt < new Date()) {
    await db.adminSession.delete({ where: { token } }).catch(() => {});
    return null;
  }

  const { user } = session;
  const keys = new Set(user.roles.flatMap(ur => ur.role.permissions.map(rp => rp.perm)));

  return {
    email: user.email,
    name: user.name,
    role: user.role,
    roles: user.roles.map(ur => ur.role.name),
    permissions: [...keys].map(splitPerm),
  };
}

/** API routes: staff session, else volunteer-app session (so volunteers can use their department's modules). */
export async function getSessionUser(req: NextRequest): Promise<SessionUser | null> {
  return (await getUserByToken(req.cookies.get(STAFF_COOKIE)?.value))
    ?? getVolunteerByToken(req.cookies.get(VOL_COOKIE)?.value);
}

/** Server components / layouts: same lookup as getSessionUser, from the request cookies. */
export async function currentUser(): Promise<SessionUser | null> {
  const jar = await cookies();
  return (await getUserByToken(jar.get(STAFF_COOKIE)?.value)) ?? getVolunteerByToken(jar.get(VOL_COOKIE)?.value);
}

/**
 * Returns true if the user can perform the given action on the resource.
 * - Super role always returns true.
 * - "view" is granted by any permission on the resource (you can't act on what you can't see).
 * - Every other action must be granted exactly — "edit" does NOT imply "delete".
 */
export function can(user: SessionUser, resource: string, action: string): boolean {
  if (user.role === "super") return true;
  return user.permissions.some(p => p.resource === resource && (action === "view" || p.action === action));
}

/**
 * Form-specific permission check: checks form:[slug] first, falls back to global "forms".
 */
export function canForm(user: SessionUser, slug: string, action: string): boolean {
  if (user.role === "super") return true;
  return can(user, `form:${slug}`, action) || can(user, "forms", action);
}

/** Extract client IP from request headers. */
export function getIp(req: NextRequest): string {
  return req.headers.get("x-forwarded-for")?.split(",")[0].trim()
    ?? req.headers.get("x-real-ip")
    ?? "unknown";
}

/** Session + permission check for API routes: returns `{ user }` or `{ err }` (401/403 response). */
export async function requirePerm(req: NextRequest, resource: string, action: string):
  Promise<{ user: SessionUser; err?: undefined } | { user?: undefined; err: Response }> {
  const user = await getSessionUser(req);
  if (!user) return { err: Response.json({ error: "Unauthorised" }, { status: 401 }) };
  if (!can(user, resource, action)) return { err: Response.json({ error: "Forbidden" }, { status: 403 }) };
  return { user };
}
