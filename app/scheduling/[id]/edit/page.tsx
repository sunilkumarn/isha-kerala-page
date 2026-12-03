"use client";

import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { isStaff, type RequestRow } from "@/lib/scheduling";
import { useMe } from "../../MeContext";
import RequestForm from "../../RequestForm";

export default function EditRequestPage() {
  const { id } = useParams<{ id: string }>();
  const me = useMe();
  const [row, setRow] = useState<RequestRow | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    supabase.from("requests").select("*").eq("id", id).maybeSingle().then(({ data, error }) => {
      if (error) setError(error.message);
      else setRow(data as RequestRow | null);
    });
  }, [id]);

  if (!isStaff(me)) return <p className="sub">Only the scheduling team can edit a request.</p>;
  if (error) return <div className="err">{error}</div>;
  if (!row) return <p className="sub">Loading…</p>;
  return <RequestForm initial={row} />;
}
