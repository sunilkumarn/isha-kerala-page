"use client";

import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { csvCell } from "@/lib/website";
import { changedCounts, filterGroups, GROUP_LANGUAGES, GROUP_STATES, GROUP_TYPES, isWebLink, KIND_TYPE, longDate, showPhone, stateLabel, todayIst, type GroupContact, type WaGroup } from "@/lib/waGroups";
import { useMe } from "../MeContext";
import { NotAvailableCard } from "../NotAvailableCard";
import Pager, { usePageSize, useUrlState } from "../Pager";
import { CardH, SetPage } from "../SetPage";
import { contactLabel, errText, loadContacts, loadGroups } from "../waData";
import GroupForm from "./GroupForm";

type Count = { id: string; members: number; counted_on: string; by_name: string | null };
const day = (iso: string | null) => (iso ? longDate(todayIst(Date.parse(iso))) : "");

export default function GroupsPage() {
  const me = useMe();
  const manager = !!me?.roles.some((r) => r === "admin" || r === "mandala_scheduling");
  const reads = manager || !!me?.roles.includes("communication");
  const allowed = reads || !!me?.roles.includes("group_contact");
  const [rows, setRows] = useState<WaGroup[] | null>(null);
  const [kinds, setKinds] = useState<string[]>([]);
  const [contacts, setContacts] = useState<GroupContact[]>([]);
  const [cities, setCities] = useState<{ id: string; name: string }[]>([]);
  const [districtOf, setDistrictOf] = useState<Record<string, string>>({});
  const [u, setU, clearU, filtered] = useUrlState({ q: "", t: "", k: "", c: "", l: "", s: "active", p: "0" });
  const [size, setSize] = usePageSize();
  const [typed, setTyped] = useState<Record<string, string>>({});   // member counts typed and not saved yet
  const [open, setOpen] = useState<string | null>(null);
  const [edit, setEdit] = useState<string | null>(null);            // a group's id, or "new"
  const [hist, setHist] = useState<Record<string, Count[] | string>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try { setRows(await loadGroups()); } catch (e) { setMsg(errText(e)); setRows((r) => r ?? []); }
  }, []);
  useEffect(() => { if (allowed) void load(); }, [allowed, load]);
  const loadKinds = useCallback(async () => {
    const { data } = await supabase.from("wa_group_kinds").select("name, sort").order("sort").order("name");
    const names = ((data ?? []) as { name: string }[]).map((x) => x.name);
    setKinds([...names.filter((x) => x !== "Other"), ...names.filter((x) => x === "Other")]);   // Other reads best last
  }, []);
  useEffect(() => { if (allowed) void loadKinds(); }, [allowed, loadKinds]);
  useEffect(() => {
    if (!manager) return;
    loadContacts().then(setContacts, (e) => setMsg(errText(e)));
    void Promise.all([supabase.from("cities").select("id, name").order("name"), supabase.rpc("centre_districts")]).then(([c, d]) => {
      const list = (c.data ?? []) as { id: string; name: string }[], by = new Map(((d.data ?? []) as { city_id: string; district: string | null }[]).map((x) => [x.city_id, x.district]));
      setCities(list);
      setDistrictOf(Object.fromEntries(list.filter((x) => by.get(x.id)).map((x) => [x.name, by.get(x.id)!])));
    });
  }, [manager]);

  const groups = useMemo(() => rows ?? [], [rows]);
  const centres = useMemo(() => [...new Set(groups.map((g) => g.centre).filter((x): x is string => !!x))].sort(), [groups]);
  const formCentres = useMemo(() => [...new Set([...cities.map((c) => c.name).filter((x) => x !== "All Kerala"), ...centres])].sort(), [cities, centres]);
  const shown = useMemo(() => filterGroups(groups, u), [groups, u]);
  if (!allowed) return <NotAvailableCard />;

  const mine = (g: WaGroup) => !!g.contact_email && g.contact_email.toLowerCase() === me!.email.toLowerCase();
  const canCount = (g: WaGroup) => manager || mine(g);
  const changes = changedCounts(typed, groups);
  const pg = Math.min(Number(u.p) || 0, Math.max(0, Math.ceil(shown.length / size) - 1));
  const members = shown.reduce((n, g) => n + g.members, 0);
  const num = (n: number) => n.toLocaleString("en-IN");
  const f = (patch: Partial<typeof u>) => setU({ ...patch, p: "0" });

  const loadHist = async (id: string) => {
    const { data, error } = await supabase.from("wa_group_counts").select("id, members, counted_on, by_name").eq("group_id", id).order("counted_on", { ascending: false }).order("created_at", { ascending: false }).limit(30);
    setHist((h) => ({ ...h, [id]: error ? error.message : ((data ?? []) as Count[]) }));
  };
  const toggle = (id: string) => { setEdit(null); setOpen(open === id ? null : id); if (open !== id) void loadHist(id); };
  const saveCounts = async () => {
    const bad = changes.find((c) => c.n === null);
    if (bad) return setMsg(`Enter a whole number of members for “${bad.group.name}”.`);
    setBusy(true); setMsg(null);
    const by = me!.full_name?.trim() || "Name not in Team";
    const saved: string[] = [], failed: string[] = [];
    for (const c of changes) {
      const { error } = await supabase.rpc("set_group_count", { p_group: c.group.id, p_members: c.n, p_by: by });
      if (error) failed.push(`${c.group.name}: ${error.message}`); else saved.push(c.group.id);
    }
    // What failed stays typed, so it can be tried again.
    setTyped((t) => Object.fromEntries(Object.entries(t).filter(([id]) => !saved.includes(id))));
    await load();
    if (open && saved.includes(open)) void loadHist(open);
    setBusy(false);
    const done = saved.length ? `${saved.length} ${saved.length === 1 ? "count" : "counts"} saved.` : "";
    setMsg(failed.length ? `${done} Not saved: ${failed.join("; ")}`.trim() : done);
  };
  const addKind = async (name: string) => {
    const { error } = await supabase.from("wa_group_kinds").insert({ name, sort: kinds.length + 1 });
    if (error) throw new Error(error.message);
    await loadKinds();
  };
  const download = () => {
    const head = ["Group", "Type", "Kind", "Centre", "District", "Language", "Contact name", "Contact phone", "Members", "Updated", "Status", "Invite link"];
    const body = shown.map((g) => [g.name, g.group_type, g.kind ?? "", g.centre ?? "", g.district ?? "", g.language ?? "", contactLabel(g, contacts), showPhone(g.contact_phone), String(g.members), day(g.counted_at), stateLabel(g.state), g.link ?? ""]);
    const url = URL.createObjectURL(new Blob(["\uFEFF" + [head, ...body].map((r) => r.map(csvCell).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a"); a.href = url; a.download = `whatsapp-groups-${todayIst()}.csv`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const form = (g: WaGroup | null) => <GroupForm key={g?.id ?? "new"} group={g} kinds={kinds} contacts={contacts} centres={formCentres} districtOf={districtOf} onKind={addKind} onCancel={() => setEdit(null)} onDone={(m) => { setEdit(null); setMsg(m); void load(); }} />;
  const cols = manager ? 6 : 5;
  const pick = (label: string, value: string, on: (v: string) => void, list: readonly string[], all: string) => (
    <select aria-label={label} value={value} onChange={(e) => on(e.target.value)}><option value="">{all}</option>{list.map((x) => <option key={x}>{x}</option>)}</select>
  );
  const details = (g: WaGroup) => {
    const h = hist[g.id];
    return (
      <>
        <div className="sub">
          {[g.district, g.language, stateLabel(g.state), g.started_on ? `Started ${longDate(g.started_on)}` : "", g.merged_on ? `Merged ${longDate(g.merged_on)}` : "", g.merge_into ? `into ${groups.find((x) => x.id === g.merge_into)?.name ?? "another group"}` : ""].filter(Boolean).join(" · ")}
        </div>
        <div>{isWebLink(g.link) ? <a className="lk" href={g.link!} target="_blank" rel="noopener noreferrer">Open the invite link</a> : <span className="sub">No invite link.</span>}</div>
        <b>Count history</b>
        {h === undefined ? <div className="sub">Loading…</div> : typeof h === "string" ? <div className="why">{h}</div> : h.length === 0 ? <div className="sub">No counts yet.</div> : (
          <ul className="wgh">{h.map((c) => <li key={c.id}><span>{longDate(c.counted_on)}</span><b>{num(c.members)}</b><span className="sub">{c.by_name}</span></li>)}</ul>
        )}
        {manager && <div className="acts"><button className="o" onClick={() => setEdit(g.id)}>Edit group</button></div>}
      </>
    );
  };

  return (
    <SetPage title={reads ? "Groups" : "My groups"} sub={rows ? `${num(shown.length)} ${shown.length === 1 ? "group" : "groups"}, ${num(members)} members` : "Loading…"}>
      {edit === "new" && <div className="card"><CardH title="Add group" />{form(null)}</div>}
      <div className="card tw">
        <div className="acts wgf">
          <input aria-label="Search" placeholder="Search group or centre" value={u.q} onChange={(e) => f({ q: e.target.value })} />
          {pick("Type", u.t, (v) => f({ t: v, ...(v && v !== KIND_TYPE ? { k: "" } : {}) }), GROUP_TYPES, "All types")}
          {(!u.t || u.t === KIND_TYPE) && pick("Kind", u.k, (v) => f({ k: v }), kinds, "All kinds")}
          {pick("Centre", u.c, (v) => f({ c: v }), centres, "All centres")}
          {pick("Language", u.l, (v) => f({ l: v }), GROUP_LANGUAGES, "All languages")}
          <select aria-label="Status" value={u.s} onChange={(e) => f({ s: e.target.value })}>{GROUP_STATES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}<option value="all">Any status</option></select>
          {filtered && <a className="lk" href="#" onClick={(e) => { e.preventDefault(); clearU(); }}>Clear filters</a>}
        </div>
        {manager && <div className="acts"><button onClick={() => { setMsg(null); setEdit(edit === "new" ? null : "new"); }}>Add group</button><button className="o" disabled={!shown.length} onClick={download}>Download list</button></div>}
        {changes.length > 0 && <div className="acts wgs"><button disabled={busy} onClick={saveCounts}>Save counts</button><span className="sub">{changes.length} changed</span><button className="o" disabled={busy} onClick={() => setTyped({})}>Undo</button></div>}
        {msg && <div className="sub" role="status">{msg}</div>}
        <Pager total={shown.length} page={pg} size={size} onPage={(n) => setU({ p: String(n) })} onSize={setSize} label="groups" />
        <table className="stt wgt">
          <thead><tr><th>Group</th><th>Type</th><th>Centre</th>{manager && <th>Point of contact</th>}<th>Members</th><th>Updated</th></tr></thead>
          <tbody>
            {rows && shown.length === 0 && <tr><td colSpan={cols} className="sub">{groups.length === 0 && !reads ? "No group has you as its point of contact yet." : "No groups match."}</td></tr>}
            {shown.slice(pg * size, pg * size + size).map((g) => (
              <Fragment key={g.id}>
                <tr>
                  <td className="wgn"><button type="button" className="wgb" aria-expanded={open === g.id} onClick={() => toggle(g.id)}>{g.name}</button></td>
                  <td className="wgk">{g.group_type}{g.kind ? <span className="sub"> · {g.kind}</span> : null}</td>
                  <td className="wgc">{g.centre}</td>
                  {manager && <td className="wgp">{contactLabel(g, contacts) || <span className="sub">No contact</span>}{g.contact_phone ? <span className="sub"> · {showPhone(g.contact_phone)}</span> : null}</td>}
                  <td className="wgm">{canCount(g) ? <input aria-label={`Members of ${g.name}`} inputMode="numeric" maxLength={6} value={typed[g.id] ?? String(g.members)} onChange={(e) => setTyped((t) => ({ ...t, [g.id]: e.target.value }))} /> : num(g.members)}</td>
                  <td className="wgu"><span className="sub">{day(g.counted_at) || "Not yet"}</span></td>
                </tr>
                {open === g.id && <tr className="xrow"><td colSpan={cols}>{edit === g.id ? form(g) : details(g)}</td></tr>}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </SetPage>
  );
}
