"use client";

import type { ButtonHTMLAttributes } from "react";

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary";
};

const baseStyles =
  "inline-flex cursor-pointer items-center justify-center rounded-[10px] px-4 py-2 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60";

const variantStyles: Record<NonNullable<ButtonProps["variant"]>, string> = {
  primary: "bg-[color:var(--ac)] text-[color:var(--on)] hover:bg-[color:color-mix(in_srgb,var(--ac)_85%,black)]",
  secondary:
    "border border-[color:var(--line)] bg-[color:var(--card)] text-[color:var(--ink)] hover:bg-[color:var(--bg)]",
};

export default function Button({
  variant = "primary",
  className,
  ...props
}: ButtonProps) {
  return (
    <button
      className={`${baseStyles} ${variantStyles[variant]} ${className ?? ""}`}
      {...props}
    />
  );
}

