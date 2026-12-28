# Project map

A plain-language map of the Isha Kerala site and its scheduling app, for someone who cannot see the code.
Written from the code on the `staging` branch, 2026-12-21. Names in `code font` are exact and can be searched.

Important about the schema: only four SQL files are in the repo (`sql/`). Of the tables below, only the five
`ishanga_calendar_*` tables (and `program_setup.scheduled_in_app`) have their definition here, in
`sql/169_ishanga_calendar_sync.sql`. For every other table the columns were read from what the code selects and
writes, so their types are inferred (marked "inferred"), and primary keys, foreign keys and RLS policies are
**unclear** unless stated.

Stack: Next.js 16 (App Router, Turbopack), React 19, TypeScript, Supabase (Postgres, Auth, Storage, RLS), Vercel.
Two databases: staging and production (production is reached only through `main`).

---

## 1. Screens and routes

### Public site (anyone, no sign-in)

| Route | What it is for |
|---|---|
| `/` | Home page: upcoming programs, volunteering, centres. |
| `/programs` | Upcoming programs list. |
| `/programs/[programSlug]` | One program and where it runs. Old numeric-id URLs redirect to the slug. Production caches it (`revalidate = 300`). |
| `/programs/[programSlug]/centers/[citySlug]` | One program at one centre. |
| `/centers` | All centres with their centre-specific contacts. |
| `/centers/[citySlug]` | One centre and its programs. Production caches it (`revalidate = 300`). |
| `/center-programs` | Programs grouped by city. |
| `/contact` | "Connect with a Volunteer": contacts by centre. |
| `/kerala-community` | Centres that have a WhatsApp group link. |
| `/volunteering/kerala` | Expression of volunteering interest form (writes `volunteering_interests`). |
| `/request` | The open program request form: the same form volunteers use, for anyone with the link. Only programs with `active` and `centre_requestable` are offered; a request is saved as `Submitted` and unassigned (`sql/2026-12-03_open_request_form.sql`). |
| `/upcoming/[token]` | Read-only list of upcoming programs for a valid, un-revoked share link (`upcoming_for_token` RPC). Centre, program, dates and status only; no names or phones. |
| `/share-program/[token]` | Server route behind a shared program link. |
| `/login` | Sign-in. People in `app_users` go to the scheduling app. |
| `/reset-password` | Landing page of the "Forgot password" email. |

### `/schedule` and the old `/admin` addresses

The old `/admin` site is gone; its pages are the Website pages under Settings. `next.config.ts` sends each old `/admin/...` address to the
matching page. Everyone signs in at `/login` and lands on `/scheduling`. `middleware.ts` only guards `/api/admin/*` (signed in).
- `/schedule`: an internal schedule list (`internal_schedules`) for signed-in users. Whether it is still used is unclear.

### Scheduling app (`/scheduling/*`)

Signing in loads the person's `app_users` row. With no row, an inactive row or no roles, they see "No access yet".
Role helpers are explained in section 3: isStaff means admin, scheduling, hatha_scheduling or web_update.

| Route | On-screen name | For | Who sees it |
|---|---|---|---|
| `/scheduling` | Home (staff) / My requests (requester) / Overview (admin) | Dashboard plus the request tabs New requests, Awaiting web update, Web updated, Cancelled. | Everyone except creative/communication-only people, who are sent to their own page. |
| `/scheduling/new` | New request | The request form (`RequestForm.tsx`). | Everyone except creative-only people. |
| `/scheduling/[id]` | (request detail) | One request with its history, status actions and changes (`RequestPanel.tsx`). | People who can read that request (RLS). |
| `/scheduling/[id]/edit` | Edit request | Field-by-field edit with a required note. | Staff (unclear for requesters). |
| `/scheduling/ishangas` | Ishanga Calendar | Who teaches where, day by day (section 5). | isStaff. Planning: admin or `scheduling`, and only for Ishangas `canPlanFor` allows. |
| `/scheduling/satsang` | Satsang Ishanga Calendar | Sunday Satsang planning per centre (section 5). | isStaff. Planning: admin or `scheduling`. |
| `/scheduling/share` | Share upcoming programs | Makes or revokes the public `/upcoming/[token]` link and builds a WhatsApp message. | isStaff. |
| `/scheduling/creatives` | Creatives / Dashboard | The creative team's work list. | isCreative or `communication`. |
| `/scheduling/communication` | Communication | Messages to send to groups for each program. | `communication` or admin. |
| `/scheduling/people` | People (admin) / Centre communication (communication) | Logins (`app_users`), teachers/Ishangas (`teachers`) and people without a login (`centre_coordinators`), by vertical. | admin; `communication` sees the Centre communication part. |
| `/scheduling/account` | (account) | Change own password. | Everyone signed in. |
| `/scheduling/mandala` | Mandala Home | Five numbers (`MANDALA_TASKS`), each a list of programs from the confirmed requests (`mandalaTasks` in `lib/waGroups.ts`): Assign supporters, Create group, Send message, To merge, Running. `?t=` keeps the list. The chosen program is beside the list (`mandala/Detail.tsx`), on phones its own screen (`useDetailScreen`). An imported group has no `request_id` and never shows. Day 1 is the Sunday within the program's dates (`mandalaStart`). A group is To merge when the same program starts again at its centre, or its days are over; never when its rule says the group stays (`keep`). | admin, `mandala_scheduling`. |
| `/scheduling/groups` | Groups / My groups (a centre coordinator) | All WhatsApp groups (`wa_groups`), member counts and their history. The point of contact is one of the centre's coordinators (`group_contacts()`, `contactOf` in `lib/waGroups.ts`), saved in `contact_email`, shown by name. | admin and `mandala_scheduling` manage; `communication` reads and counts; a `requester` sees and counts their own centres' groups (`wa_groups.city_id`). |

Settings (the gear). `/scheduling/settings` itself only redirects to the first settings page the person may see.
All settings pages use `SetPage`. The code says "visible to every volunteer role; only the admin can change them",
but the real write rules are in RLS (unclear for most).

| Route | On-screen name | Group | What it edits | Who sees it |
|---|---|---|---|---|
| `/scheduling/settings/program-setup` (+ `/edit`) | Program setup | Programs | `program_setup` (one row per request program: Active, Conducted by, Fee, Assignment, capabilities, form group, language question, Scheduled in the app, …), the linked public `programs` row and its image, and custom creative items per program. | isStaff or creative coordinator (the coordinator only edits the Creatives tab). |
| `/scheduling/settings/custom-creatives` | Custom creatives | Programs | `custom_creative_items` (what a centre can ask the creative team for). | Creative coordinator (and admin). |
| `/scheduling/settings/plan-labels` | Plan labels | Programs | `plan_labels`: Calendar label, Colour, Default days, Kind, Matches requests for, Days, Language. A label in use cannot be removed. | admin. |
| `/scheduling/settings/fees` | Fees | Programs | `fees` (tier amounts) and `fee_overrides` (district or centre). | admin. |
| `/scheduling/settings/mandala` | Mandala | Mandala | `wa_settings`. `mandala_programs`: the rules, `{program, offering?, days, name, keep?}` (`name`: how a new group is named, `{centre}`, `{place}` and `{month}` filled in; `keep`: never merged; a plain program name = 40 days and the default name), read by `readRules` and matched by `ruleFor` in `lib/waGroups.ts`; also the days window and the welcome message. | admin, `mandala_scheduling`. |
| `/scheduling/settings/ishanga-sync` | Ishanga calendar sync | Programs | `ishanga_calendar_settings`, `ishanga_calendar_columns` (the column mapping), `ishanga_calendar_place_map` (which sheet place is which centre); runs Sync now. There is no separate "Sheet mapping" screen: the mapping is a part of this page. | isStaff sees it; admin confirms the mapping; admin or `scheduling` syncs. |
| `/scheduling/settings/templates` | Templates | Programs | `message_templates` (and `communication_templates` reads). | admin or `communication`. |
| `/scheduling/settings/centres` | Centres | Places | `cities` (name, `short_name`, slug, `show_on_site`) and `centre_settings` (tier, district, group email, active). | admin. |
| `/scheduling/settings/venues` | Venues | Places | `venues` (address, pincode, map link, Malayalam name/address). | admin. |
| `/scheduling/settings/temples` | Temples | Places | `temples`. | admin. |
| `/scheduling/settings/institutions` | Private institutions | Places | `institutions` (via `save_institution` / `update_institution`). | admin, `scheduling`, `hatha_scheduling`. |
| `/scheduling/settings/short-links` | Short links | Website | `short_links` (registration short link by centre, kind and place). | isStaff. |
| `/scheduling/settings/contacts` | Contacts | Website | `contacts` (phone by centre and program type). | isStaff, or a requester with centres. |
| `/scheduling/settings/source-files` | Source files | Website | `creative_sources`. | Creative coordinator (and admin). |
| `/scheduling/settings/website-sessions` | Website sessions | Website | `sessions`. One that a request published is changed in the request (`request_sessions`). | admin or `website_admin`. |
| `/scheduling/settings/website-programs` | Website programs | Website | `programs` (name, text, image, parent, colour, details link); deletes through `delete_website_program`. | admin or `website_admin`. |
| `/scheduling/settings/centre-images` | Centre images | Website | `cities.image_url`, through `set_city_image`. | admin or `website_admin`. |
| `/scheduling/settings/volunteering` | Volunteering interest | Website | `volunteering_interests` (list, status, download). | admin or `website_admin`. |

### Server routes (`app/api`)

| Route | What | Who |
|---|---|---|
| `GET /api/ishanga-calendar` | Returns the Google service account's email, so the page can say who to share the sheet with. | Any of the four calendar roles (`canRead`). |
| `POST /api/ishanga-calendar` | "Read columns": reads the sheet tab and returns column pairs, places and the fingerprint. Saves nothing. | admin (`canMap`). |
| `POST /api/ishanga-calendar/sync` | Sync now: a plan first, then apply with the plan's key. | admin or `scheduling` (`canSync`). |
| `GET /api/ishanga-calendar/planned` | The dashboard's "Planned, no request yet" count. Kept in memory for 5 minutes. | admin or `scheduling`. |
| `POST /api/admin/people-login` | Creates or resets a sign-in. Uses the service role key (`createSupabaseAdminServerClient`, `lib/supabase-server.ts`). The only service-role use in the app. | admin (checked in `app_users`). |
| `POST /api/suggest-ml` | Suggests a Malayalam venue name and address (Sarvam AI, `SARVAM_API_KEY`). Saves nothing. | `scheduling`, `web_update`, `creative_coordinator`. |
| `GET /api/programs` | Public programs list. | Anyone. |

The Ishanga routes reach the database with the caller's own token and the anon key (`caller()`, `lib/ishangaServer.ts`),
so RLS applies. Google access uses the server env `GOOGLE_SERVICE_ACCOUNT_JSON` (`lib/googleSheets.ts`).

---

## 2. Tables

The `ishanga_calendar_*` tables have their exact types from SQL 169. For all the others the types are inferred, and the
primary key is shown as "id (inferred)" when the code uses `id`.

### Scheduling core

**`app_users`**: one row per person who can sign in.
- PK `email` (inferred).
- Columns: `email` text, `full_name` text, `phone` text, `roles` text[], `active` bool, `centre_ids` uuid[] (their centres if requester), `plans_for` text[] (which Ishanga groups they may plan, values from `PLAN_GROUPS`), `bell_seen_at` timestamptz.
- Read by every scheduling page (layout). Written by People.

**`teachers`**: Ishangas and teachers.
- PK `id` uuid.
- Columns: `name` text, `active` bool, `full_time` bool, `tags` text[] (only `"90 day"` is written), `capabilities` text[] (`IE`, `Satsang`, `Guru Pooja`, `SPS`, `Hatha teacher`), `email` text, `phone` text, `centre_id` uuid (inferred FK `cities.id`).
- Read by both calendars, the request form/panel (`IshangaPicker`) and the sync. Written by People.

**`requests`**: one program request from a centre.
- PK `id` uuid.
- Columns:
  - `city_id` (FK `cities.id`, inferred), `venue_id` (FK `venues.id`, inferred), `teacher_id` (FK `teachers.id`, inferred; the assigned Ishanga).
  - `program_name` text (a `program_setup.name`, optionally with `" (Private institution)"` at the end).
  - `status` text, `start_date` date, `end_date` date (empty = one day), `language` text.
  - `details` jsonb, `created_by` text (email), `created_at`, `updated_at`.
  - `creative_state` text, `creative_links` jsonb, `message_delivered_at` timestamptz.
- `details` keys seen in the code: `place`, `sender`, `senderPhone`, `contact`, `note`, `otherName`, `youth`, `kind`, `boarding`, `boardingMl`, `boardingMap`, `regLink`, `shortLink`, `webSubmittedAt`, `venueChange`, `contactChange`, `cancelChange`, `cxReason`, `creativeName`, `creativePhone`, `forRequest`, `origin`, `month`, `title`, `program`.
- Read by Home/dashboard, request pages, both calendars, Creatives, Communication and the sync. Written by the request form, the request panel and RPCs (`publish_request`, `cancel_request`, `change_request_*`).

**`request_history`**: one line per change to a request.
- Columns: `id`, `request_id` (FK `requests.id`, inferred), `at` timestamptz, `by_email` text, `by_name` text, `action` text, `changes` jsonb.
- Written by the request pages, and by the sync with action `"Ishanga calendar changed"` and `changes: {teacher, lines}`.
- Read by the request panel, the Bell and the calendar ("assigned by").

**`program_setup`**: one row per request program.
- PK `name` (inferred; updates match on `name`).
- Columns:
  - `active`, `conducted_by` (`Centre`/`Ashram`), `fee` (`Free`/`Paid`), `assignment` (`Required`/`Optional`/`None`), `audience`, `capabilities` text[].
  - `internal_portal`, `centre_requestable`, `centre_can_choose`, `centre_can_say_assigned`, `centre_specific`, `default_city_id`, `note`, `form_group`, `sort_order`.
  - `ask_language` (`required`/`optional`/`none`), `regional_ok`, `venue_optional`, `show_reg_link`, `program_id` (FK `programs.id`, inferred), `custom_items`, `custom_languages`.
  - `scheduled_in_app` boolean not null default false (SQL 169).
- Read nearly everywhere (cached as `ps-*`). Written by Program setup.

**`plan_labels`**: the labels used on the Ishanga Calendar.
- PK `id`.
- Columns:
  - `label` text: the on-screen name, also matched against the sheet's program text.
  - `colour` text.
  - `kind` text: `c` Centre asks, `r` Regional or central, `o` Other.
  - `default_days` int.
  - `program_name` text: "Matches requests for", a `program_setup.name`, or empty.
  - `days` int: 4 or 7, Inner Engineering only; empty = any.
  - `language` text: `English`, `Hindi` or `Malayalam` (Inner Engineering and Free Inner Engineering Intro only); empty = any.
- Written by Plan labels; the calendar's "add your own" also inserts one. Read by both calendars, the sync and the planned route.

**`teacher_plans`**: an Ishanga's planned days in the app.
- PK `id`.
- Columns: `teacher_id` (FK `teachers.id`, inferred), `label_id` (FK `plan_labels.id`, inferred), `start_date` date, `end_date` date, `place` text (a centre name, matched to `cities.name` case-insensitively), `status` (`Planned`/`Confirmed`), `days` int, `by_email` (inferred from the "Planned by" text).
- Written by both calendars. Read by both calendars, the request picker and the planned route.

**`plan_log`**: the calendar's "Changes" list.
- Columns: `id`, `at`, `by_email`, `kind`, `text`.
- `kind` values: `p` planned, `a` added as confirmed, `e` edited, `r` removed.
- Written by both calendars; shown by name through `<Who>`.

**`satsang_slots`**: which centres hold Satsang on which Sunday.
- Columns: `id`, `sunday` date, `city_id`, `created_by` (email).
- Satsang Ishanga Calendar only.

### Ishanga calendar sync (SQL 169: exact types)

**`ishanga_calendar_settings`**: one row (PK `id` boolean = true).
- Columns: `sheet_id` text, `tab_name` text default `'Ishanga Scheduler'`, `names_row` int, `subheader_row` int, `first_data_row` int default 8, `date_col` text default `'A'`, `structure_fingerprint` text, `confirmed_by_name` text, `confirmed_at` timestamptz, `updated_at` timestamptz.

**`ishanga_calendar_columns`**: which sheet column pair is which Ishanga.
- PK `first_col` int (1-based).
- Columns: `heading` text, `teacher_id` uuid FK `teachers(id)` on delete set null (empty = ignore the column).

**`ishanga_calendar_place_map`**: which sheet place is which centre.
- PK `place_key` text (the place, lower-cased with only letters and digits kept).
- Columns: `place_text` text, `kind` text check `centre` / `not_a_centre` / `ignore`, `city_id` uuid FK `cities(id)` (only when `kind = 'centre'`).
- Unclear: a `display_text` column (SQL 171, "Show as") was asked for, but whether it exists is not confirmed, and the code does not use it.

**`ishanga_calendar_entries`**: what the sheet says.
- PK (`teacher_id` uuid FK `teachers(id)` on delete cascade, `entry_date` date).
- Columns: `program_text` text, `place_text` text, `synced_at` timestamptz. Index on `entry_date`.
- Only today onward is written.

**`ishanga_calendar_sync_log`**: one line per sync or mapping confirmation.
- PK `id` uuid.
- Columns: `at`, `by_name`, `kind` (`sync` / `confirm`), `changed_days`, `skipped_rows`, `note`.

### Places and centres

- **`cities`**: centres.
  - PK `id` uuid.
  - Columns: `name`, `short_name` (from SQL 172, max 24 on screen), `slug`, `image_url`, `show_on_site`, `email`, `med_name`, `med_phone`, `pot_name`, `pot_phone`, `updated_at`; the public pages also select `*`.
  - Used everywhere.
- **`centre_settings`**: centre details for scheduling. Columns: `city_id` (PK, inferred), `tier` int, `district`, `group_email`, `active`. Edited in Centres.
- **`centre_towns`**: towns per centre. Columns: `city_id`, `name`. Used by the request form (unclear exactly how).
- **`centre_coordinators`**: people without a login. Columns: `id`, `city_id`, `city_ids`, `name`, `phone`, `sort_order`, `vertical`. Edited in People.
- **`centre_people`**: people per centre. Columns: `id`, `city_id`, `kind` (`coordinator`, or the communication coordinators `meditators` and `potential_meditators`), `name`, `phone`. Not logins. Mandala Home sends its welcome message to one of them, `meditators` first (`recipientsOf` in `lib/waGroups.ts`, sql/200); Groups shows the `coordinator` when the centre has none in Team.
- **`venues`**: where programs are held.
  - Columns: `id`, `city_id`, `name`, `address`, `pincode`, `google_maps_url`, `name_ml`, `address_ml`, `ml_source` (for example `pending`), `active`, `slug` (unique, not null).
  - Edited in Venues.
- **`temples`**: temples for temple offerings. Columns: `id`, `city_id`, `name`, `address`, `pincode`, `google_maps_url`, `name_ml`, `address_ml`, `active`.
- **`institutions`**: private institutions. Columns: `id`, `city_id`, `name`, `address`, `pincode`, `map_url`, `name_ml`, `address_ml`, `contact_name`, `contact_phone`, `active`.
- **`contacts`**: phone numbers. Columns: `id`, `name` (for example "Kollam - Satsang"), `contact_group` (its contact row, sql/178; empty for a centre default number), `phone`, `email`, `city_id`, `is_center_specific`, `place`.
- **`city_images`**, **`city_whatsapp_links`**: public site only (columns unclear).

### Public site content

- **`programs`**: public programs.
  - Columns: `id`, `name`, `slug` (unique, not null), `sub_text`, `parent_id` (FK self), `image_url`, `colour`, `details_external`, `external_link`.
- **`sessions`**: published runs of a program. Columns include `program_id`, `venue_id`, `contact_id`, and a centre and dates (exact columns unclear).
- **`program_images`**: images per program (columns unclear).
- **`volunteering_interests`**: the volunteering form.
- **`internal_schedules`**: the `/schedule` page.

### Creatives, communication, links, fees

- **`creative_sources`**: Columns: `id`, `program`, `title`, `url`, `note`, `active`, `created_by`, `created_at`, `archived_at`.
- **`custom_creative_items`**: Columns: `id`, `name`, `sort_order`, `active`.
- **`central_series`**: Columns: `id`, `title`, `program`, `note`, `send_to`, `send_phone`, `last_month` (central creatives, through RPCs).
- **`message_templates`**: Columns: `id`, `name`, `program_name`, `language`, `variant`, `body`, `status` (`Draft` / `Approved`), `approved_at`.
- **`communication_templates`**: Columns: `program`, `language`, `body`.
- **`short_links`**: Columns: `id`, `city_id`, `kind` (one of `SHORT_KINDS`), `place`, `url`.
- **`share_links`**: Columns: `token`, `kind` (`upcoming`), `created_by`, `revoked`.
- **`fees`**: Columns: `key`, `amount`.
- **`fee_overrides`**: Columns: `scope`, `name`, `key`, `amount`.

### Storage buckets

- `General`: public site images.
- `program_images`: Program setup uploads.

### RPC functions

The app calls these, but they are not defined in the repo; what each one does is inferred from its name and the code that calls it:
- `has_role`, `open_form_data`, `submit_open_request`, `publish_request`, `cancel_request`.
- `change_request_venue`, `change_request_venue_new`, `change_request_contacts`, `change_request_boarding`, `set_request_boarding_ml`, `adopt_typed_venue`, `sync_venue_from_request`, `set_venue_ml`.
- `creative_action`, `creative_team`, `save_creative_source`, `set_creative_source_active`, `spawn_central_creatives`, `new_central_creative`, `stop_central_series`.
- `link_custom_creative`, `new_custom_creative_request`, `submit_open_custom_creative`, `set_program_custom_creatives`.
- `save_centre_contacts`, `save_type_contact`, `save_communication_template`, `save_institution`, `update_institution`.
- `centre_districts`, `share_link_valid`, `upcoming_for_token`, `mark_bell_seen`.

`can_plan_teacher` is named in a code comment as "the real check" for planning. Its definition is not in the repo.

---

## 3. Roles and permissions

Roles are stored in `app_users.roles`. The `Role` type is in `lib/scheduling.ts`. On-screen names come from `PERMS` in `people/page.tsx`.

| Role | On screen | Can do |
|---|---|---|
| `admin` | Admin | Everything: all settings, People, confirm the sheet mapping, sync, plan for anyone. |
| `scheduling` | Program Scheduling | Requests pipeline, plan on both calendars (only Ishangas their `plans_for` allows), sync the sheet. Satsang slots need `plans_for` to include `Satsang`. |
| `hatha_scheduling` | Hatha Scheduling | Without `scheduling` or admin (`isHathaOnly`): only the Hatha programs' requests, in Home, search, counts, the bell and by link, and no calendars (menu, pages or `/api/ishanga-calendar`). A Hatha program is one whose `program_setup.capabilities` include `Hatha teacher` (`isHathaProgram`). New request also offers every program the public link does: a request for another program goes in through `submit_open_request`, as on the public link, and then belongs to Program Scheduling. The database enforces it (`sql/191`: `hatha_only()`, `is_hatha_program()`). With `scheduling` or admin: everything those roles have. |
| `web_update` | Web update | Staff views; moves Awaiting web update → Web updated; short links. Cannot plan. |
| `website_admin` | Website admin | The Website pages: sessions, programs, centre images, volunteering interest (`sql/186`). Nothing else. |
| `communication` | Communication | Communication page, Templates, Centre communication in People. |
| `creative_coordinator` | Creative coordinator | Creatives (assign, review), Custom creatives, Source files, Program setup's Creatives tab. |
| `creative_volunteer` | Creative volunteer | Creatives assigned to them. |
| `requester` | Centre coordinator | Raises and follows requests for their `centre_ids`; Contacts for their centres. |
| `mandala_scheduling` | Mandala Scheduling | Mandala Home and Groups, nothing else (`groupsOnly` in `lib/navTree.ts`). Reads requests only through `mandala_confirmed_programs()` (`sql/194`). |

`has_role(r)` is a database function (definition not in the repo). The server routes ask it about `scheduling`,
`hatha_scheduling`, `web_update` and `admin`.

RLS policies in the repo:
- `ishanga_calendar_*` tables: no access at all for `anon`.
- `sched_read` (all five tables): select for `scheduling`, `hatha_scheduling`, `web_update` or `admin`.
- `admin_write` (settings, columns, place_map): everything, admin only.
- `sync_write` (entries): everything for `scheduling` or `admin`.
- `sync_log_insert` (sync_log): insert for `scheduling` or `admin`.
- `"public can read requestable programs"`: `anon` can read the `program_setup` rows that are `active` and `centre_requestable`.
- `"public can raise requests"`: `anon` can insert a request only if it is `Submitted`, has no `teacher_id`, no `created_by`, and its program is active and centre-requestable.

The comment in SQL 169 says the other tables follow "the same style as teachers and teacher_plans": read for the
four volunteer roles, with writes limited to some of them. The actual policies for every other table are **unclear**
(not in the repo).

---

## 4. Key logic and where it lives

| Name | File | Rule in plain words |
|---|---|---|
| `isAdmin` | `lib/scheduling.ts` | The person has the `admin` role. |
| `isStaff` | `lib/scheduling.ts` | The person has `admin`, `scheduling`, `hatha_scheduling` or `web_update`. "Staff" in code only; say volunteers on screen. |
| `canPlan` | `app/scheduling/ishangas/page.tsx` (local const), `app/scheduling/satsang/page.tsx` | May add or change plans at all: isStaff and (admin or `scheduling`). |
| `canPlanFor` | `lib/scheduling.ts` | Admin may plan anyone. Otherwise the person needs `scheduling` or `hatha_scheduling`. A full-time Ishanga needs `full` in `plans_for`. Anyone else needs one of their groups (`ishangaGroups`: capabilities and tags matched to `PLAN_GROUPS`, else `other`) in `plans_for`. `hatha_scheduling` adds `Hatha teacher`. Mirrors `can_plan_teacher` in the database. |
| `onCalendar` | `lib/scheduling.ts` | An Ishanga is on the Ishanga Calendar if full-time, or tagged `90 day`, or has capability `IE` or `Guru Pooja`. |
| `ACTIVE_STATUSES` | `lib/scheduling.ts` | `Submitted`, `Awaiting Web Update`, `Web updated`: the requests that still count. |
| `labelForRequest` | `lib/scheduling.ts` | A request's plan label is the one whose `program_name` equals the request's program (with " (Private institution)" removed), and whose `language` and `days` fit when the label sets them. If none fits, and the program has exactly one label, that label is used. Otherwise none. |
| `noRequestMark` | `lib/ishangaSheet.ts` | The ○ mark. The label has a `program_name` and the Ishanga is on the calendar. The date is today or later. The program is not `scheduled_in_app`. No active request has this Ishanga on that date. |
| `calendarCells`, `calendarMarks`, `openCircles`, `plannedItems`, `CAL_DAYS` (71) | `lib/ishangaSheet.ts` | What the calendar and the dashboard both count (section 5). |
| `placeText` | `lib/ishangaSheet.ts` | A sheet place is shown as its centre's `short_name`, else the centre's `name`, else the sheet's own text. |
| Ishanga calendar sync | `app/api/ishanga-calendar/sync/route.ts` + `lib/ishangaSheet.ts` | See the steps below this table. |
| `caller`, `canRead`, `canSync`, `canMap` | `lib/ishangaServer.ts` | Server role checks through `has_role`. Read: any of the four roles. Sync: `scheduling` or admin. Map: admin. |
| `cached`, `invalidate` | `lib/refcache.ts` | A few-minute browser cache for lists that rarely change. Settings pages clear it after saving. |

How the Ishanga calendar sync works:
1. It re-reads the sheet, and stops if the layout no longer matches the confirmed fingerprint.
2. It stops if a mapped column belongs to someone who is not active or not on the calendar.
3. It reads only today onward and compares with `ishanga_calendar_entries`.
4. It shows a plan.
5. On apply, it writes only the days that changed.
6. It adds a `request_history` line for each active request (not `scheduled_in_app`) whose new sheet entry no longer fits it: another label, another centre or not a centre, or a blank day.
7. It adds one `ishanga_calendar_sync_log` line.

`teacher_plans` is never changed by the sync.

**How a plan label decides whether a request is expected.** Two rules, and they differ:
- The ○ "no request yet" mark and the dashboard count (`noRequestMark` / `openCircles`): only **Matches requests for** (`plan_labels.program_name`) matters. Any label with a program, of any Kind, can show ○.
- The older orange "No request yet" text on an app chip and in the plan editor (`noRequest` in `calendarCells`): needs **Kind = Centre asks** (`kind = 'c'`) **and** Matches requests for. The plan must also end today or later, start within 30 days, and not overlap a request of the same program for that Ishanga.

**Possible values of enum-like columns**

| Column | Values |
|---|---|
| `plan_labels.kind` | `c` Centre asks · `r` Regional or central · `o` Other |
| `plan_labels.days` | empty (any) · 4 · 7 |
| `plan_labels.language` | empty (any) · `English` · `Hindi` · `Malayalam` |
| `teacher_plans.status` | `Planned` · `Confirmed` |
| `requests.status` | `Submitted` · `Awaiting Web Update` · `Web updated` · `Postponed` · `Cancelled` · `Archived` (`STATUSES`; moves allowed by `NEXT_STATUS`) |
| `requests.creative_state` | empty · `Assigned` · `Review` · `Ready` · `Shared` |
| `requests.details.kind` | `custom` (a custom creative request); other values unclear |
| `program_setup.conducted_by` | `Centre` · `Ashram` (old rows may hold another value, read as Ashram) |
| `program_setup.fee` | `Free` · `Paid` |
| `program_setup.assignment` | `Required` · `Optional` · `None` |
| `program_setup.ask_language` | `required` · `optional` · `none` |
| `program_setup.audience` | free text; suggested `Public`, `Meditators`, `Volunteers` |
| `teachers.capabilities` | `IE` · `Satsang` · `Guru Pooja` · `SPS` · `Hatha teacher` |
| `teachers.tags` | `90 day` (only value written) |
| `app_users.roles` | see section 3 |
| `app_users.plans_for` | `full` · `IE` · `90 day` · `Satsang` · `Guru Pooja` · `SPS` · `Hatha teacher` · `other` (`PLAN_GROUPS`) |
| `centre_coordinators.vertical` | `Centre coordination` · `Centre communication` · `Centre program coordination` · `Creatives` (`Team` comes from logins) |
| `plan_log.kind` | `p` · `a` · `e` · `r` |
| `ishanga_calendar_place_map.kind` | `centre` · `not_a_centre` · `ignore` |
| `ishanga_calendar_sync_log.kind` | `sync` · `confirm` |
| `short_links.kind` | `Malayalam` · `English` · `Youth Program` · `Institution` · `Free Yoga` · `Free Inner Engineering Intro` · `Guru Pooja` · `Guru Poornima` (`SHORT_KINDS`) |
| `share_links.kind` | `upcoming` |
| `message_templates.status` | `Draft` · `Approved` |
| `venues.ml_source` | `pending`; other values unclear |
| contact rows (`program_setup.contact_group`, sql/178) | set per program in Settings › Program setup; a program with none uses the centre default number. Since 178: `Inner Engineering` · `Satsang` · `Hatha Yoga` · `Ashram Visit` · `Free Yoga` · `Guru Pooja` · `Isha Sangamam` |

---

## 5. The calendar pages and the dashboard

### Ishanga Calendar (`/scheduling/ishangas`)

- **Layout:** one column per Ishanga and one row per day, from today for 71 days (`CAL_DAYS`). Only Ishangas for whom `onCalendar` is true are shown.
- **Filters** (`FILTERS`): `All`, `IE & Full time` (the default), `90 day`, `Guru Pooja`. A filter shows only if some Ishanga is in it.
  - The choice is kept in `?type=`; the default leaves `?type=` out.
  - Old values map to new ones: `Full time` and `IE` → `IE & Full time`.
  - A link that jumps to one Ishanga switches to a filter that includes them.
- **Key panel:** programs can be switched off, which dims them.
- **Tabs:** Calendar and Changes (the `plan_log`).
- **What a cell holds:** an app item (a request assigned to that Ishanga, or a `teacher_plans` row) and/or a sheet entry.
  - A plan is hidden when a request of its program for the same Ishanga overlaps it.
  - App and sheet are compared only after the first sync, and only for dates the sheet covers.

**Chip marks**

| Mark | Meaning |
|---|---|
| ● (filled dot) | The app item is confirmed. That covers every assigned request, whatever its status, and a plan with status `Confirmed`. |
| ○ (open dot, a button) | No request yet (`openCircles`): a plan that is not confirmed, or a sheet entry on a day with no app item, whose label has a program, and no active request covers that Ishanga and day. Tapping it explains why. |
| ≠ (a button, no text line) | Not in the sheet: the app has an item but the sheet has nothing there. ≠ replaces the dot. |
| "Differs from the sheet" | The app and the sheet disagree on label or centre. The chip shows Sheet and App tags. |
| Dashed outline | An app plan with status `Planned`. |
| "Place not set" | The chip's second line when there is no place. |

The Key line reads: "≠: the sheet says something else, or nothing · ○ no request yet · dashed: request not confirmed · ●: confirmed".

From the dashboard, `?nrq=1&prog=…` highlights the ○ chips of those programs and dims the rest.

### Satsang Ishanga Calendar (`/scheduling/satsang`, `SatsangPlan.tsx`)

- **Layout:** Sundays of a month. For each Sunday the scheduler marks which centres hold Satsang (`satsang_slots`), then places one Ishanga per centre. A plan is a one-day `teacher_plans` row with the Satsang label.
  - A centre with a Monthly Satsang request that Sunday is listed even if it was not marked.
  - An Ishanga can be at only one centre per Sunday.
  - When the centre's request arrives, the planned Ishanga is pre-selected.
- **Permissions:** marking centres needs admin, or `scheduling` with `Satsang` in `plans_for`. Placing needs `canPlan` and `canPlanFor`.
- **Filters:** none beyond the month and centre (unclear if any others).

### Dashboard (`/scheduling`, Home / Overview)

**Pipeline card**
- Planned (only for admin and `scheduling`): the count from `GET /api/ishanga-calendar/planned`.
  - It runs `calendarCells` → `calendarMarks` → `openCircles` → `plannedItems` on the server over the same 71 days, and counts **planned items**: one per run of consecutive ○ days for the same Ishanga, source, label and place.
  - ≠ days and confirmed plans are not counted. The result is kept for 5 minutes.
  - Clicking it opens `/scheduling/ishangas?nrq=1`.
  - A footer shows the next such plan.
- New requests: status `Submitted`.
- Awaiting web update: status `Awaiting Web Update`.
- Web updated: status `Web updated`, from 14 days ago on (older ones only with Show past).
- Cancelled: `Cancelled` and `Postponed`.
- `Archived` is never counted.
- The bar's total is Planned + New + Awaiting + Web updated (Cancelled is not in the bar).

**Programs widget**
- One row each for `Inner Engineering`, `Hatha Yoga`, `Monthly Satsang` and `Ashram Visit`. The other programs are grouped by their Program setup form group, or by the built-in `PGTYPE` table: Other regular programs, Annual offerings, Live streaming, Free offerings, Visits, Other programs.
- Each row's segments:
  - Planned, no request yet: `byProgram` from the planned route, keyed by `plan_labels.program_name`.
  - The four request stages, counted as in the Pipeline card.
- Clicking a request segment opens that tab filtered to those programs. Clicking the Planned segment opens the calendar with `?nrq=1&prog=…`.

---

## 6. Conventions

- **Words:** say "volunteers", never "staff", on screen (`isStaff` is a code name only).
- **Role names on screen:** "Program Scheduling" (`scheduling`) and "Hatha Scheduling" (`hatha_scheduling`).
- **Names, not emails:** show people by name, never email. Emails are stored (`by_email`, `created_by`) but shown through `<Who>` / `plainName` / `full_name`. Do not copy `plan_log.by_email` into what is shown.
- **No hardcoded program types:** a program's behaviour should come from data (`program_setup`, `plan_labels`, `teachers.capabilities`), not from names in code. See section 7 for places that still do it.
- **Fewer server requests:**
  - Batch reads with `Promise.all`.
  - Cache rarely changing lists (`lib/refcache.ts`).
  - Memoise server counts (planned route, 5 minutes).
  - Sync writes in one batched upsert.
- **Compact phone layouts:** the same lists on phone and desktop, tighter spacing on phone, no extra rows.
- **Keys and secrets:**
  - Server routes use the caller's token plus the anon key.
  - The service role key is used only in `people-login`.
  - Google credentials come only from `GOOGLE_SERVICE_ACCOUNT_JSON` on the server: never `NEXT_PUBLIC_`, never logged or returned.
- **Tests:** `node --test tests/` runs `tests/ishanga-calendar.test.mjs`, which imports `lib/ishangaSheet.ts` and `lib/scheduling.ts` directly. Shared logic that needs tests goes in import-free files such as `lib/ishangaSheet.ts`.
- **Migrations:**
  - Files are named `NNN_short_name.sql` with a running number (for example `169_ishanga_calendar_sync.sql`; 171 and 172 are mentioned in the code). Code comments refer to them as "SQL 95" or "SQL 105".
  - A person runs them by hand in the Supabase SQL editor, staging first and then production. Nothing runs them automatically, and there is no migrations folder or tool.
  - Most numbered files are kept outside the repo; only 169 is in `sql/`. The code often falls back when a newer column is missing (for example `plans_for`, `bell_seen_at`, `short_name`, `scheduled_in_app`, `audience`).
- **Branches:** work goes to `staging`; `main` is production and gets staging by a merge. `next.config.ts` differs between the two (the Supabase host) and is never carried over, and production keeps caching on the program and centre pages.

---

## 7. Open items and known gaps (noticed, not fixed)

1. **Schema not in the repo:** only SQL 169 and three older files are in `sql/`. Table definitions, keys, RLS for most tables, `has_role`, `can_plan_teacher` and all RPCs live only in the databases.
2. **SQL 172 file missing:** the code uses `cities.short_name` (from `172_centre_short_name.sql`), and the column exists on staging, but the file has not been added to `sql/`.
3. **SQL 171 "Show as" not built:** whether `ishanga_calendar_place_map.display_text` exists is unclear, and the code does not use it. It is waiting on a decision.
4. **Two "no request" rules:**
   - The ○ mark uses `program_name` only.
   - The older orange "No request yet" text on app chips and in the plan editor needs Kind = Centre asks, a 30-day window, and a same-program request overlap. That text is still drawn under the chip.
   - So a plan can show one signal and not the other.
5. **Key wording vs behaviour:** the Key says "dashed: request not confirmed", but every assigned request is drawn solid with ● (even `Submitted`). Dashed means a plan with status `Planned`.
6. **`hatha_scheduling` and planning:** `canPlanFor` lets `hatha_scheduling` plan Hatha teachers, but there is no Hatha calendar: Hatha Scheduling alone has no calendar pages (`sql/191`).
7. **Hardcoded program names:**
   - The dashboard (`SEP`, `PGTYPE`, `PK`, `CLS`).
   - `creativeForCentre` (Inner Engineering and Monthly Satsang go through communication).
   - `shortLinkKind`, `contactGroups`, `contactGroupForProgram`, `contactRowOf`.
   - The Plan labels page (Days only for Inner Engineering; Language also for Free Inner Engineering Intro).
   - `PLAN_GROUPS` and `CAPS`.
   - `onCalendar` (full-time / 90 day / IE / Guru Pooja).
8. **Website tables:** writing `programs`, `sessions` and the two image folders, and reading `volunteering_interests`, need `website_admin` or admin once `sql/186` is run. Before that, any signed-in person can change them.
9. **Dashboard numbers differ in kind:** Planned counts planned items (runs of days), while the request stages count requests. The Planned number on staging has not been checked by a signed-in run.
10. **`teacher_plans.place` is free text:** it is matched to a centre by name (case-insensitive), so a renamed centre or a typo breaks the centre comparison with the sheet.
11. **Missing columns are tolerated silently:** when a newer column is missing, saves drop the field instead of failing. Saving Program setup before `scheduled_in_app` or `audience` exists quietly drops those fields.
12. **Lint:** pre-existing errors in `app/scheduling/page.tsx` (6) and `prefer-const` for `rowErr` in `app/scheduling/layout.tsx`.
13. **Unclear:**
    - `/schedule` and `internal_schedules`: whether they are still used.
    - Columns of `sessions`, `program_images`, `city_images`, `city_whatsapp_links`, `centre_people`.
    - The other values of `requests.details.kind` and `venues.ml_source`.
