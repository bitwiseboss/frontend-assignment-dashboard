# Frontend assignment: "What do I do first?"

A redesigned **All work** triage dashboard for a production studio's work tracker, built on top of the original 50 jobs across 5 clients and 7 team members.

![The starting screen](docs/starting-screen.png)

All names, clients, and brands in this repo are made up.

---

## 1. The 3 Questions a Manager Asks at 10 am

When opening **All work** at 10 am, a manager shouldn't have to scan 50 identical rows to find fires. Every design decision on this screen optimizes for answering these three questions in **under 5 seconds**:

1. **What's late or blocked right now?**
   - Answered immediately by the clickable **KPI strip** (`Late now`, `Blocked`, `Client review`, `Due today`) and the **Needs Action Now** section pinned directly beneath the filters.
2. **Who or what is blocking it?**
   - Answered inline by **Waiting on …** pills on every `blocked` and `client_review` row, with the source clearly marked (`note` vs. `status`). Clicking a row opens the full reason inside the slide-over detail drawer.
3. **Which job needs my attention first?**
   - Answered by the **Start here first** spotlight card at the top of the page, powered by a transparent attention score (`blocked` +50, `overdue` +40 +5/day late, `due today` +25, `urgent` +30, `high` +15, `client_review` +10). In the Normal dataset (`today = 2026-11-20`), this surfaces **`WRD-128`** (*Location + props list for Bloom Men shoot* — Blocked & 4 days overdue) above the fold.

---

## 2. What Was Removed, Grouped, and Moved — and Why

| Change | What changed | Why |
| :--- | :--- | :--- |
| **Removed from the default row** | Separate `Type` column, repeated full text labels for every priority/status combination, and always-visible completed rows. | A flat 9-column table gave late, blocked, normal, and done items the same visual weight. Removing low-urgency columns from the scan line reduces eye travel without deleting any data — every field remains one click away in the **Detail Drawer**. |
| **Grouped** | Split the single 50-row list into 5 manager triage groups: **Needs Action Now** (overdue or blocked), **Due Today**, **Waiting on Client**, **Coming Up**, and **Completed** (collapsed by default). | Managers triage by *urgency and dependency*, not alphabetically by ID. Separating `Waiting on Client` from internal bottlenecks makes it obvious who needs a follow-up call vs. who needs internal unblocking. Collapsing `Completed` removes finished noise while keeping it accessible (and auto-expanding it whenever you search or filter). |
| **Moved** | Promoted the #1 job to a **Start here first** hero card; moved summary counts into **clickable KPI filter cards** above the list; moved full owner names/roles, `Type`, blocker details, and score breakdown into a **slide-over Detail Drawer**; turned dead sidebar `#` links into live quick-view and client filters; added a **Normal (50) / Empty (0) / Overloaded (250)** switcher and **light/dark mode** toggle. | Putting the answer to "what first?" above the fold eliminates scanning. Making the KPI cards clickable turns passive numbers into instant workflows. |

---

## 3. Data Integrity & `data/blocker-notes.json`

- **`data/work-items.json` and `data/people-and-clients.json` are completely unmodified.** All 50 original jobs and team/client records are preserved verbatim.
- **Why `data/blocker-notes.json` exists:** The original `work-items.json` marks 4 items (`WRD-128`, `WRD-113`, `WRD-120`, `WRD-121`) as `status: "blocked"`, but does not include a field explaining *who* or *what* is blocking them. Rather than mutating the original dataset, supplementary demo blocker notes live in a separate file (`data/blocker-notes.json`) and are explicitly tagged as:
  - `(note)` — supplementary demo note from `data/blocker-notes.json`
  - `(status)` — derived directly from `status === "client_review"` and `client` in `data/work-items.json`
- **Original vs. Derived separation:** In `js/data-service.js`, original fields remain top-level while computed metadata (`isOverdue`, `daysOverdue`, `attentionScore`, `group`, `ownerDetails`, `blocker`, `dataOrigin`) lives inside `item.derived`.
- **Overloaded (250 jobs) state:** Generated deterministically in memory by keeping the 50 original jobs intact and adding 200 labeled synthetic copies (`WRD-201`–`WRD-400`), visibly tagged `[5x]` in rows and `Synthetic 5x` in the detail drawer.

---

## 4. Architecture & Features

- **Zero-build Vanilla HTML/CSS/ES Modules** — kept the repository's original tech stack for simplicity, speed, and easy deployment.
- **Modular JS:**
  - `js/data-service.js` — parallel JSON loading, UTC-safe date math, blocker resolution, attention scoring, and 3-state dataset builder (`normal`, `empty`, `overloaded`).
  - `js/filters.js` — pure functions for search, client/status/priority/owner/quick-view filtering, attention sorting, grouping, and KPI calculation.
  - `app.js` — state wiring, spotlight card, clickable KPIs, collapsible sections with per-section pagination (15 rows initially for fast 250-job rendering), slide-over detail drawer, theme toggle, and mobile sidebar drawer.
- **Themes & responsiveness:** Warm editorial parchment **light mode** and espresso-charcoal **dark mode** (persisted in `localStorage`, respects system preference, zero flash before first paint). Responsive from laptop down to mobile (`<= 900px` slide-in sidebar, 2×2 KPI grid, stacked cards, no horizontal overflow).
- **Accessibility:** Semantic landmarks, keyboard-focusable rows, `aria-pressed` / `aria-expanded` / `aria-live`, `Escape` key closing for drawers, and `prefers-reduced-motion` support.

---

## 5. Run Locally

No install needed. From this repository folder:

```bash
python -m http.server 8000
# or: npx serve .
```

Then open `http://localhost:8000`. (Opening `index.html` directly via `file://` blocks `fetch()` for local JSON files.)

---

## 6. Deployment (Vercel)

This is a static HTML/CSS/JS site with no build step, so **no `vercel.json` is required**:
- **Framework Preset:** Other
- **Build Command:** *(leave empty)*
- **Output Directory:** `.` (root)

---

## 7. How AI Tools Were Used

I used an AI coding assistant (Antigravity) as a senior frontend mentor and pair programmer throughout this assignment:
- **Inspection & planning:** Audited the original codebase and analyzed all 50 jobs (status, priority, overdue counts) before making edits.
- **Architecture & implementation:** Collaboratively designed and built the modular `data-service.js` / `filters.js` architecture, separated supplementary blocker notes from the original JSON, and implemented the spotlight card, clickable KPIs, grouped collapsible UI, detail drawer, light/dark themes, and mobile responsiveness.
- **Verification:** Ran automated Node.js unit checks on data enrichment, grouping, and filters across all 3 states, plus syntax/DOM verification and live browser testing.
- **My role & review:** Directed the product priorities (preserving original data unchanged, keeping the Vanilla stack, separating derived metadata, structuring clean Git commits), reviewed explanations of every technical decision, and approved each stage before moving forward.
