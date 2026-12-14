import { Hanken_Grotesk } from "next/font/google";
import TopBar from "@/components/admin/TopBar";
import "./admin.css";

const hanken = Hanken_Grotesk({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--font-hanken", display: "swap" });

export default function AdminLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <div className={`adm ${hanken.variable} min-h-screen`}>
      <TopBar />
      <main className="px-4 py-6 md:px-8">
        <div className="mx-auto w-full max-w-6xl">{children}</div>
      </main>
    </div>
  );
}
