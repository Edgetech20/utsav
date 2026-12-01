import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { can, currentUser } from "@/lib/auth";
import TvMode from "./TvMode";

/** Full-screen control-room display. ?panel=map | ops splits it across two monitors. */
export default async function DisplayPage({ searchParams }: { searchParams: Promise<{ panel?: string }> }) {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (!can(user, "surveillance", "view")) redirect("/login?error=access");
  const { panel } = await searchParams;
  const title = (await db.setting.findUnique({ where: { key: "event_title" } }))?.value || "";
  return (
    <TvMode
      perms={{ monitor: can(user, "surveillance", "monitor"), mobilise: can(user, "surveillance", "mobilise") }}
      panel={panel === "map" || panel === "ops" ? panel : "all"}
      eventTitle={title}
    />
  );
}
