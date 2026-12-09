"use client";
import { DynamicIcon, iconNames, type IconName } from "lucide-react/dynamic";

const known = new Set<string>(iconNames);

/** Icon chosen by name in the form builder ("UtensilsCrossed" / "utensilsCrossed"). Loads just that icon:
 *  `import * as Icons from "lucide-react"` put all ~1,500 icons (191 KB gzipped) into the public pages. */
export default function LucideIcon({ name, size = 14 }: { name: string; size?: number }) {
  const kebab = name?.trim().replace(/([a-z])([A-Z0-9])/g, "$1-$2").toLowerCase();
  return kebab && known.has(kebab) ? <DynamicIcon name={kebab as IconName} size={size} /> : null;
}
