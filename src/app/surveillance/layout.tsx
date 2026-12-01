import type { Metadata } from "next";

// Chrome misdetects the number-heavy dashboard as French and offers to translate it.
export const metadata: Metadata = { other: { google: "notranslate" } };

export default function Layout({ children }: { children: React.ReactNode }) {
  return <div translate="no" style={{ display: "contents" }}>{children}</div>;
}
