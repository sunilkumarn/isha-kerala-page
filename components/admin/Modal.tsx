"use client";

import type { ReactNode } from "react";

type ModalProps = {
  open: boolean;
  title: string;
  children: ReactNode;
  onClose: () => void;
};

export default function Modal({ open, title, children, onClose }: ModalProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[color:color-mix(in_srgb,var(--ink)_30%,transparent)] px-4">
      <div className="flex max-h-[85vh] w-full max-w-md flex-col rounded-[14px] border border-[color:var(--line)] bg-[color:var(--card)] p-6">
        <div className="flex items-start justify-between">
          <h2 className="text-lg font-medium text-[color:var(--ink)]">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full px-2 py-1 text-[color:var(--mut)] hover:text-[color:var(--ink)]"
            aria-label="Close modal"
          >
            ×
          </button>
        </div>
        <div className="-mr-1 mt-6 overflow-y-auto pr-1">{children}</div>
      </div>
    </div>
  );
}

