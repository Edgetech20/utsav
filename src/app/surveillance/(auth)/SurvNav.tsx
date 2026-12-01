"use client";

import { Cctv, MonitorPlay, Users, Siren, BarChart2, Map, Camera, Settings, Tv } from "lucide-react";
import type { SessionUser } from "@/lib/auth";
import CampNav from "@/app/camp/(auth)/CampNav";

export type SurvAction = "monitor" | "mobilise" | "manage";
export const survCan = (user: SessionUser, action: SurvAction) =>
  user.role === "super" || user.permissions.some(p => p.resource === "surveillance" && p.action === action);

export default function SurvNav({ user, eventTitle, children }: { user: SessionUser; eventTitle: string; children: React.ReactNode }) {
  const manage = survCan(user, "manage");
  return (
    <CampNav user={user} eventTitle={eventTitle} module={{
      name: "Surveillance", icon: Cctv, home: "/surveillance", login: "/login",
      roleLabel: user.role === "super" ? "Super Admin" : user.roles.join(" · ") || "Member",
      sections: [
        { label: "", links: [
          { label: "Control room", href: "/surveillance",            icon: MonitorPlay, visible: true },
          { label: "TV mode",      href: "/surveillance/display",    icon: Tv,          visible: true },
          { label: "Volunteers",   href: "/surveillance/volunteers", icon: Users,       visible: true },
          { label: "Alarms",       href: "/surveillance/alerts",     icon: Siren,       visible: true },
          { label: "Reports",      href: "/surveillance/reports",    icon: BarChart2,   visible: true },
        ] },
        { label: "Manage", links: [
          { label: "Map & zones", href: "/surveillance/manage/map",     icon: Map,      visible: manage },
          { label: "Cameras",     href: "/surveillance/manage/cameras", icon: Camera,   visible: manage },
          { label: "Settings",    href: "/surveillance/settings",       icon: Settings, visible: manage },
        ] },
      ],
    }}>{children}</CampNav>
  );
}
