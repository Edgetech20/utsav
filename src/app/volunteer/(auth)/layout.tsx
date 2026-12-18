import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { can, currentUser } from "@/lib/auth";
import VolNav from "./VolNav";
import AdminRadio from "@/app/radio/AdminRadio";
import { canManageRadio } from "@/lib/radio";

export default async function VolunteerAuthLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (!can(user, "volunteer", "view")) redirect("/login?error=access");

  const title = await db.setting.findUnique({ where: { key: "event_title" } });
  return <VolNav user={user} eventTitle={title?.value || "UTSAV SEVA"}>{canManageRadio(user) ? <AdminRadio>{children}</AdminRadio> : children}</VolNav>;
}
