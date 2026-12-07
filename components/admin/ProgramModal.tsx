"use client";

import { useEffect, useMemo, useState } from "react";
import Button from "@/components/admin/Button";
import Modal from "@/components/admin/Modal";

type Program = {
  id: string | number;
  name: string;
  sub_text?: string | null;
  parent_id?: string | number | null;
  image_url?: string | null;
  colour?: string | null;
  details_external?: boolean | null;
  external_link?: string | null;
};

type ProgramModalProps = {
  open: boolean;
  programs: Program[];
  initialProgram?: Program | null;
  isSaving: boolean;
  errorMessage: string | null;
  onClose: () => void;
  onSave: (payload: {
    name: string;
    subText: string;
    parentId: string | number | null;
    file: File | null;
    detailsExternal: boolean;
    externalLink: string;
  }) => void;
};

export default function ProgramModal({
  open,
  programs,
  initialProgram,
  isSaving,
  errorMessage,
  onClose,
  onSave,
}: ProgramModalProps) {
  const [name, setName] = useState("");
  const [subText, setSubText] = useState("");
  const [parentId, setParentId] = useState<string | number | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [detailsExternal, setDetailsExternal] = useState(false);
  const [externalLink, setExternalLink] = useState("");

  const sortedPrograms = useMemo(() => {
    const sorted = [...programs].sort((a, b) => a.name.localeCompare(b.name));
    if (!initialProgram) return sorted;
    return sorted.filter((program) => program.id !== initialProgram.id);
  }, [programs, initialProgram]);

  useEffect(() => {
    if (open) {
      setName(initialProgram?.name ?? "");
      setSubText(initialProgram?.sub_text ?? "");
      setParentId(initialProgram?.parent_id ?? null);
      setFile(null);
      setDetailsExternal(Boolean(initialProgram?.details_external));
      setExternalLink(initialProgram?.external_link ?? "");
    }
  }, [open, initialProgram]);

  useEffect(() => {
    if (!detailsExternal) {
      setExternalLink("");
    }
  }, [detailsExternal]);

  const handleSave = () => {
    onSave({
      name: name.trim(),
      subText: subText.trim(),
      parentId,
      file,
      detailsExternal,
      externalLink: externalLink.trim(),
    });
  };

  return (
    <Modal
      open={open}
      title={initialProgram ? "Edit Program" : "Create New Program"}
      onClose={onClose}
    >
      <div className="space-y-5">
        <div className="space-y-2">
          <label className="text-sm font-medium text-[color:var(--ink)]">
            Program Name
          </label>
          <input
            type="text"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="e.g., Weekend Yoga Retreat"
            className="w-full rounded-[10px] border border-[color:var(--line)] bg-[color:var(--bg)] px-3 py-2 text-sm text-[color:var(--ink)] outline-none focus:border-[color:var(--mut)]"
          />
        </div>

        <div className="space-y-2">
          <label className="text-sm font-medium text-[color:var(--ink)]">
            Sub text (optional)
          </label>
          <textarea
            value={subText}
            onChange={(event) => setSubText(event.target.value)}
            maxLength={160}
            placeholder="Short description shown on program card"
            rows={3}
            className="w-full resize-none rounded-[10px] border border-[color:var(--line)] bg-[color:var(--bg)] px-3 py-2 text-sm text-[color:var(--ink)] outline-none focus:border-[color:var(--mut)]"
          />
        </div>

        <div className="space-y-2">
          <label className="text-sm font-medium text-[color:var(--ink)]">
            Parent Program (Optional)
          </label>
          <select
            value={parentId ?? ""}
            onChange={(event) =>
              setParentId(event.target.value ? event.target.value : null)
            }
            className="w-full rounded-[10px] border border-[color:var(--line)] bg-[color:var(--bg)] px-3 py-2 text-sm text-[color:var(--ink)]"
          >
            <option value="">No Parent</option>
            {sortedPrograms.map((program) => (
              <option key={program.id} value={program.id}>
                {program.name}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-2">
          <label className="text-sm font-medium text-[color:var(--ink)]">
            Program Image (Optional)
          </label>
          <input
            type="file"
            accept="image/*"
            onChange={(event) => setFile(event.target.files?.[0] ?? null)}
            className="block w-full text-sm text-[color:var(--mut)] file:mr-4 file:rounded-[10px] file:border-0 file:bg-[color:var(--chip)] file:px-3 file:py-2 file:text-sm file:font-medium file:text-[color:var(--ink)] hover:file:bg-[color:var(--line)]"
          />
        </div>

        <label className="flex items-center justify-between rounded-[10px] border border-[color:var(--line)] bg-[color:var(--bg)] px-3 py-2 text-sm text-[color:var(--ink)]">
          External Details Page
          <input
            type="checkbox"
            checked={detailsExternal}
            onChange={(event) => setDetailsExternal(event.target.checked)}
            className="h-4 w-4 rounded border-[color:var(--line)] text-[color:var(--ac)] focus:ring-[color:var(--mut)]"
          />
        </label>

        {detailsExternal ? (
          <div className="space-y-2">
            <label className="text-sm font-medium text-[color:var(--ink)]">
              External Link
            </label>
            <input
              type="url"
              value={externalLink}
              onChange={(event) => setExternalLink(event.target.value)}
              placeholder="https://..."
              className="w-full rounded-[10px] border border-[color:var(--line)] bg-[color:var(--bg)] px-3 py-2 text-sm text-[color:var(--ink)] outline-none focus:border-[color:var(--mut)]"
            />
          </div>
        ) : null}

        {errorMessage ? (
          <p className="text-sm text-[color:var(--mut)]">{errorMessage}</p>
        ) : null}

        <div className="flex justify-end gap-3">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" onClick={handleSave} disabled={isSaving}>
            {isSaving
              ? "Saving..."
              : initialProgram
                ? "Update Program"
                : "Save Program"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

