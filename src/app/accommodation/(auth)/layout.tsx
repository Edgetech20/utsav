import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { can, currentUser } from "@/lib/auth";
import AccNav from "./AccNav";

export default async function AccommodationLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (!can(user, "accommodation", "view")) redirect("/login?error=access");

  const title = await db.setting.findUnique({ where: { key: "event_title" } });
  return <AccNav user={user} eventTitle={title?.value || "UTSAV SEVA"}>{children}</AccNav>;
}
