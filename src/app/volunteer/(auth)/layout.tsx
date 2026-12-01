import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { can, currentUser } from "@/lib/auth";
import VolNav from "./VolNav";

export default async function VolunteerAuthLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (!can(user, "volunteer", "view")) redirect("/login?error=access");

  const title = await db.setting.findUnique({ where: { key: "event_title" } });
  return <VolNav user={user} eventTitle={title?.value || "UTSAV SEVA"}>{children}</VolNav>;
}
