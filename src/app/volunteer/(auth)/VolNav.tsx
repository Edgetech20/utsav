"use client";

import { BadgeCheck, LayoutDashboard, Users, Building2, Settings, ClipboardCheck, Radio } from "lucide-react";
import type { SessionUser } from "@/lib/auth";
import CampNav from "@/app/camp/(auth)/CampNav";

const volCan = (user: SessionUser, action: string, resource = "volunteer") =>
  user.role === "super" || user.permissions.some(p => p.resource === resource && p.action === action);
export const volCanEdit   = (user: SessionUser) => volCan(user, "edit");
export const volCanDelete = (user: SessionUser) => volCan(user, "delete");
export const volCanLeader = (user: SessionUser) => volCan(user, "leader");
export const volCanAttend = (user: SessionUser) => volCan(user, "attendance");

export default function VolNav({ user, eventTitle, children }: { user: SessionUser; eventTitle: string; children: React.ReactNode }) {
  const edit = volCanEdit(user);
  return (
    <CampNav user={user} eventTitle={eventTitle} module={{
      name: "Volunteers", icon: BadgeCheck, home: "/volunteer", login: "/login",
      roleLabel: user.role === "super" ? "Super Admin" : edit ? "Volunteer Admin" : "Viewer",
      sections: [
        { label: "", links: [
          { label: "Dashboard",  href: "/volunteer",      icon: LayoutDashboard, visible: true },
          { label: "Volunteers", href: "/volunteer/list", icon: Users,           visible: true },
          { label: "Attendance", href: "/volunteer/attendance", icon: ClipboardCheck, visible: true },
        ] },
        { label: "Manage", links: [
          { label: "Departments", href: "/volunteer/departments", icon: Building2, visible: edit },
          { label: "Walkie-Talkie", href: "/volunteer/radio",     icon: Radio,     visible: !user.volunteerId && !user.appAdmin && volCan(user, "manage", "radio") },
          { label: "Settings",    href: "/volunteer/settings",    icon: Settings,  visible: edit },
        ] },
      ],
    }}>{children}</CampNav>
  );
}
