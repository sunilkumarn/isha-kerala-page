import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Request a program · Isha Kerala",
  description: "Ask for an Isha program at your centre in Kerala.",
  robots: { index: false, follow: false },
};

export default function RequestLayout({ children }: { children: React.ReactNode }) {
  return children;
}
