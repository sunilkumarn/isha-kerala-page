"use client";

import { useRouter } from "next/navigation";
import { Children, useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { isAdmin, isCreativeCoordinator } from "@/lib/scheduling";
import { slugify } from "@/lib/slugify";
import { generatePastelColor } from "@/lib/colors";
import { invalidate } from "@/lib/refcache";
import { useMe } from "../../../MeContext";
import { SetPage } from "../../../SetPage";

type Setup = {
  name: string; active: boolean; conducted_by: string; fee: string; audience?: string | null; assignment: string; capabilities: string[]; internal_portal: boolean;
  centre_requestable: boolean; note: string; form_group: string | null; contact_group: string | null; ask_language: string; program_id: string | number | null;
  regional_ok: boolean; venue_optional: boolean; online: boolean; show_reg_link: boolean; centre_can_choose: boolean; centre_can_say_assigned: boolean; scheduled_in_app: boolean; custom_creatives: boolean; track_delivery: boolean; custom_items: string[]; custom_languages: Record<string, string[]>;
};
type Pub = { id: string | number; name: string; sub_text: string | null; parent_id: string | number | null; image_url: string | null; colour: string | null; details_external: boolean | null; external_link: string | null };
type PubForm = { name: string; sub: string; parent: string; details_external: boolean; link: string; colour: string; image_url: string | null; file: File | null };

const CAPL = ["IE", "90 day", "Satsang", "Guru Pooja", "SPS", "Hatha teacher"];
const NEWG = "__new";
const TABS = ["Request form", "Public website", "Fee and assignment", "Creatives"] as const;
const has = (a: string[], v: string) => a.some((x) => x.toLowerCase() === v.toLowerCase());
const EMPTY: Setup = { name: "", active: true, conducted_by: "Centre", fee: "Free", assignment: "Optional", capabilities: [], internal_portal: true, centre_requestable: true, note: "", form_group: null, contact_group: null, ask_language: "optional", program_id: null, regional_ok: false, venue_optional: false, online: false, show_reg_link: true, centre_can_choose: false, centre_can_say_assigned: false, scheduled_in_app: false, track_delivery: false, custom_creatives: false, custom_items: [], custom_languages: {} };
const toPubForm = (p: Pub | undefined, name: string): PubForm => ({ name: p?.name ?? name, sub: p?.sub_text ?? "", parent: p?.parent_id != null ? String(p.parent_id) : "", details_external: !!p?.details_external, link: p?.external_link ?? "", colour: p?.colour ?? "", image_url: p?.image_url ?? null, file: null });

/** A labelled control with its explanation on a quiet line underneath. */
const L = ({ t, help, children }: { t: string; help?: string; children: React.ReactNode }) => <div style={{ maxWidth: 480 }}><label>{t}</label>{children}{help && <div className="sub" style={{ marginTop: 4 }}>{help}</div>}</div>;
/** A tick box: its name in bold, the explanation on a quiet line underneath. */
const Ck = ({ t, help, checked, disabled, onChange }: { t: string; help?: string; checked: boolean; disabled?: boolean; onChange: (v: boolean) => void }) => (
  <label style={{ display: "flex", gap: 10, alignItems: "flex-start", fontWeight: 400, marginBottom: 0, maxWidth: 680 }}>
    <input type="checkbox" style={{ marginTop: 3 }} checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
    <span><b style={{ display: "block", fontSize: 13, fontWeight: 600 }}>{t}</b>{help && <span className="sub" style={{ display: "block", marginTop: 2 }}>{help}</span>}</span>
  </label>
);
/** A small heading over a bordered group; each item inside is separated by a hairline. */
const Sec = ({ t, children }: { t: string; children: React.ReactNode }) => {
  const items = Children.toArray(children).filter(Boolean);
  return (
    <div style={{ marginTop: 16 }}>
      <div className="sub" style={{ fontWeight: 600, marginBottom: 6 }}>{t}</div>
      <div style={{ border: "1px solid var(--line)", borderRadius: 10, padding: "0 14px" }}>
        {items.map((c, i) => <div key={i} style={{ padding: "12px 0", borderTop: i ? "1px solid var(--line)" : 0 }}>{c}</div>)}
      </div>
    </div>
  );
};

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
  const [cgroups, setCgroups] = useState<string[]>([]);   // the contact rows other programs already use
  const [newCg, setNewCg] = useState("");
  const [pubs, setPubs] = useState<Pub[]>([]);
  const [link, setLink] = useState<string>("");          // "" not linked, "__new" create a public program, otherwise the id of the linked one
  const [pf, setPf] = useState<PubForm>(toPubForm(undefined, ""));
  const [pickedColour, setPickedColour] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const msgRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (msg) msgRef.current?.scrollIntoView({ block: "center", behavior: "smooth" }); }, [msg]);   // the message is next to Save, so it is seen wherever the person was on the page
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
      setCgroups(Array.from(new Set(all.map((r) => (r.contact_group ?? "").trim()).filter((g) => !!g))).sort());
      if (n) {
        const r = all.find((x) => x.name === n);
        if (!r) setMsg("This program was not found.");
        else {
          setOrig(n);
          setS({ ...EMPTY, ...r, note: r.note ?? "", fee: r.fee ?? "Free", assignment: r.assignment ?? "Optional", conducted_by: r.conducted_by === "Centre" ? "Centre" : "Ashram", centre_can_choose: !!r.centre_can_choose || r.conducted_by === "Per request", centre_can_say_assigned: !!r.centre_can_say_assigned, scheduled_in_app: !!r.scheduled_in_app, capabilities: r.capabilities ?? [], ask_language: r.ask_language ?? "optional", form_group: r.form_group ?? null, regional_ok: !!r.regional_ok, venue_optional: !!r.venue_optional, show_reg_link: r.show_reg_link !== false, custom_creatives: !!r.custom_creatives, custom_items: r.custom_items ?? [], custom_languages: r.custom_languages ?? {} });
          trackWas.current = !!(r as { track_delivery?: boolean }).track_delivery;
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
    if (s.contact_group === NEWG && !newCg.trim()) return "Type the name of the new contact row.";
    if (link && !pf.name.trim()) return "The public program needs a name.";
    if (link && pf.details_external && !pf.link.trim()) return "Enter the details link, or untick the external details page.";
    if (link === "" && s.internal_portal) return "A program that is published on the website needs a public program. Choose one on the Public website tab, or untick publishing.";
    return null;
  };

  // Track delivery of announcement (sql/180): admin only, written only when it changed.
  const trackWas = useRef<boolean | null>(null);
  const saveTrack = async (name: string) => {
    if (!admin || (trackWas.current ?? false) === s.track_delivery) return;
    const r = await supabase.rpc("set_program_track_delivery", { p_name: name, p_on: s.track_delivery });
    if (r.error) throw new Error(r.error.message);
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
    if (bad) { setMsg(bad); if (/public program|details link/i.test(bad)) setTab("Public website"); msgRef.current?.scrollIntoView({ block: "center", behavior: "smooth" }); return; }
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
      const cgroup = s.contact_group === NEWG ? newCg.trim() : (s.contact_group ?? "").trim() || null;
      let row: Record<string, unknown> = {
        active: s.active, conducted_by: s.conducted_by, audience: (s.audience ?? "").trim() || null, assignment: s.assignment, capabilities: s.capabilities, internal_portal: s.internal_portal,
        centre_requestable: s.centre_requestable, note: s.note.trim() || null, form_group: group, contact_group: cgroup, ask_language: s.ask_language, program_id: programId, regional_ok: s.regional_ok, venue_optional: s.online || s.venue_optional, online: s.online, show_reg_link: s.show_reg_link, centre_can_choose: s.centre_can_choose, centre_can_say_assigned: s.assignment !== "None" && s.centre_can_say_assigned, scheduled_in_app: s.scheduled_in_app,
      };
      const save = (rw: Record<string, unknown>) => orig
        ? supabase.from("program_setup").update(rw).eq("name", orig).select("name")
        : supabase.from("program_setup").insert({ ...rw, name: s.name.trim(), fee: s.fee, centre_specific: false });
      let r = await save(row);
      // Until the online column exists in the database, save everything else rather than fail.
      if (r.error && /\bonline\b/i.test(r.error.message)) { const { online: _on, ...rest } = row; void _on; row = rest; r = await save(row); }
      // Until the audience or scheduled_in_app column exists in the database, save everything else rather than fail.
      if (r.error && /scheduled_in_app/i.test(r.error.message)) { const { scheduled_in_app: _s, ...rest } = row; void _s; r = await save(rest); }
      // Until sql/178 adds contact_group, save everything else rather than fail.
      if (r.error && /contact_group/i.test(r.error.message)) { const { contact_group: _c, ...rest } = row; void _c; r = await save(rest); }
      if (r.error && /audience/i.test(r.error.message)) { const { audience: _a, scheduled_in_app: _s, ...rest } = row; void _a; void _s; r = await save(rest); }
      if (r.error) throw new Error(r.error.code === "23505" ? "A program with this name already exists." : r.error.message);
      if (orig && !(r.data as unknown[] | null)?.length) throw new Error("Nothing was saved. Your account may not be allowed to change program setup, or this program no longer exists.");   // an update that matches no row gives no error of its own
      if (orig || s.custom_creatives) await saveCustom(orig ?? s.name.trim());
      await saveTrack(orig ?? s.name.trim());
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

  return (
    <SetPage title={title} sub={orig ? "Changes apply to new requests straight away." : "Creates the program for the request form and, if you choose, its page on the public website."}>
      <div><button className="o sm" onClick={() => router.push("/scheduling/settings/program-setup")}>Back to Program setup</button></div>
      {!ready ? <div className="sub">Loading.</div> : (
        <div className="card">
          <div className="tabs" role="tablist" style={{ display: "flex" }}>
            {TABS.filter((t) => !creativeOnly || t === "Creatives").map((t) => <button key={t} role="tab" aria-selected={tab === t} className={`tb${tab === t ? " on" : ""}`} onClick={() => setTab(t)}>{t}</button>)}
          </div>

          {tab === "Request form" && (
            <div>
              <Sec t="The program">
                <L t="Program name" help={orig ? "The name cannot be changed because old requests use it." : undefined}><input value={s.name} disabled={dis || !!orig} maxLength={80} onChange={(e) => set({ name: e.target.value })} /></L>
                <L t="Group on the request form">
                  <select value={s.form_group === NEWG ? NEWG : s.form_group ?? ""} disabled={dis} onChange={(e) => set({ form_group: e.target.value === "" ? null : e.target.value })}>
                    <option value="">Its own tile</option>
                    {groups.map((g) => <option key={g}>{g}</option>)}
                    <option value={NEWG}>A new group…</option>
                  </select>
                  {s.form_group === NEWG && <input style={{ marginTop: 6 }} value={newGroup} placeholder="Name of the new group" disabled={dis} onChange={(e) => setNewGroup(e.target.value)} />}
                </L>
                <L t="Contact row" help="The enquiry number this program uses, per centre, on the Contacts page, in new requests and on the website. Programs that name the same row share one number. None: the centre's default number.">
                  <select value={s.contact_group === NEWG ? NEWG : s.contact_group ?? ""} disabled={dis} onChange={(e) => set({ contact_group: e.target.value === "" ? null : e.target.value })}>
                    <option value="">None (the centre default number)</option>
                    {cgroups.map((g) => <option key={g}>{g}</option>)}
                    <option value={NEWG}>A new contact row…</option>
                  </select>
                  {s.contact_group === NEWG && <input style={{ marginTop: 6 }} value={newCg} maxLength={60} placeholder="Name of the new contact row" disabled={dis} onChange={(e) => setNewCg(e.target.value)} />}
                </L>
                <L t="Note shown on the form (optional)"><input value={s.note} disabled={dis} maxLength={300} onChange={(e) => set({ note: e.target.value })} /></L>
              </Sec>
              <Sec t="What the centre is asked">
                <L t="Language question">
                  <select value={s.ask_language} disabled={dis} onChange={(e) => set({ ask_language: e.target.value })}>
                    <option value="required">Ask, and the answer is needed</option><option value="optional">Ask, but it can be left empty</option><option value="none">Do not ask</option>
                  </select>
                </L>
                <Ck t="A meeting" help="No hall questions, and the venue is optional." checked={s.online || s.venue_optional} disabled={dis || s.online} onChange={(v) => set({ venue_optional: v })} />
                <Ck t="Online" help="No venue: the venue and its details are not asked or shown for this program." checked={s.online} disabled={dis} onChange={(v) => set({ online: v })} />
              </Sec>
              <Sec t="Who can raise it">
                <L t="Who can raise it">
                  <select value={s.centre_requestable ? "all" : "sch"} disabled={dis} onChange={(e) => set({ centre_requestable: e.target.value === "all" })}>
                    <option value="all">Centre volunteers and schedulers</option><option value="sch">Schedulers only</option>
                  </select>
                </L>
                <Ck t="Show in the request form" checked={s.active} disabled={dis} onChange={(v) => set({ active: v })} />
                <Ck t="Can be raised for All Kerala" help="Shown on every centre page." checked={s.regional_ok} disabled={dis} onChange={(v) => set({ regional_ok: v })} />
              </Sec>
            </div>
          )}

          {tab === "Public website" && (
            <div>
              <Sec t="How people register">
                <L t={s.centre_can_choose ? "Default for the centre" : "Registration"} help="Foundation program: registration is on the Foundation portal and goes through web update. Centre program: the centre registers, and it publishes on Confirm.">
                  <select value={s.conducted_by} disabled={dis} onChange={(e) => set({ conducted_by: e.target.value, internal_portal: e.target.value === "Ashram" ? s.internal_portal !== false : s.internal_portal })}>
                    <option value="Ashram">Foundation program</option><option value="Centre">Centre program</option>
                  </select>
                </L>
                <Ck t="Let the centre choose" help="The centre picks Centre program or Foundation program on the request form, starting from the default above. The scheduler sees the centre's choice and can change it." checked={s.centre_can_choose} disabled={dis} onChange={(v) => set({ centre_can_choose: v, conducted_by: v && s.conducted_by === "Per request" ? "Ashram" : s.conducted_by })} />
                <Ck t="Show the registration link on the website" help="Off: only the contact number is shown." checked={s.show_reg_link} disabled={dis} onChange={(v) => set({ show_reg_link: v })} />
              </Sec>
              <Sec t="Internal website">
                <Ck t="Publish on our internal website" help="The default for each request. The scheduler can turn it off, or on, for one request." checked={s.internal_portal} disabled={dis} onChange={(v) => set({ internal_portal: v })} />
                <L t="Public program it publishes to" help={!link && s.internal_portal ? "Needed to publish. Choose one or create a new one." : link === NEWG ? "This is created on the public website when you save." : link ? "Changes below update the public website." : undefined}>
                  <select value={link} disabled={dis} onChange={(e) => pickLink(e.target.value)}>
                    <option value="">Not linked</option>
                    {pubs.map((p) => <option key={String(p.id)} value={String(p.id)}>{p.name}</option>)}
                    <option value={NEWG}>Create a new public program…</option>
                  </select>
                </L>
              </Sec>
              {link && (
                <Sec t="Listing on the public website">
                  <L t="Name on the website"><input value={pf.name} disabled={dis} onChange={(e) => setPf({ ...pf, name: e.target.value })} /></L>
                  <L t="Short description"><input value={pf.sub} maxLength={160} disabled={dis} onChange={(e) => setPf({ ...pf, sub: e.target.value })} /></L>
                  <L t="Shown inside">
                    <select value={pf.parent} disabled={dis} onChange={(e) => setPf({ ...pf, parent: e.target.value })}>
                      <option value="">Its own program</option>{parents.map((p) => <option key={String(p.id)} value={String(p.id)}>{p.name}</option>)}
                    </select>
                  </L>
                  <L t="Image" help={pf.image_url && !pf.file ? "An image is set. Choose a file only to replace it." : undefined}>
                    <input type="file" accept="image/*" disabled={dis} onChange={(e) => setPf({ ...pf, file: e.target.files?.[0] ?? null })} />
                  </L>
                  <Ck t="Details are on another website" checked={pf.details_external} disabled={dis} onChange={(v) => setPf({ ...pf, details_external: v })} />
                  {pf.details_external && <L t="Details link"><input inputMode="url" placeholder="https://" value={pf.link} disabled={dis} onChange={(e) => setPf({ ...pf, link: e.target.value })} /></L>}
                  <L t="Card colour" help={pf.colour && !pickedColour ? "A colour is set. Pick one only to change it." : link === NEWG ? "A soft colour is chosen for you unless you pick one." : undefined}>
                    <input type="color" aria-label="Card colour" disabled={dis} value={pickedColour ? pf.colour : "#e6e6e6"} onChange={(e) => { setPickedColour(true); setPf({ ...pf, colour: e.target.value }); }} />
                  </L>
                </Sec>
              )}
            </div>
          )}

          {tab === "Creatives" && (
            <div>
              <Sec t="Announcement message">
              <Ck t="Track delivery of announcement" help={s.track_delivery ? "On: the communication team marks each message delivered." : "Off: the communication team only copies the message."} checked={!!s.track_delivery} disabled={!admin} onChange={(v) => setS({ ...s, track_delivery: v })} />
              </Sec>
              <Sec t="Custom creatives">
              <Ck t="Centre coordinators can request custom creatives for this program" help={s.custom_creatives ? undefined : "Off: centre coordinators cannot request custom creatives for this program."} checked={s.custom_creatives} disabled={dis || (creativeOnly && !orig)} onChange={(v) => set({ custom_creatives: v, custom_items: v && s.custom_items.length === 0 ? pitems : s.custom_items })} />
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
              </Sec>
            </div>
          )}

          {tab === "Fee and assignment" && (
            <div>
              <Sec t="Fee">
              <L t="Paid or free" help={orig ? "Fixed for each program. Fee amounts are set under Fees." : undefined}>
                <select value={s.fee} disabled={dis || !!orig} onChange={(e) => set({ fee: e.target.value })}><option>Free</option><option>Paid</option></select>
              </L>
              </Sec>
              <Sec t="Who it is for">
              <L t="Audience" help="Shown on the request cards, for example Public or Meditators. Leave it empty to show nothing.">
                <input list="aud-list" value={s.audience ?? ""} disabled={dis} maxLength={40} onChange={(e) => set({ audience: e.target.value })} placeholder="Public" />
                <datalist id="aud-list"><option value="Public" /><option value="Meditators" /><option value="Volunteers" /></datalist>
              </L>
              </Sec>
              <Sec t="Who conducts it">
              <L t="Assignment" help="None means nobody is assigned and the Ishanga picker is not shown.">
                <select value={s.assignment} disabled={dis} onChange={(e) => set({ assignment: e.target.value })}><option>Required</option><option>Optional</option><option>None</option></select>
              </L>
              <Ck t="Scheduled in the app" help="The app plans who conducts it (for example Satsang). Changes from the Ishanga calendar sheet do not send notifications for these requests." checked={s.scheduled_in_app} disabled={dis} onChange={(v) => set({ scheduled_in_app: v })} />
              {s.assignment !== "None" && <Ck t="Let the centre say whether a conducting volunteer is already assigned" help="A Yes or No on the request form. The scheduler can change it when confirming. Yes means nobody needs to be picked." checked={s.centre_can_say_assigned} disabled={dis} onChange={(v) => set({ centre_can_say_assigned: v })} />}
              <L t="Can be assigned to (any one)" help="None ticked means anyone.">
                <div>
                  {CAPL.map((c) => (
                    <button key={c} type="button" className={`cap${has(s.capabilities, c) ? " on" : ""}`} disabled={dis || s.assignment === "None"}
                      onClick={() => set({ capabilities: has(s.capabilities, c) ? s.capabilities.filter((x) => x.toLowerCase() !== c.toLowerCase()) : [...s.capabilities, c] })}>{c}</button>
                  ))}
                </div>
              </L>
              </Sec>
            </div>
          )}

          {msg && <div ref={msgRef} className="why" role="alert" style={{ marginTop: 14 }}><div>{msg}</div></div>}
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
