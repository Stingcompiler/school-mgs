# سبورة المقرن — project rules

A school management platform for Sudanese schools: many schools on one
server, each with its own staff, students, fees, exams, payroll, public
page and parent portal. The interface is Arabic (RTL) and money is in
Sudanese pounds. Live at https://sabouramogran.stingdev.pro.

## Layout

- `backend/` — Django 5.2 LTS + DRF. One app, `school/`, split by area:
  `models.py`, `views.py` (staff dashboard API), `finance_views.py`,
  `exam_views.py`, `payroll.py`, `salary_payments.py` (salaries paid whole or in parts, and arrears), `lesson_counts.py` (a teacher's lessons in a month, from the timetable), `transfers.py` (transfers waiting for confirmation), `bank_match.py` (comparing them with the bank's statement file), `families.py` (one payment for several siblings),
  `cash.py` (counting the cash box), `exam_fees.py` (exam fees collected for the authority and handed on), `portal.py` (parent/student portal),
  `guardians.py` (a student's guardians and phones, and refusing the same student twice), `joining.py` (students who join late and their fees), `section_views.py` (classes inside a grade),
  `attendance.py` (daily registers and calling absent students' families),
  `timetable.py` (weekly timetable, absent teachers and who covers their lessons), `transport.py` (bus routes, riders and the month's charge), `certificates.py` (certificate exam candidates), `school_statistics.py` (the year's figures by grade, gender and age), `letters.py` (transfer certificates and enrolment letters), `verify.py` (the public check of a letter by its code), `family_messages.py`, `announcements.py` (the school's news to families), `changes.py` (the log of who changed fees, discounts and student details), `offline.py` (fees taken without a connection: the list a device keeps), `page_views.py` (public school pages),
  `request_views.py` (trial/quote requests), `subscriptions.py` and
  `operator_auth.py` (the platform operator), `exports.py` (Excel files of the
  lists), `school_setup.py` (the new owner's guide), `student_import.py` (adding students from an Excel file), `tenancy.py`, `permissions.py`.
- `frontend/` — React + Vite + Tailwind 3.
  - `src/site/` public website (a school's own page: one file per layout in
    `site/schoolPage/`, listed in `lib/schoolLayouts.js`), `src/pages/dashboard/` school dashboard,
    `src/portal/` parent portal, `src/components/` shared pieces.
  - `src/areas/` the three separate downloads (website, portal, staff) and their
    routes. The staff area stays one file, so every screen opens offline; a new
    dashboard page's browser title goes in `lib/pageTitles.js`.
  - `src/lib/brand.js` platform name, contact details, `TRIAL_DAYS`.
  - `src/lib/format.js` labels, money/date formatting, input classes.
  - Colours come from CSS variables per colour mode (`tailwind.config.js`,
    `src/index.css`): warm (default), dark, light, glass, or the device's setting.
- `backend/frontend_build/` — the built frontend Django serves. A local
  `vite build` rewrites it; do not commit those changes (deploy builds it).
- `deploy/vps/` — server scripts; `.github/workflows/deploy.yml` tests and
  deploys every push to `main`.

## Commands

```bash
# backend environment (from backend/): Python 3.12 like CI and the server
# (uv finds or downloads 3.12 itself; plain python3.12 is often not on PATH)
uv venv --python 3.12 venv && uv pip install --python venv/bin/python -r requirements.txt -c constraints.txt

# backend tests (from backend/)
DEBUG=true python manage.py test school
DEBUG=true python manage.py makemigrations --check --dry-run

# frontend build check (from frontend/)
npx vite build
```

CI runs the tests on PostgreSQL 16; a migration that only works on
SQLite will fail there.

## Workflow

1. Work on a branch (`fix/…`, `feat/…`, `chore/…`), never on `main`.
2. Before committing, restore the build folder:
   `git checkout -- backend/frontend_build && git clean -fq backend/frontend_build`.
3. Commit messages: a short plain-English title, then what changed for the
   user and why. No marketing words.
4. `git merge --no-ff` into `main` and push. **A push to `main` deploys to
   production**, so tests must pass first. Watch the run with
   `gh run watch <id> --repo Stingcompiler/school-mgs --exit-status`
   and check the live site afterwards.

## Rules that protect schools

- **Tenancy.** Every school-owned model inherits `SchoolOwned`; its
  `SchoolScopedManager` returns only the current school's rows
  (`tenancy.py`). The current school is set by `RolePermission`. **When no
  school is set the manager returns every school's rows**, so a view that
  does not use `RolePermission` (public pages, the portal, operator views)
  must filter by school itself. Add a cross-school test for any new
  endpoint.
- **Stage scoping.** Staff limited to stages see only those stages'
  students and money (`permissions.stage_scope`). New list endpoints must
  respect it.
- **The operator never sees school data.** The platform operator manages
  plans, subscriptions and counts only — no school dashboards, students,
  payments or messages, not even read-only. For the same reason there is
  no Django admin site (the operator is a superuser); do not add it back.
- **Owners are linked to a school only at creation** (the operator picks an
  existing owner, or the owner requests a new school). Managing several
  schools is the Enterprise plan (`includes_multi_school`).
- **Secrets.** Never commit, print or paste secrets (env files, API keys,
  SMTP passwords). Passwords and 2FA are set by their owners, never by an
  assistant. Test data stays local; delete test leads/accounts made on
  production.

## Copy (Arabic UI text)

- No invented figures: no student counts, pass rates or testimonials that
  are not real. Sample screens say «مثال توضيحي بأرقام افتراضية».
- Say what the system does, concretely (receipts, enrolment, results,
  payroll), not slogans ("كل ما تحتاجه", "ثورة في الإدارة").
- Promises must be true in the code: trial length comes from `TRIAL_DAYS`,
  plan features from the plan data, not hard-coded text.
- No emoji in the interface. Use the school's words: طالب، ولي أمر، قيد،
  إيصال، مرحلة، صف.
- Errors tell the user what to do next, in Arabic, without stack traces, and
  show just above the button that was pressed (`ErrorBox`), not at the top of
  a long form.
- A form with much to type keeps it until saved (`useFormDraft` and
  `RestoredNote`), for this tab and account only.
- A failed load shows `components/common/LoadError` with a retry, never an
  empty list or zeros that look like real data.

## Visual style

- Solid colours from the palette; no gradient buttons, gradient text,
  glow blobs or decorative grids.
- One colour setting for the whole platform (website, dashboard, portal):
  warm (default), dark, light, glass, or the device's setting
  (`lib/colorMode.js`). Warm is solid surfaces and thin dashed rules. Blur
  and soft gradient backdrops belong to glass mode only (`index.css`), never
  in components.
- Screens drawn on the website copy the real screens' labels and say
  «مثال توضيحي ببيانات افتراضية».
- No accent stripes: no card or note with a thick coloured edge
  (`border-t-4`, `border-r-4`, a coloured top rule over a rounded card).
  A card is a plain surface with a thin ring — exactly
  `bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm` (portal:
  `bg-white rounded-3xl shadow-sm`); lists read better as headed sections
  with dividers than as cards. Mark the selected row with a background,
  not a side bar. Borders that carry structure (timelines,
  table totals, tabs, printed headers) are fine.
- Shadows: `shadow-sm` for cards, `shadow-md`/`shadow-lg` only for things
  that float (menus, dialogs, the sign-in card). No `shadow-2xl`, no hover
  lift.
- Radius: inputs use `inputClass` / `smallInputClass` from `lib/format.js`;
  `rounded-xl` for buttons, `rounded-2xl` for cards.
  The parent portal uses `rounded-3xl` on purpose (phone-app look).
- Motion is short (0.2–0.35 s, up to 0.9 s for the hero receipt) and calm,
  using the classes in `index.css`: `page-in` for pages, `menu-in`,
  `backdrop-in` + `dialog-in` for menus and dialogs, `Reveal` for homepage
  sections, a view-transition cross-fade for the colour mode. No bouncing,
  no hover lift, no endless loops. Everything stops under
  `prefers-reduced-motion`, and printing shows everything at once.
- Use colour tokens (`text-gray-600`, `bg-primary-600`…) rather than hex, so
  every colour mode works. Body text and placeholders need at least
  `text-gray-600` for contrast; every search field has an `aria-label`.
- White text and coloured text use the 700 shade (`bg-primary-700`,
  `text-primary-700`); 600 is too pale to read (3.3:1).
- Check new pages at 375 px wide: no horizontal scroll.

## Code

- Keep files under ~400 lines. A page with tabs keeps the frame in the page
  file and one file per tab in a folder beside it (see
  `pages/dashboard/settings/`, `pages/dashboard/expenses/`, `portal/`).
- Reuse `lib/format.js`, `lib/brand.js` and shared components before
  writing a new helper. Delete code that is no longer used rather than
  commenting it out.
- Comments explain why, not what. No leftover names from earlier projects.
- Backend: permission checks in `permissions.py`; operations that touch
  several models (payments, receipts, enrolment) go through `services.py`,
  each in one transaction; every bug fix gets a test in `school/tests.py`.
