"use client";

import WaLog from "@/app/camp/(auth)/WaLog";
import { useCampUser } from "@/app/camp/(auth)/CampNav";
import { parkCan } from "../ParkNav";

export default function ParkWhatsAppPage() {
  return <WaLog source="parking" canRetry={parkCan(useCampUser(), "allocate")} />;
}
