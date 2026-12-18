import { redirect } from "next/navigation";
import { currentUser } from "@/lib/auth";
import { canManageRadio } from "@/lib/radio";

// Walkie-talkie management: super admin or "Manage walkie-talkie" (the APIs check this too)
export default async function RadioLayout({ children }: { children: React.ReactNode }) {
  if (!canManageRadio(await currentUser())) redirect("/volunteer");
  return children;
}
