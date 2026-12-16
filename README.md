# SoE Teaching Assignment Hub

One shared source of truth for teaching assignments in the School of Education. It exists so that undergraduate (UG) and graduate (PG) programme coordinators and schedulers work from the same picture. The UG and PG schedulers edit the same records, and coordinators at both levels see who is teaching what across both. A lecturer's load is always counted across both levels, and it includes supervision and administrative duties as well as courses.

**Created by Dr. Rohan Jowallah**

> **Demo data.** Every person, staff ID, student ID and course in `data/seed.json` is fictional.

## What it does

- **One record per teaching assignment** (`sections`), linked to a faculty ID. The UG, PG and Combined dashboards are filtered views of the same rows.
- **Course limit**: 3 courses per semester, UG + PG combined. The Director can change this in Settings. A partial release lowers one lecturer's limit for the affected semester.
- **Director override**: an assignment over the limit can only be kept as *Pending Director Override*. The scheduler gives a reason and the type of additional role. Only the Director can approve or decline it, or ask for more information. A declined assignment returns to the scheduler unstaffed, and the coordinator is told. Every request and decision goes into the audit log and the Overrides Register.
- **Duty credit**: supervision (by level, role and student status), programme coordination, committees and other approved roles. Each duty type has a course-equivalent weighting that the Director sets. Weightings start **blank**. Two figures are shown: courses taught, and total workload (courses + duties). An amber "High total workload" warning appears when a lecturer is within the course limit but over the threshold.
- **Leave**: approved full leave is a **hard block** that nobody can override. Partial release lowers the course limit. If leave is entered after assignments already exist, those sections are flagged *Needs reassignment*, and the scheduler and coordinator are notified.
- **Conflict checks on every save**: leave block, course limit, high total workload, maximum credits, time clash, room double-booked or too small, and an adjunct without a signed contract. Unstaffed sections are flagged close to term start. Apart from the leave block and the course limit, schedulers can acknowledge a warning and continue, and each acknowledgement is logged.
- **Coordinators across UG and PG**: a coordinator can switch between **My programmes** and **All programmes (UG + PG)**. They see the workload of every lecturer teaching in their programmes, counted across both levels, with duties and leave status. If one of those lecturers is placed over the limit, the coordinator can ask the Director to approve it. **Coordinator notes** about a shared lecturer reach the other programmes' coordinators and the schedulers.
- **Workload of every lecturer, both levels**: under *All programmes → Workload: every lecturer*, any coordinator sees each lecturer's existing course count for the term (UG, PG, total against their limit) and which programmes they teach in, with the coordinators to contact. Duties, supervision and leave detail remain limited to a coordinator's own lecturers.
- **Direct messages**: a Messages page for one-to-one conversations between any two coordinators (UG or PG), and between any coordinator and the **Director** or the **UG / PG Schedulers** (either side can start). A message can be tagged with the lecturer and term it is about. The Director's approval queue and the scheduler's section form have "Message coordinator" buttons. Unread counts show in the menu. Only the two people in a conversation can read it.
- **People & Access**: a key **System Administrator** adds people, gives them roles, links coordinators to programmes, and deactivates leavers (history is kept). The Hub always keeps at least one active System Administrator, and the Director is told whenever someone gains or loses a key role or is deactivated.
- **Always clear who is signed in**: a banner under the header shows the person's name and the role they are working in, and a message confirms every sign-in and role switch.
- **Dashboards**: Scheduler Board (table + calendar, UG/PG/Combined), Faculty Load Panel, Director Overview (approval queue, register, workload, leave calendar, totals, settings), Coordinator Dashboard, My Teaching, Adjunct Contracts Tracker, Room Grid, Leave & Duties records, Archive and Audit Log.
- **Exports**: CSV, real Excel (.xlsx), PDF (print) and calendar (.ics). Enrolment numbers can be imported by CSV.
- **Archive**: closed terms and ended leave move off the active dashboards.

## Who sees what

| Role | Sees | Can change |
|---|---|---|
| System Administrator | The people directory, roles and teaching profiles; the audit log for those changes. No teaching, leave or contract detail. | Add people, give and remove roles, link coordinators to programmes, deactivate and reactivate accounts |
| Programme Coordinator | The whole UG + PG schedule (read-only outside their programmes) and every lecturer's course count against their limit. Full workload of the lecturers who teach in their programmes: courses at both levels, duties, supervision, leave dates. Never leave reasons or contract terms. Other lecturers on leave show as "Unavailable". | Submit requests. Edit or withdraw a request until the scheduler drafts it, then use "Request change". Ask the Director to approve an over-limit assignment in their programme. Write coordinator notes. Message other coordinators directly. |
| UG / PG Scheduler | All assignments at both levels, all loads, duties and leave dates (not leave reasons), coordinator notes | Own level's sections only. Can request overrides. Messages coordinators. |
| Faculty | Own profile, assignments, duties and leave only | Acknowledge / Query |
| Contracts / Admin officer | Contracts, leave (including reasons), duties, supervision | Contracts; enters leave, duty and supervision records |
| Director / Head | Everything, both levels (except other people's direct messages) | Messages coordinators. Approves leave, duties and overrides. Sets the course limit, threshold and weightings. Read-only on assignments. |

In the live system, Postgres **row-level security** enforces these rules (`supabase/migrations/`), not only the web page. Leave reasons and documents are stored in a separate table (`leave_private`) that schedulers and coordinators cannot read.

## Run it

**Demo (no setup).** Open the site and pick a person to sign in as. Demo data lives in your browser's localStorage. Use **Reset demo data** on the sign-in page to start again.

Locally:

```bash
python3 -m http.server 8000
```

then open http://localhost:8000.

**Live (Supabase).** See [docs/SUPABASE-SETUP.md](docs/SUPABASE-SETUP.md).

## Files

- `index.html`, `css/app.css`, `js/` — the web app (plain ES modules, no build step)
- `js/rules.js` — load calculation and conflict checks
- `js/policy.js` — the demo copy of the database access rules
- `js/api-demo.js` / `js/api-supabase.js` — demo backend / live backend (same interface)
- `supabase/migrations/` — schema, rules, triggers, RPCs and row-level security
- `supabase/seed.sql`, `data/seed.json` — demo data, generated by `python3 tools/make_seed.py`

© Dr. Rohan Jowallah. All rights reserved.
