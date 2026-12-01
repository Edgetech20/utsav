"use client";

import WaLog from "@/app/camp/(auth)/WaLog";
import { useCampUser } from "@/app/camp/(auth)/CampNav";
import { accCan } from "../AccNav";

export default function AccWhatsAppPage() {
  return <WaLog source="accommodation" canRetry={accCan(useCampUser(), "allocate")} />;
}
