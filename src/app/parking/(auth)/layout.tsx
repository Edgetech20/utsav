import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { can, currentUser } from "@/lib/auth";
import ParkNav from "./ParkNav";

export default async function ParkingLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (!can(user, "parking", "view")) redirect("/login?error=access");

  const title = await db.setting.findUnique({ where: { key: "event_title" } });
  return <ParkNav user={user} eventTitle={title?.value || "UTSAV SEVA"}>{children}</ParkNav>;
}
