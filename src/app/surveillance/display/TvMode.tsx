"use client";

import { ToastProvider } from "@/app/admin/dashboard/toast";
import Dashboard, { type Panel } from "../(auth)/Dashboard";

export default function TvMode(props: { perms: { monitor: boolean; mobilise: boolean }; panel: Panel; eventTitle: string }) {
  return (
    <ToastProvider>
      <div style={{ background: "#0B1220", minHeight: "100vh" }}>
        <Dashboard tv {...props} />
      </div>
    </ToastProvider>
  );
}
