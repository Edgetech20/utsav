import { db } from "@/lib/db";
import HomeClient from "./HomeClient";

export const dynamic = "force-dynamic";

export default async function Page() {
  // only what the public page shows — the table also holds internal data (duty-team numbers, WA state, templates)
  const rows = await db.setting.findMany({ where: { OR: [
    { key: { startsWith: "event_" } }, { key: { startsWith: "contact_" } }, { key: { startsWith: "social_" } },
    { key: { in: ["music_autoplay", "programme_fields", "rsvp_field_config"] } },
  ] } });
  const settings = Object.fromEntries(rows.map(r => [r.key, r.value]));
  return <HomeClient initialSettings={settings} />;
}
