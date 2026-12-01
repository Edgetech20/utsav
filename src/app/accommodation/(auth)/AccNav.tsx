"use client";

import { BedDouble, LayoutDashboard, Inbox, ConciergeBell, BarChart2, DoorOpen, Settings, MessageCircle } from "lucide-react";
import type { SessionUser } from "@/lib/auth";
import CampNav from "@/app/camp/(auth)/CampNav";

export const accCan = (user: SessionUser, action: "allocate" | "checkin" | "manage") =>
  user.role === "super" || user.permissions.some(p => p.resource === "accommodation" && p.action === action);

export default function AccNav({ user, eventTitle, children }: { user: SessionUser; eventTitle: string; children: React.ReactNode }) {
  const manage = accCan(user, "manage");
  return (
    <CampNav user={user} eventTitle={eventTitle} module={{
      name: "Accommodation", icon: BedDouble, home: "/accommodation", login: "/login",
      roleLabel: user.role === "super" ? "Super Admin" : user.roles.join(" · ") || "Member",
      sections: [
        { label: "", links: [
          { label: "Rooms",    href: "/accommodation",          icon: LayoutDashboard, visible: true },
          { label: "Requests", href: "/accommodation/requests", icon: Inbox,           visible: true },
          { label: "Desk",     href: "/accommodation/desk",     icon: ConciergeBell,   visible: accCan(user, "checkin") },
          { label: "Reports",  href: "/accommodation/reports",  icon: BarChart2,       visible: true },
          { label: "WhatsApp", href: "/accommodation/whatsapp", icon: MessageCircle,   visible: true },
        ] },
        { label: "Manage", links: [
          { label: "Buildings & Rooms", href: "/accommodation/manage", icon: DoorOpen, visible: manage },
          { label: "Settings",          href: "/accommodation/settings", icon: Settings, visible: manage },
        ] },
      ],
    }}>{children}</CampNav>
  );
}
