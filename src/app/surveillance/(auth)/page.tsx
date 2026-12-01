"use client";

import { useCampUser } from "@/app/camp/(auth)/CampNav";
import Dashboard from "./Dashboard";
import { survCan } from "./SurvNav";

export default function ControlRoomPage() {
  const user = useCampUser();
  return <Dashboard perms={{ monitor: survCan(user, "monitor"), mobilise: survCan(user, "mobilise") }} />;
}
