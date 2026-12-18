"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  LayoutDashboard, Wifi, Users, LogOut, LayoutGrid,
  MessageSquare, ImageIcon, Menu, X, QrCode, Settings, ClipboardList, Globe, CalendarDays, History, ShieldCheck, Tent, BadgeCheck, BedDouble, Car, Cctv, KeyRound, ChevronLeft, ChevronRight, Activity,
} from "lucide-react";
import { ToastProvider } from "./toast";
import { C, useDesktop } from "./ui";
import type { SessionUser } from "@/lib/auth";
import { isScopedCaller } from "@/lib/permissions";

type NavItem = { label: string; sub?: string; href: string; icon: React.ElementType; resource: string | null };

const NAV_GROUPS: Array<{ label: string; items: NavItem[] }> = [
  {
    label: "Overview",
    items: [
      { label: "Dashboard",      href: "/admin/dashboard",             icon: LayoutDashboard, resource: null },
      { label: "Location Stats", href: "/admin/dashboard/detailstats", icon: Globe,            resource: null },
    ],
  },
  {
    label: "Registrations",
    items: [
      { label: "RSVP",     href: "/admin/dashboard/rsvp",     icon: Users,          resource: "rsvp" },
      { label: "Feedback", href: "/admin/dashboard/feedback", icon: MessageSquare,  resource: "feedback" },
    ],
  },
  {
    label: "Content",
    items: [
      { label: "Attractions", href: "/admin/dashboard/attractions", icon: ImageIcon,    resource: "attractions" },
      { label: "Programme",   href: "/admin/dashboard/programme",  icon: CalendarDays, resource: "programme" },
    ],
  },
  {
    label: "Operations",
    items: [
      { label: "Forms",     href: "/admin/dashboard/forms",     icon: ClipboardList, resource: "forms" },
      { label: "QR Codes",  href: "/admin/dashboard/qr",        icon: QrCode,        resource: "qr" },
      { label: "WhatsApp",  sub: "Bot management and message delivery", href: "/admin/dashboard/whatsapp",  icon: Wifi, resource: "whatsapp" },
    ],
  },
  {
    label: "Modules",
    items: [
      { label: "Medical Camp →", href: "/camp", icon: Tent, resource: "camp" },
      { label: "Volunteers →",   href: "/volunteer", icon: BadgeCheck, resource: "volunteer" },
      { label: "Accommodation →", href: "/accommodation", icon: BedDouble, resource: "accommodation" },
      { label: "Parking →",       href: "/parking",       icon: Car,       resource: "parking" },
      { label: "Surveillance →",  href: "/surveillance",  icon: Cctv,      resource: "surveillance" },
    ],
  },
  {
    label: "Admin",
    items: [
      { label: "Users",      href: "/admin/dashboard/users",     icon: ShieldCheck, resource: "users" },
      { label: "Roles",      href: "/admin/dashboard/roles",     icon: KeyRound,    resource: "users" }, // super-only via "users"
      { label: "System Load", href: "/admin/dashboard/system",   icon: Activity,    resource: "system" }, // super-only (nobody else holds "system")
      { label: "Change Log", href: "/admin/dashboard/changelog", icon: History,     resource: "changelog" },
      { label: "Settings",   href: "/admin/dashboard/settings",  icon: Settings,    resource: "settings" },
    ],
  },
];

const ALL_NAV = NAV_GROUPS.flatMap(g => g.items);

const SIDEBAR_W   = 232;
const COLLAPSED_W = 60;
const LS_KEY      = "admin_sidebar_collapsed";

// Overview pages (resource null) show everyone's RSVP data — callers only get their own list
const CALLER_HOME = "/admin/dashboard/rsvp";

function userCan(user: SessionUser, resource: string | null): boolean {
  if (resource === null) return !isScopedCaller(user);
  if (user.role === "super") return true;
  if (resource === "users") return false; // always super-only
  // any permission on a module shows its link (view is implied by every action)
  return user.permissions.some(p => p.resource === resource || (resource === "forms" && p.resource.startsWith("form:")));
}

export default function Sidebar({ children, eventTitle, user }: {
  children: React.ReactNode;
  eventTitle: string;
  user: SessionUser;
}) {
  const pathname  = usePathname();
  const router    = useRouter();
  const desktop = useDesktop(null);
  const [drawerOpen, setDrawer] = useState(false);
  // open by default, remembered per browser (read on first render: only shown once `desktop` is known, so no mismatch)
  const [collapsed, setCollapsed] = useState(() => { try { return localStorage.getItem(LS_KEY) === "1"; } catch { return false; } });
  function toggleCollapse() {
    setCollapsed(prev => {
      try { localStorage.setItem(LS_KEY, prev ? "0" : "1"); } catch {}
      return !prev;
    });
  }

  useEffect(() => { setDrawer(false); }, [pathname]);

  // Callers landing on an overview page (e.g. right after login) go to their RSVP list
  useEffect(() => {
    const page = ALL_NAV.find(i => i.href === pathname);
    if (page?.resource === null && isScopedCaller(user)) router.replace(CALLER_HOME);
  }, [pathname, user, router]);

  async function logout() {
    await fetch("/api/admin-login", { method: "DELETE" });
    window.location.assign("/login");
  }

  const currentNav   = ALL_NAV.find(n => n.href === pathname);
  const currentLabel = currentNav?.label ?? "Dashboard";
  const currentSub   = currentNav?.sub;

  function NavItem({ label, href, icon: Icon, onClick, compact }: { label: string; href: string; icon: React.ElementType; onClick?: () => void; compact?: boolean }) {
    const active = pathname === href;
    return (
      <Link
        href={href}
        prefetch={false} // ~20 nav links each preloading = ~20 server renders per page view
        onClick={onClick}
        title={compact ? label : undefined}
        aria-label={compact ? label : undefined}
        style={{
          display: "flex", alignItems: "center", gap: compact ? 0 : 9,
          justifyContent: compact ? "center" : "flex-start",
          padding: compact ? "9px 0" : "8px 12px", borderRadius: 8, textDecoration: "none",
          fontSize: 13, fontWeight: active ? 600 : 500,
          color: active ? C.text : C.textSub,
          background: active ? C.goldBg : "transparent",
          borderLeft: compact ? "none" : `3px solid ${active ? C.gold : "transparent"}`,
          transition: "background 0.12s, color 0.12s",
          marginLeft: compact ? 0 : -3,
        }}
      >
        <Icon size={15} color={active ? C.gold : C.textMuted} strokeWidth={active ? 2.2 : 1.8} />
        {!compact && label}
      </Link>
    );
  }

  function NavBody({ onItemClick, compact }: { onItemClick?: () => void; compact?: boolean }) {
    return (
      <nav style={{ flex: 1, padding: "12px 10px", display: "flex", flexDirection: "column", gap: 4, overflowY: "auto" }}>
        {NAV_GROUPS.map(group => {
          const visible = group.items.filter(item => userCan(user, item.resource));
          if (!visible.length) return null;
          return (
            <div key={group.label} style={{ marginBottom: 4 }}>
              {compact
                ? <div style={{ height: 1, background: C.border, margin: "6px 10px 10px" }} />
                : <p style={{
                    fontSize: 10, fontWeight: 700, color: C.textMuted,
                    letterSpacing: "0.09em", textTransform: "uppercase",
                    padding: "6px 15px 4px", margin: 0,
                  }}>
                    {group.label}
                  </p>}
              {visible.map(item => (
                <NavItem key={item.href} {...item} onClick={onItemClick} compact={compact} />
              ))}
            </div>
          );
        })}
      </nav>
    );
  }

  const displayName = user.name || user.email.split("@")[0];
  const initials = displayName.slice(0, 2).toUpperCase();

  const Logo = (
    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
      <div style={{
        width: 34, height: 34, borderRadius: 9, flexShrink: 0,
        background: "linear-gradient(135deg,#1a1a2e,#16213e)",
        display: "flex", alignItems: "center", justifyContent: "center",
        fontSize: 14, fontWeight: 700, color: C.gold,
      }}>
        {eventTitle.charAt(0)}
      </div>
      <div>
        <p style={{ fontSize: 13, fontWeight: 700, color: C.text, lineHeight: 1.2, margin: 0 }}>{eventTitle}</p>
        <p style={{ fontSize: 10, color: C.textMuted, marginTop: 1 }}>Admin Panel</p>
      </div>
    </div>
  );

  const LogoMark = (
    <div title={eventTitle} style={{
      width: 34, height: 34, borderRadius: 9,
      background: "linear-gradient(135deg,#1a1a2e,#16213e)",
      display: "flex", alignItems: "center", justifyContent: "center",
      fontSize: 14, fontWeight: 700, color: C.gold,
    }}>
      {eventTitle.charAt(0)}
    </div>
  );

  const iconBtn: React.CSSProperties = { background: "transparent", border: "none", cursor: "pointer", padding: 6, borderRadius: 6, color: C.textMuted, display: "flex", alignItems: "center" };

  const CompactBottomBar = (
    <div style={{ padding: "10px 0", borderTop: `1px solid ${C.border}`, display: "flex", flexDirection: "column", alignItems: "center", gap: 8 }}>
      <div title={displayName} style={{
        width: 30, height: 30, borderRadius: "50%",
        background: "linear-gradient(135deg,#1a1a2e,#16213e)",
        display: "flex", alignItems: "center", justifyContent: "center",
        fontSize: 11, fontWeight: 700, color: C.gold,
      }}>
        {initials}
      </div>
      <a href="/login" title="Switch module" aria-label="Switch module" style={iconBtn}><LayoutGrid size={14} /></a>
      <button onClick={logout} title="Sign out" aria-label="Sign out" style={iconBtn}><LogOut size={14} /></button>
      <button onClick={toggleCollapse} title="Expand sidebar" aria-label="Expand sidebar" style={{ ...iconBtn, background: "#F1F5F9", color: C.textSub }}>
        <ChevronRight size={14} />
      </button>
    </div>
  );

  const BottomBar = (
    <div style={{ padding: "10px 12px", borderTop: `1px solid ${C.border}` }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <div style={{
            width: 30, height: 30, borderRadius: "50%",
            background: "linear-gradient(135deg,#1a1a2e,#16213e)",
            display: "flex", alignItems: "center", justifyContent: "center",
            fontSize: 11, fontWeight: 700, color: C.gold, flexShrink: 0,
          }}>
            {initials}
          </div>
          <div>
            <p style={{ fontSize: 12, fontWeight: 600, color: C.text, margin: 0, lineHeight: 1.2 }}>{displayName}</p>
            <p style={{ fontSize: 10, color: C.textMuted, margin: 0 }}>
              {user.role === "super" ? "Super Admin" : user.roles.join(" · ") || "Member"}
            </p>
          </div>
        </div>
        <a href="/login" title="Switch module" aria-label="Switch module"
          style={{ padding: 6, borderRadius: 6, color: C.textMuted, display: "flex", alignItems: "center" }}>
          <LayoutGrid size={15} />
        </a>
        <button
          onClick={logout}
          title="Sign out"
          style={{
            background: "transparent", border: "none", cursor: "pointer",
            padding: 6, borderRadius: 6, color: C.textMuted,
            display: "flex", alignItems: "center",
            transition: "color 0.15s",
          }}
        >
          <LogOut size={15} />
        </button>
        {desktop && (
          <button onClick={toggleCollapse} title="Collapse sidebar" aria-label="Collapse sidebar"
            style={{ ...iconBtn, background: "#F1F5F9", color: C.textSub }}>
            <ChevronLeft size={14} />
          </button>
        )}
      </div>
    </div>
  );

  const sideW = collapsed ? COLLAPSED_W : SIDEBAR_W;

  // Server / hydration render: width and collapsed state aren't known yet. Draw only the background, so the page
  // appears once in its final layout instead of mobile → desktop → collapsed (layout shift, CLS was 1.25).
  if (desktop === null) return <div style={{ minHeight: "100vh", background: C.bg }} />;

  return (
    <ToastProvider>
      <div className="admin-scroll" style={{
        display: "flex", minHeight: "100vh",
        background: C.bg, fontFamily: "system-ui, -apple-system, sans-serif",
      }}>

        {desktop && (
          <aside style={{
            width: sideW, position: "fixed", top: 0, left: 0, bottom: 0, zIndex: 20,
            background: C.surface, borderRight: `1px solid ${C.border}`,
            display: "flex", flexDirection: "column",
            transition: "width 0.2s ease", overflow: "hidden",
          }}>
            <div style={{ padding: collapsed ? "18px 0" : "18px 16px 14px", borderBottom: `1px solid ${C.border}`, display: "flex", justifyContent: collapsed ? "center" : "flex-start" }}>
              {collapsed ? LogoMark : Logo}
            </div>
            <NavBody compact={collapsed} />
            {collapsed ? CompactBottomBar : BottomBar}
          </aside>
        )}

        {!desktop && drawerOpen && (
          <>
            <div
              className="admin-overlay"
              onClick={() => setDrawer(false)}
              style={{ position: "fixed", inset: 0, zIndex: 30, background: "rgba(15,23,42,0.45)" }}
            />
            <aside className="admin-drawer" style={{
              position: "fixed", top: 0, left: 0, bottom: 0, width: 268, zIndex: 40,
              background: C.surface, display: "flex", flexDirection: "column",
              boxShadow: "4px 0 32px rgba(0,0,0,0.14)",
            }}>
              <div style={{ padding: "14px 14px 12px", borderBottom: `1px solid ${C.border}`, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                {Logo}
                <button
                  onClick={() => setDrawer(false)}
                  style={{ border: "none", background: "#F1F5F9", borderRadius: 7, padding: 7, cursor: "pointer", color: C.textSub, display: "flex" }}
                >
                  <X size={15} />
                </button>
              </div>
              <NavBody onItemClick={() => setDrawer(false)} />
              {BottomBar}
            </aside>
          </>
        )}

        <main style={{ flex: 1, marginLeft: desktop ? sideW : 0, minWidth: 0, display: "flex", flexDirection: "column", transition: "margin-left 0.2s ease" }}>
          <div style={{
            height: 54, background: C.surface, borderBottom: `1px solid ${C.border}`,
            display: "flex", alignItems: "center",
            padding: desktop ? "0 28px" : "0 16px",
            justifyContent: "space-between",
            position: "sticky", top: 0, zIndex: 10,
            gap: 12,
          }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
              {!desktop && (
                <button
                  onClick={() => setDrawer(true)}
                  style={{ border: "none", background: "transparent", padding: 4, cursor: "pointer", display: "flex", color: C.text, borderRadius: 6, flexShrink: 0 }}
                >
                  <Menu size={20} />
                </button>
              )}
              <div style={{ overflow: "hidden" }}>
                <p style={{ fontSize: 14, fontWeight: 600, color: C.text, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", margin: 0 }}>
                  {currentLabel}
                </p>
                {currentSub && (
                  <p style={{ fontSize: 11, color: C.textMuted, margin: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                    {currentSub}
                  </p>
                )}
              </div>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexShrink: 0 }}>
              <span style={{ fontSize: 11, color: C.textMuted, whiteSpace: "nowrap" }}>
                {new Date().toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric" })}
              </span>
              <div style={{
                display: "flex", alignItems: "center", gap: 6,
                background: C.goldBg, border: `1px solid ${C.goldBorder}`,
                borderRadius: 20, padding: "4px 12px",
              }}>
                <span style={{ fontSize: 11, fontWeight: 700, color: C.gold }}>
                  {Math.max(0, Math.ceil((new Date("2026-12-20").getTime() - Date.now()) / 86400000))}d
                </span>
                <span style={{ fontSize: 11, color: C.textMuted }}>to event</span>
              </div>
            </div>
          </div>

          <div style={{ padding: desktop ? "28px 28px" : "16px", flex: 1 }}>
            {children}
          </div>
        </main>
      </div>
    </ToastProvider>
  );
}
