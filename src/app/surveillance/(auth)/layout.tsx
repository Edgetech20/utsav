import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { can, currentUser } from "@/lib/auth";
import SurvNav from "./SurvNav";

export default async function SurveillanceLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (!can(user, "surveillance", "view")) redirect("/login?error=access");

  const title = await db.setting.findUnique({ where: { key: "event_title" } });
  return <SurvNav user={user} eventTitle={title?.value || "UTSAV SEVA"}>{children}</SurvNav>;
}
