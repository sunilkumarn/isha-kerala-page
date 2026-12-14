"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { isAdmin, isCreativeCoordinator } from "@/lib/scheduling";
import { slugify } from "@/lib/slugify";
import { generatePastelColor } from "@/lib/colors";
import { invalidate } from "@/lib/refcache";
import { useMe } from "../../../MeContext";
import { SetPage } from "../../../SetPage";

type Setup = {
  name: string; active: boolean; conducted_by: string; fee: string; assignment: string; capabilities: string[]; internal_portal: boolean;
  centre_requestable: boolean; note: string; form_group: string | null; ask_language: string; program_id: string | number | null;
  regional_ok: boolean; venue_optional: boolean; show_reg_link: boolean; centre_can_choose: boolean; centre_can_say_assigned: boolean; custom_creatives: boolean; custom_items: string[]; custom_languages: Record<string, string[]>;
};
type Pub = { id: string | number; name: string; sub_text: string | null; parent_id: string | number | null; image_url: string | null; colour: string | null; details_external: boolean | null; external_link: string | null };
type PubForm = { name: string; sub: string; parent: string; details_external: boolean; link: string; colour: string; image_url: string | null; file: File | null };

const CAPL = ["IE", "90 day", "Satsang", "Guru Pooja", "SPS", "Hatha teacher"];
const NEWG = "__new";
const TABS = ["Request form", "Public website", "Fee and assignment", "Creatives"] as const;
const has = (a: string[], v: string) => a.some((x) => x.toLowerCase() === v.toLowerCase());
const EMPTY: Setup = { name: "", active: true, conducted_by: "Centre", fee: "Free", assignment: "Optional", capabilities: [], internal_portal: true, centre_requestable: true, note: "", form_group: null, ask_language: "optional", program_id: null, regional_ok: false, venue_optional: false, show_reg_link: true, centre_can_choose: false, centre_can_say_assigned: false, custom_creatives: false, custom_items: [], custom_languages: {} };
const toPubForm = (p: Pub | undefined, name: string): PubForm => ({ name: p?.name ?? name, sub: p?.sub_text ?? "", parent: p?.parent_id != null ? String(p.parent_id) : "", details_external: !!p?.details_external, link: p?.external_link ?? "", colour: p?.colour ?? "", image_url: p?.image_url ?? null, file: null });

export default function ProgramEditPage() {
  const me = useMe();
  const admin = isAdmin(me);
  const creativeOnly = !admin && isCreativeCoordinator(me);   // the creative coordinator sees the Creatives tab only
  const ed = admin || creativeOnly;
  const router = useRouter();
  const [orig, setOrig] = useState<string | null>(null);   // the program name being edited; null = a new program
  const [ready, setReady] = useState(false);
  const [tab, setTab] = useState<(typeof TABS)[number]>("Request form");
  const [pitems, setPitems] = useState<string[]>([]);
  useEffect(() => { if (creativeOnly) setTab("Creatives"); }, [creativeOnly]);
  const [s, setS] = useState<Setup>(EMPTY);
  const [groups, setGroups] = useState<string[]>([]);
  const [newGroup, setNewGroup] = useState("");
  const [pubs, setPubs] = useState<Pub[]>([]);
  const [link, setLink] = useState<string>("");          // "" not linked, "__new" create a public program, otherwise the id of the linked one
  const [pf, setPf] = useState<PubForm>(toPubForm(undefined, ""));
  const [pickedColour, setPickedColour] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<Setup>) => setS((x) => ({ ...x, ...p }));

  useEffect(() => {
    (async () => {
      const n = new URLSearchParams(window.location.search).get("n");
      const pi = await supabase.from("custom_creative_items").select("name").eq("active", true).order("sort_order");
      setPitems(((pi.data ?? []) as { name: string }[]).map((x) => x.name));
      const [a, b] = await Promise.all([
        supabase.from("program_setup").select("*"),
        supabase.from("programs").select("id, name, sub_text, parent_id, image_url, colour, details_external, external_link").order("name"),
      ]);
      const err = a.error ?? b.error;
      if (err) setMsg(err.message);
      const all = (a.data ?? []) as (Setup & { form_group?: string | null })[];
      const pl = (b.data ?? []) as Pub[];
      setPubs(pl);
      setGroups(Array.from(new Set(all.map((r) => r.form_group).filter((g): g is string => !!g))).sort());
      if (n) {
        const r = all.find((x) => x.name === n);
        if (!r) setMsg("This program was not found.");
        else {
          setOrig(n);
          setS({ ...EMPTY, ...r, note: r.note ?? "", fee: r.fee ?? "Free", assignment: r.assignment ?? "Optional", conducted_by: r.conducted_by === "Centre" ? "Centre" : "Ashram", centre_can_choose: !!r.centre_can_choose || r.conducted_by === "Per request", centre_can_say_assigned: !!r.centre_can_say_assigned, capabilities: r.capabilities ?? [], ask_language: r.ask_language ?? "optional", form_group: r.form_group ?? null, regional_ok: !!r.regional_ok, venue_optional: !!r.venue_optional, show_reg_link: r.show_reg_link !== false, custom_creatives: !!r.custom_creatives, custom_items: r.custom_items ?? [], custom_languages: r.custom_languages ?? {} });
          const lk = r.program_id != null ? String(r.program_id) : "";
          setLink(lk);
          setPf(toPubForm(pl.find((x) => String(x.id) === lk), r.name));
        }
      }
      setReady(true);
    })();
  }, []);

  const pickLink = (v: string) => {
    setLink(v);
    setPickedColour(false);
    if (v === NEWG) setPf({ ...toPubForm(undefined, s.name), colour: generatePastelColor() });
    else if (v) setPf(toPubForm(pubs.find((x) => String(x.id) === v), s.name));
  };

  const validate = (): string | null => {
    if (!s.name.trim()) return "Give the program a name.";
    if (s.form_group === NEWG && !newGroup.trim()) return "Type the name of the new group.";
    if (link && !pf.name.trim()) return "The public program needs a name.";
    if (link && pf.details_external && !pf.link.trim()) return "Enter the details link, or untick the external details page.";
    if (link === "" && s.internal_portal) return "A program that is published on the website needs a public program. Choose one on the Public website tab, or untick publishing.";
    return null;
  };

  const saveCustom = async (name: string) => {
    const r = await supabase.rpc("set_program_custom_creatives", { p_name: name, p_on: s.custom_creatives, p_items: s.custom_items, p_langs: Object.fromEntries(s.custom_items.map((n) => [n, s.custom_languages[n] ?? ["Malayalam", "English"]])) });
    if (r.error) throw new Error(r.error.message);
  };

  const save = async () => {
    if (creativeOnly) {
      if (!orig) return;
      setBusy(true); setMsg(null);
      try { await saveCustom(orig); invalidate("ps-"); router.push("/scheduling/settings/program-setup"); }
      catch (e) { setMsg(e instanceof Error ? e.message : "Could not save."); setBusy(false); }
      return;
    }
    const bad = validate();
    if (bad) return setMsg(bad);
    setBusy(true); setMsg(null);
    try {
      let programId: string | number | null = link && link !== NEWG ? link : null;
      if (link) {
        let image = pf.image_url;
        if (pf.file) {
          const path = `programs/${Date.now()}-${pf.file.name}`;
          const up = await supabase.storage.from("program_images").upload(path, pf.file);
          if (up.error) throw new Error(up.error.message);
          image = supabase.storage.from("program_images").getPublicUrl(path).data.publicUrl ?? null;
        }
        const body = {
          name: pf.name.trim(), slug: slugify(pf.name), sub_text: pf.sub.trim() || null, parent_id: pf.parent || null,
          details_external: pf.details_external, external_link: pf.details_external ? pf.link.trim() : null, image_url: image,
          colour: pf.colour || generatePastelColor(),
        };
        if (link === NEWG) {
          const r = await supabase.from("programs").insert(body).select("id").single();
          if (r.error) throw new Error(r.error.code === "23505" ? "A public program with this name already exists. Choose it from the list instead." : r.error.message);
          programId = (r.data as { id: string | number }).id;
        } else {
          const r = await supabase.from("programs").update(body).eq("id", link);
          if (r.error) throw new Error(r.error.message);
        }
      }
      const group = s.form_group === NEWG ? newGroup.trim() : s.form_group || null;
      const row = {
        active: s.active, conducted_by: s.conducted_by, assignment: s.assignment, capabilities: s.capabilities, internal_portal: s.internal_portal,
        centre_requestable: s.centre_requestable, note: s.note.trim() || null, form_group: group, ask_language: s.ask_language, program_id: programId, regional_ok: s.regional_ok, venue_optional: s.venue_optional, show_reg_link: s.show_reg_link, centre_can_choose: s.centre_can_choose, centre_can_say_assigned: s.assignment !== "None" && s.centre_can_say_assigned,
      };
      const r = orig
        ? await supabase.from("program_setup").update(row).eq("name", orig)
        : await supabase.from("program_setup").insert({ ...row, name: s.name.trim(), fee: s.fee, centre_specific: false });
      if (r.error) throw new Error(r.error.code === "23505" ? "A program with this name already exists." : r.error.message);
      if (orig || s.custom_creatives) await saveCustom(orig ?? s.name.trim());
      invalidate("ps-", "cities");
      router.push("/scheduling/settings/program-setup");
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Could not save.");
      setBusy(false);
    }
  };

  const title = orig ?? "New program";
  const dis = !ed || busy;
  const parents = pubs.filter((x) => String(x.id) !== link);
  const L = ({ t, children }: { t: string; children: React.ReactNode }) => <div><label>{t}</label>{children}</div>;

  return (
    <SetPage title={title} sub={orig ? "Changes apply to new requests straight away." : "Creates the program for the request form and, if you choose, its page on the public website."}>
      <div><button className="o sm" onClick={() => router.push("/scheduling/settings/program-setup")}>Back to Program setup</button></div>
      {!ready ? <div className="sub">Loading.</div> : (
        <div className="card">
          <div className="tabs" role="tablist" style={{ display: "flex" }}>
            {TABS.filter((t) => !creativeOnly || t === "Creatives").map((t) => <button key={t} role="tab" aria-selected={tab === t} className={`tb${tab === t ? " on" : ""}`} onClick={() => setTab(t)}>{t}</button>)}
          </div>
          {msg && <div className="sub" role="status" style={{ marginTop: 10 }}>{msg}</div>}

          {tab === "Request form" && (
            <div className="f" style={{ marginTop: 12 }}>
              <L t="Program name"><input value={s.name} disabled={dis || !!orig} maxLength={80} onChange={(e) => set({ name: e.target.value })} />{orig && <div className="sub">The name cannot be changed because old requests use it.</div>}</L>
              <L t="Group on the request form">
                <select value={s.form_group === NEWG ? NEWG : s.form_group ?? ""} disabled={dis} onChange={(e) => set({ form_group: e.target.value === "" ? null : e.target.value })}>
                  <option value="">Its own tile</option>
                  {groups.map((g) => <option key={g}>{g}</option>)}
                  <option value={NEWG}>A new group…</option>
                </select>
                {s.form_group === NEWG && <input style={{ marginTop: 6 }} value={newGroup} placeholder="Name of the new group" disabled={dis} onChange={(e) => setNewGroup(e.target.value)} />}
              </L>
              <L t="Language question">
                <select value={s.ask_language} disabled={dis} onChange={(e) => set({ ask_language: e.target.value })}>
                  <option value="required">Ask, and the answer is needed</option><option value="optional">Ask, but it can be left empty</option><option value="none">Do not ask</option>
                </select>
              </L>
              <L t="Who can raise it">
                <select value={s.centre_requestable ? "all" : "sch"} disabled={dis} onChange={(e) => set({ centre_requestable: e.target.value === "all" })}>
                  <option value="all">Centre volunteers and schedulers</option><option value="sch">Schedulers only</option>
                </select>
              </L>
              <L t="Note shown on the form (optional)"><input value={s.note} disabled={dis} maxLength={300} onChange={(e) => set({ note: e.target.value })} /></L>
              <label style={{ display: "flex", gap: 8, alignItems: "center", fontWeight: 400 }}><input type="checkbox" checked={s.active} disabled={dis} onChange={(e) => set({ active: e.target.checked })} /> Show in the request form</label>
              <label style={{ display: "flex", gap: 8, alignItems: "center", fontWeight: 400 }}><input type="checkbox" checked={s.regional_ok} disabled={dis} onChange={(e) => set({ regional_ok: e.target.checked })} /> Can be raised for All Kerala (shown on every centre page)</label>
              <label style={{ display: "flex", gap: 8, alignItems: "center", fontWeight: 400 }}><input type="checkbox" checked={s.venue_optional} disabled={dis} onChange={(e) => set({ venue_optional: e.target.checked })} /> A meeting: no hall questions, and the venue is optional</label>
            </div>
          )}

          {tab === "Public website" && (
            <div className="f" style={{ marginTop: 12 }}>
              <label style={{ display: "flex", gap: 8, alignItems: "center", fontWeight: 400 }}><input type="checkbox" checked={s.show_reg_link} disabled={dis} onChange={(e) => set({ show_reg_link: e.target.checked })} /> Show the registration link on the website. Off: only the contact number is shown.</label>
              <L t={s.centre_can_choose ? "Default for the centre" : "Registration"}>
                <select value={s.conducted_by} disabled={dis} onChange={(e) => set({ conducted_by: e.target.value, internal_portal: e.target.value === "Ashram" ? s.internal_portal !== false : s.internal_portal })}>
                  <option value="Ashram">Foundation program (registration on the Foundation portal, goes through web update)</option><option value="Centre">Centre program (the centre registers, publishes on Confirm)</option>
                </select>
              </L>
              <label style={{ display: "flex", gap: 8, alignItems: "center", fontWeight: 400 }}><input type="checkbox" checked={s.centre_can_choose} disabled={dis} onChange={(e) => set({ centre_can_choose: e.target.checked, conducted_by: e.target.checked && s.conducted_by === "Per request" ? "Ashram" : s.conducted_by })} /> Let the centre choose Centre program or Foundation program on the request form. The setting above is what the centre sees first, and the scheduler sees the centre's choice.</label>
              <label style={{ display: "flex", gap: 8, alignItems: "center", fontWeight: 400 }}><input type="checkbox" checked={s.internal_portal} disabled={dis} onChange={(e) => set({ internal_portal: e.target.checked })} /> Publish on our internal website. This is the default for each request, and the scheduler can turn it off for one request.</label>
              <L t="Public program it publishes to">
                <select value={link} disabled={dis} onChange={(e) => pickLink(e.target.value)}>
                  <option value="">Not linked</option>
                  {pubs.map((p) => <option key={String(p.id)} value={String(p.id)}>{p.name}</option>)}
                  <option value={NEWG}>Create a new public program…</option>
                </select>
                {!link && s.internal_portal && <div className="sub">Needed to publish. Choose one or create a new one.</div>}
              </L>
              {link && (
                <>
                  <div className="sub" style={{ gridColumn: "1 / -1" }}>{link === NEWG ? "This is created on the public website when you save." : "Changes here update the public website."}</div>
                  <L t="Name on the website"><input value={pf.name} disabled={dis} onChange={(e) => setPf({ ...pf, name: e.target.value })} /></L>
                  <L t="Short description"><input value={pf.sub} maxLength={160} disabled={dis} onChange={(e) => setPf({ ...pf, sub: e.target.value })} /></L>
                  <L t="Shown inside">
                    <select value={pf.parent} disabled={dis} onChange={(e) => setPf({ ...pf, parent: e.target.value })}>
                      <option value="">Its own program</option>{parents.map((p) => <option key={String(p.id)} value={String(p.id)}>{p.name}</option>)}
                    </select>
                  </L>
                  <L t="Image">
                    {pf.image_url && !pf.file && <div className="sub">An image is set. Choose a file only to replace it.</div>}
                    <input type="file" accept="image/*" disabled={dis} onChange={(e) => setPf({ ...pf, file: e.target.files?.[0] ?? null })} />
                  </L>
                  <label style={{ display: "flex", gap: 8, alignItems: "center", fontWeight: 400 }}><input type="checkbox" checked={pf.details_external} disabled={dis} onChange={(e) => setPf({ ...pf, details_external: e.target.checked })} /> Details are on another website</label>
                  {pf.details_external && <L t="Details link"><input inputMode="url" placeholder="https://" value={pf.link} disabled={dis} onChange={(e) => setPf({ ...pf, link: e.target.value })} /></L>}
                  <L t="Card colour">
                    <input type="color" aria-label="Card colour" disabled={dis} value={pickedColour ? pf.colour : "#e6e6e6"} onChange={(e) => { setPickedColour(true); setPf({ ...pf, colour: e.target.value }); }} />
                    <div className="sub">{pf.colour && !pickedColour ? "A colour is set. Pick one only to change it." : link === NEWG ? "A soft colour is chosen for you unless you pick one." : ""}</div>
                  </L>
                </>
              )}
            </div>
          )}

          {tab === "Creatives" && (
            <div className="f" style={{ marginTop: 12 }}>
              <label style={{ display: "flex", gap: 8, alignItems: "center", fontWeight: 400 }}><input type="checkbox" checked={s.custom_creatives} disabled={dis || (creativeOnly && !orig)} onChange={(e) => set({ custom_creatives: e.target.checked, custom_items: e.target.checked && s.custom_items.length === 0 ? pitems : s.custom_items })} /> Centre coordinators can request custom creatives for this program</label>
              {s.custom_creatives && (
                <L t="What they can request">
                  <div>
                    {pitems.map((c) => (
                      <button key={c} type="button" className={`cap${s.custom_items.includes(c) ? " on" : ""}`} disabled={dis}
                        onClick={() => set({ custom_items: s.custom_items.includes(c) ? s.custom_items.filter((x) => x !== c) : [...s.custom_items, c] })}>{c}</button>
                    ))}
                  </div>
                  {s.custom_items.length > 0 && (
                    <div style={{ marginTop: 12 }}>
                      <div className="sub" style={{ marginBottom: 6 }}>Languages each item is made in</div>
                      {s.custom_items.map((c) => {
                        const cur = s.custom_languages[c] ?? ["Malayalam", "English"];
                        return (
                          <div key={c} style={{ display: "flex", gap: 16, alignItems: "center", padding: "4px 0", flexWrap: "wrap" }}>
                            <span style={{ minWidth: 140 }}>{c}</span>
                            {["Malayalam", "English"].map((l) => (
                              <label key={l} style={{ display: "inline-flex", gap: 4, alignItems: "center", fontWeight: 400 }}>
                                <input type="checkbox" disabled={dis} checked={cur.includes(l)}
                                  onChange={(e) => { const next = e.target.checked ? [...cur, l] : cur.filter((x) => x !== l); if (next.length) set({ custom_languages: { ...s.custom_languages, [c]: next } }); }} /> {l}
                              </label>
                            ))}
                          </div>
                        );
                      })}
                    </div>
                  )}
                  <div className="sub">Only requests for this program appear in the coordinator&apos;s list. The items come from Custom creatives in Settings.</div>
                </L>
              )}
              {!s.custom_creatives && <div className="sub">Off. Centre coordinators cannot request custom creatives for this program.</div>}
            </div>
          )}

          {tab === "Fee and assignment" && (
            <div className="f" style={{ marginTop: 12 }}>
              <L t="Paid or free">
                <select value={s.fee} disabled={dis || !!orig} onChange={(e) => set({ fee: e.target.value })}><option>Free</option><option>Paid</option></select>
                {orig && <div className="sub">Fixed for each program. Fee amounts are set under Fees.</div>}
              </L>
              <L t="Assignment">
                <select value={s.assignment} disabled={dis} onChange={(e) => set({ assignment: e.target.value })}><option>Required</option><option>Optional</option><option>None</option></select>
                <div className="sub">None means nobody is assigned and the Ishanga picker is not shown.</div>
              </L>
              {s.assignment !== "None" && (
                <label style={{ display: "flex", gap: 8, alignItems: "center", fontWeight: 400 }}><input type="checkbox" checked={s.centre_can_say_assigned} disabled={dis} onChange={(e) => set({ centre_can_say_assigned: e.target.checked })} /> Let the centre say on the request form whether a conducting volunteer is already assigned (Yes or No). The scheduler can change this when confirming. Yes means nobody needs to be picked.</label>
              )}
              <L t="Can be assigned to (any one)">
                <div>
                  {CAPL.map((c) => (
                    <button key={c} type="button" className={`cap${has(s.capabilities, c) ? " on" : ""}`} disabled={dis || s.assignment === "None"}
                      onClick={() => set({ capabilities: has(s.capabilities, c) ? s.capabilities.filter((x) => x.toLowerCase() !== c.toLowerCase()) : [...s.capabilities, c] })}>{c}</button>
                  ))}
                </div>
                <div className="sub">None ticked means anyone.</div>
              </L>
            </div>
          )}

          <div className="acts" style={{ marginTop: 14 }}>
            {ed && <button disabled={busy} onClick={save}>{orig ? "Save changes" : "Create program"}</button>}
            <button className="o" onClick={() => router.push("/scheduling/settings/program-setup")}>{ed ? "Cancel" : "Back"}</button>
            {!ed && <span className="sub">Only an Admin can change program setup.</span>}
          </div>
        </div>
      )}
    </SetPage>
  );
}
