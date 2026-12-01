import type { Metadata, Viewport } from "next";
import { cookies } from "next/headers";
import { db } from "@/lib/db";
import { can, getVolunteerByToken, VOL_COOKIE } from "@/lib/auth";
import VolApp from "./VolApp";

export const metadata: Metadata = { title: "Volunteer App", manifest: "/app.webmanifest" };
export const viewport: Viewport = { themeColor: "#1a1a2e" };

// Volunteer app: ID + PIN sign-in, then their card and the modules their department's role allows.
export default async function AppPage() {
  const [user, rows] = await Promise.all([
    getVolunteerByToken((await cookies()).get(VOL_COOKIE)?.value), // volunteer session only — staff login is separate
    db.setting.findMany({ where: { key: { in: ["event_title", "event_title_sub"] } } }),
  ]);
  const s = Object.fromEntries(rows.map(r => [r.key, r.value]));
  const event = [s.event_title, s.event_title_sub].filter(Boolean).join(" ") || "Volunteer";

  if (!user) return <VolApp event={event} />;

  const v = await db.volunteer.findUnique({ where: { id: user.volunteerId }, include: { department: true } });
  if (!v) return <VolApp event={event} />;
  const leader = v.isLeader ? null : await db.volunteer.findFirst({ where: { departmentId: v.departmentId, isLeader: true }, select: { name: true, mobile: true } });

  return (
    <VolApp event={event} me={{
      name: v.name, code: v.code, mobile: v.mobile, department: v.department.name,
      isLeader: v.isLeader, leader,
      canGate: can(user, "parking", "gate"), // Gate tab = parking gate desk, built into the app
      canParking: can(user, "parking", "view"), // leaders see live lot occupancy on Home
      gateLotId: v.isLeader ? null : v.gateLotId, // posted by their leader → Gate "I am at" locked (leaders choose freely)
    }} />
  );
}
