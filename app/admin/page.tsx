"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export default function AdminPage() {
  const router = useRouter();

  useEffect(() => {
    router.replace("/admin/sessions");
  }, [router]);

  return (
    <main className="rounded-[14px] border border-[color:var(--line)] bg-[color:var(--card)] p-6 text-sm text-[color:var(--mut)]">
      Redirecting to sessions...
    </main>
  );
}

