type Program = {
  id: string | number;
  name: string;
  sub_text?: string | null;
  parent_id: string | number | null;
  image_url?: string | null;
  updated_at?: string | null;
  colour?: string | null;
  details_external?: boolean | null;
  external_link?: string | null;
};

export type ProgramRowItem = {
  program: Program;
  indent: boolean;
};

type ProgramListProps = {
  programs: Program[];
  onEdit: (program: Program) => void;
  onDelete: (program: Program) => void;
  page?: number;
  pageSize?: number;
};

const sortByName = (items: Program[]) =>
  [...items].sort((a, b) => a.name.localeCompare(b.name));

export function buildProgramRows(programs: Program[]): ProgramRowItem[] {
  const programMap = new Map(programs.map((program) => [program.id, program]));
  const roots: Program[] = [];
  const childrenMap = new Map<Program["id"], Program[]>();

  programs.forEach((program) => {
    if (program.parent_id && programMap.has(program.parent_id)) {
      const existing = childrenMap.get(program.parent_id) ?? [];
      childrenMap.set(program.parent_id, [...existing, program]);
    } else {
      roots.push(program);
    }
  });

  const rows: ProgramRowItem[] = [];
  sortByName(roots).forEach((root) => {
    rows.push({ program: root, indent: false });
    sortByName(childrenMap.get(root.id) ?? []).forEach((child) => {
      rows.push({ program: child, indent: true });
    });
  });

  return rows;
}

export default function ProgramList({
  programs,
  onEdit,
  onDelete,
  page = 1,
  pageSize,
}: ProgramListProps) {
  const rows = buildProgramRows(programs);
  const safePage = Math.max(1, Math.floor(page));
  const start = pageSize ? (safePage - 1) * pageSize : 0;
  const end = pageSize ? start + pageSize : rows.length;
  const visibleRows = rows.slice(start, end);

  return (
    <ul className="space-y-3">
      {visibleRows.map(({ program, indent }) => (
        <li key={program.id}>
          <ProgramRow
            program={program}
            indent={indent}
            onEdit={onEdit}
            onDelete={onDelete}
          />
        </li>
      ))}
    </ul>
  );
}

function ProgramRow({
  program,
  indent = false,
  onEdit,
  onDelete,
}: {
  program: Program;
  indent?: boolean;
  onEdit: (program: Program) => void;
  onDelete: (program: Program) => void;
}) {
  const cacheBustedImageUrl = program.image_url
    ? `${program.image_url}${program.image_url.includes("?") ? "&" : "?"}v=${encodeURIComponent(
        program.updated_at ?? ""
      )}`
    : null;

  return (
    <div
      className={`flex items-center justify-between gap-4 rounded-[10px] border border-[color:var(--line)] bg-[color:var(--bg)] px-4 py-3 ${
        indent ? "ml-8" : ""
      }`}
    >
      <div className="flex items-center gap-4">
        {cacheBustedImageUrl ? (
          <img
            src={cacheBustedImageUrl}
            alt={program.name}
            className="h-10 w-10 rounded-[10px] border border-[color:var(--line)] object-cover"
          />
        ) : (
          <div className="flex h-10 w-10 items-center justify-center rounded-[10px] border border-[color:var(--line)] bg-[color:var(--card)] text-xs font-medium text-[color:var(--mut)]">
            {program.name.slice(0, 2).toUpperCase()}
          </div>
        )}
        <div>
          <div className="flex items-center gap-2">
            <span
              className="h-3 w-3 rounded-full border border-[color:var(--line)]"
              style={{ backgroundColor: program.colour ?? "#EAE6DC" }}
            />
            <p className="text-sm font-medium text-[color:var(--ink)]">
              {program.name}
            </p>
            {program.details_external ? (
              <span className="rounded-full border border-[color:var(--line)] bg-[color:var(--card)] px-2 py-0.5 text-[11px] font-medium text-[color:var(--ac)]">
                External
              </span>
            ) : null}
          </div>
          {program.sub_text ? (
            <p className="mt-1 text-xs text-[color:var(--mut)]">{program.sub_text}</p>
          ) : null}
          {indent ? (
            <p className="text-xs text-[color:var(--mut)]">Child Program</p>
          ) : null}
        </div>
      </div>
      <div className="flex items-center gap-3 text-xs">
        <button
          type="button"
          onClick={() => onEdit(program)}
          className="text-[color:var(--ac)] hover:text-[color:var(--ink)]"
        >
          Edit
        </button>
        <button
          type="button"
          onClick={() => onDelete(program)}
          className="text-[color:var(--mut)] hover:text-[color:var(--ink)]"
        >
          Delete
        </button>
      </div>
    </div>
  );
}

