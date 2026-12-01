"use client";

import { Car, Gauge, ListChecks, ScanLine, ParkingSquare, Settings, MessageCircle } from "lucide-react";
import type { SessionUser } from "@/lib/auth";
import CampNav from "@/app/camp/(auth)/CampNav";

export const parkCan = (user: SessionUser, action: "allocate" | "gate" | "manage") =>
  user.role === "super" || user.permissions.some(p => p.resource === "parking" && p.action === action);

export default function ParkNav({ user, eventTitle, children }: { user: SessionUser; eventTitle: string; children: React.ReactNode }) {
  const manage = parkCan(user, "manage");
  return (
    <CampNav user={user} eventTitle={eventTitle} module={{
      name: "Parking", icon: Car, home: "/parking", login: "/login",
      roleLabel: user.role === "super" ? "Super Admin" : user.roles.join(" · ") || "Member",
      sections: [
        { label: "", links: [
          { label: "Live board", href: "/parking",          icon: Gauge,      visible: true },
          { label: "Vehicles",   href: "/parking/vehicles", icon: ListChecks, visible: true },
          { label: "Gate",       href: "/parking/gate",     icon: ScanLine,   visible: parkCan(user, "gate") },
          { label: "WhatsApp",   href: "/parking/whatsapp", icon: MessageCircle, visible: true },
        ] },
        { label: "Manage", links: [
          { label: "Lots",     href: "/parking/lots",     icon: ParkingSquare, visible: manage },
          { label: "Settings", href: "/parking/settings", icon: Settings,      visible: manage },
        ] },
      ],
    }}>{children}</CampNav>
  );
}
