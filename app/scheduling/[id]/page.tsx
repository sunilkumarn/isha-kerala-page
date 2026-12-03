"use client";

import { useParams, useRouter } from "next/navigation";
import { useEffect } from "react";

// Requests now open in the Home page's side panel; old links and "back" targets land there.
export default function RequestRedirect() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  useEffect(() => { router.replace(`/scheduling?open=${id}`); }, [id, router]);
  return <p className="sub">Opening the request…</p>;
}
