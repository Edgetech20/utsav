import { db } from "@/lib/db";
import { clearAuthCache } from "@/lib/authCache";

/** Write an audit log entry. Fire-and-forget safe — errors are swallowed. */
export async function logChange(
  email: string,
  action: string,
  resource: string,
  detail?: Record<string, unknown>,
  ip?: string,
): Promise<void> {
  // login / logout / user / role changes: permissions must apply on the next request, not after the cache TTL
  if (resource === "auth" || /^(user|role|roles):/.test(resource)) clearAuthCache();
  try {
    await db.changeLog.create({
      data: {
        email,
        action,
        resource,
        detail: detail ? JSON.stringify(detail) : null,
        ip: ip ?? null,
      },
    });
  } catch {
    // Non-critical — never break the main flow
  }
}
