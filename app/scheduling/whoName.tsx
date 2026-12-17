"use client";
import { useEffect } from "react";

// A person is always shown by name, never by email. History rows carry the name saved with them (by_name); anything else falls back to the part of the email before the @. No server calls.
export const plainName = (e: string | null | undefined) => {
  const s = String(e ?? "").trim();
  if (!s) return "Someone";
  if (!s.includes("@")) return s;
  const first = s.split("@")[0].replace(/[._-]+/g, " ").trim();
  return first.replace(/\b\w/g, (c) => c.toUpperCase()) || "Someone";
};

export function useWhoName(_emails?: (string | null | undefined)[]) {
  useEffect(() => {}, []);
  return (e: string | null | undefined) => plainName(e);
}

export function Who({ email }: { email: string | null | undefined }) {
  return <>{plainName(email)}</>;
}
