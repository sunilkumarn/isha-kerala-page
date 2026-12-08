"use client";

import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { isCreativeCoordinator } from "@/lib/scheduling";
import { useMe } from "../../MeContext";
import { CardH, SetPage } from "../../SetPage";

type Item = { id: string; name: string; sort_order: number; active: boolean; languages: string[] };
const LANGS = ["Malayalam", "English"];

/** What can be requested as a custom creative. The creative coordinator and admins manage it. Which programs allow it is set on each program. */
export default function CustomCreativesPage() {
  const ed = isCreativeCoordinator(useMe());
  const [rows, setRows] = useState<Item[]>([]);
  const [form, setForm] = useState<{ id: string | null; name: string } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase.from("custom_creative_items").select("id, name, sort_order, active, languages").order("sort_order").order("name");
    if (error) setMsg(error.message);
    setRows((data ?? []) as Item[]);
  }, []);
  useEffect(() => { load(); }, [load]);

  const save = async () => {
    if (!form) return;
    const name = form.name.trim().replace(/\s+/g, " ");
    if (!name) return setMsg("Give the item a name.");
    const res = await supabase.from("custom_creative_items").insert({ name, sort_order: (rows.reduce((m, r) => Math.max(m, r.sort_order), 0) || 0) + 10 });
    if (res.error) return setMsg(res.error.code === "23505" ? "There is already an item with this name." : res.error.message);
    setForm(null); setMsg(null); load();
  };
  const toggle = async (r: Item) => {
    const { error } = await supabase.from("custom_creative_items").update({ active: !r.active }).eq("id", r.id);
    if (error) setMsg(error.message); else load();
  };
  const setLang = async (r: Item, l: string, on: boolean) => {
    const next = on ? [...r.languages, l] : r.languages.filter((x) => x !== l);
    if (next.length === 0) return setMsg("An item needs at least one language.");
    const { error } = await supabase.from("custom_creative_items").update({ languages: next }).eq("id", r.id);
    if (error) setMsg(error.message); else { setMsg(null); load(); }
  };
  const move = async (i: number, d: -1 | 1) => {
    const a = rows[i], b = rows[i + d];
    if (!a || !b) return;
    const r1 = await supabase.from("custom_creative_items").update({ sort_order: b.sort_order }).eq("id", a.id);
    const r2 = await supabase.from("custom_creative_items").update({ sort_order: a.sort_order }).eq("id", b.id);
    const err = r1.error ?? r2.error;
    if (err) setMsg(err.message); else load();
  };

  return (
    <SetPage title="Custom creatives" sub="What a centre can ask the creative team to make, and in which languages each item is available, apart from the regular creatives that come with a program request. Turn it on for a program from Program setup, on the program's Creatives tab.">
      {form && (
        <div className="card">
          <h2>Add item</h2>
          <div className="f">
            <div><label htmlFor="pi_n">Item</label><input id="pi_n" maxLength={60} value={form.name} placeholder="e.g. Roll-up banner" onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
          </div>
          <div className="sub">An item cannot be renamed once added, because programs use its name. Hide it and add a new one instead.</div>
          <div className="acts"><button onClick={save}>Add item</button><button className="o" onClick={() => setForm(null)}>Cancel</button></div>
        </div>
      )}
      <div className="card tw">
        <CardH title="Items" act={ed ? <button onClick={() => { setForm({ id: null, name: "" }); window.scrollTo(0, 0); }}>Add item</button> : undefined} />
        {msg && <div className="sub" role="status">{msg}</div>}
        {rows.length ? (
          <table className="stt">
            <thead><tr><th>Item</th><th>Languages</th><th>Shown</th><th /></tr></thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.id}>
                  <td data-l="Item">{r.name}</td>
                  <td data-l="Languages">{LANGS.map((l) => (
                    <label key={l} style={{ display: "inline-flex", gap: 4, alignItems: "center", fontWeight: 400, marginRight: 12 }}>
                      <input type="checkbox" disabled={!ed} checked={r.languages.includes(l)} onChange={(e) => setLang(r, l, e.target.checked)} /> {l}
                    </label>
                  ))}</td>
                  <td data-l="Shown">{r.active ? "Yes" : <span className="sub">Hidden</span>}</td>
                  <td style={{ textAlign: "right" }}>{ed && (
                    <div className="acts" style={{ justifyContent: "flex-end" }}>
                      <button className="o sm" disabled={i === 0} onClick={() => move(i, -1)}>Move up</button>
                      <button className="o sm" disabled={i === rows.length - 1} onClick={() => move(i, 1)}>Move down</button>
                      <button className="o sm" onClick={() => toggle(r)}>{r.active ? "Hide" : "Show"}</button>
                    </div>
                  )}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <p className="sub">No items yet.</p>}
      </div>
    </SetPage>
  );
}
