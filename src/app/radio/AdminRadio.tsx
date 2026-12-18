"use client";
// Admin panel + Volunteers panel: keeps the super admin's radio connected across pages; small bar on every page but the radio page.
import { usePathname, useRouter } from "next/navigation";
import RadioProvider from "./RadioProvider";
import { RadioBar } from "./RadioConsole";

const PAGE = "/volunteer/radio";

export default function AdminRadio({ children }: { children: React.ReactNode }) {
  return <RadioProvider as="staff">{children}<Bar /></RadioProvider>;
}

function Bar() {
  const path = usePathname(), router = useRouter();
  return path === PAGE ? null : <RadioBar onOpen={() => router.push(PAGE)} />;
}
