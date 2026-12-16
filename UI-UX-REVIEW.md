# UI/UX review — سبورة المقرن

Date: 13 Dec 2026 · Code: `main` at `e44a367` · Live: https://sabouramogran.stingdev.pro

## Verdict

The platform's core flows are sound and honest:
- enrolment, then a payment, then a numbered receipt;
- grade entry, then review, then publish;
- payroll with salary advances;
- a parent portal activated by a school code.

The visual style is now calm and consistent with the project rules. Arithmetic is safe: payments are locked, overpayment is refused, and voided receipts are kept with their reason.

The gaps are about **Sudanese conditions**, not the look:
1. **Bad network looks like bad data.** A dropped connection shows "no page", "signed out", "nothing owed" or a security warning instead of "try again".
2. **Arabic spelling and digits are not normalised.** «احمد» does not find «أحمد», and phones typed «٠٩١٢…» do not match.
3. **The counter workflow lacks guards and shortcuts.** Nothing catches a reused Bankak number, there is no family view, the receipt cannot be shared on WhatsApp, and there is no end-of-day cash count.
4. **A few printouts can mislead.** Drafts print like approved sheets, and class rank mixes علمي and أدبي students.

None of this needs a redesign. Most fixes are small and shared, such as one network-error rule, one Arabic normaliser and one money input.

## Method

- **Code review:** four parallel reviews of all ~80 screens: public site, school office, academics and payroll, portal and shell and operator.
- **Verification:** every high finding below was checked against the code (`file:line`).
- **On-screen checks:** done locally at 375 px with seeded data in all school roles. They covered student search, the payment form, the receipt and teacher grade entry.
- **Not checked on screen:** printing on real paper, real phones (keyboards, iOS), the operator screens (they need 2FA), and light/glass modes.

## Top priorities (ranked across the platform)

### 1. Network failures must look like failures (HIGH)
On 2G/3G and during power cuts, these screens say something false:

| Where | What the user sees now | `file:line` |
|---|---|---|
| Public school page | «هذه الصفحة غير متاحة… ربما لم تُنشر بعد» on any error | `site/SchoolPublicPage.jsx:25,32` |
| Parent portal | Signed out on any `me()` failure. Raw "Failed to fetch" on login, messages and fees | `portal/AccessPages.jsx:268-271`, `portal/api.js:37` |
| Staff dashboard | Any `getMe` failure, then the «تنبيه أمني» page with a countdown | `context/AuthContext.jsx:40`, `components/RequireAuth.jsx:17` |
| Finance, receipts tab | «الإيصالات (0) المجموع 0» after a failed load | `pages/dashboard/Finance.jsx:30-41` |
| Finance, arrears tab | «لا توجد مبالغ مستحقة في هذا العام ✓» after a failed load | `Finance.jsx:171` |
| Employees: advances | «لا توجد سلف» when the load failed, read before deducting salaries | `expenses/EmployeesTab.jsx:22,151` |
| Others | Toast only, or empty list: Exams, ReportCard, Payroll/Expenses/Summary/Stages tabs, Messages, EnrollmentModals, ReceiptView, Platform, Schools, Owners, PlatformAnalytics, portal fees/results/messages, Pricing | (see area notes) |

**Fix:** one rule everywhere.
- 404 → "not found".
- 401 → sign in again, worded «انتهت الجلسة».
- Anything else → `LoadError` with retry.
- Never render totals unless the data loaded.
- Portal `request()` catches `fetch` errors and throws an Arabic «لا يوجد اتصال» error, as the staff API client already does.

### 2. Normalise Arabic text and digits (HIGH)
**Seen on screen:** student search for «احمد» → 0 results («أحمد عثمان» exists). «امنة» → 0 («آمنة حسن»). «عبد الله» → 0 («عبدالله»).

**Code involved:**
- Student search: `backend/school/views.py:471` uses plain `icontains`.
- School directory: `site/SchoolsDirectory.jsx:18` uses plain `.includes`.
- Arabic-Indic digits are deleted from the portal code field and the 2FA code by `/\D/g` (`portal/AccessPages.jsx:231`, `LoginPage.jsx`).
- Phones typed with Arabic-Indic digits never match: `backend/school/leads.py:27`, `portal.py:63`.
- Payroll money inputs (`PayrollRun.jsx:203`) silently drop «٥٠٠٠٠».

**Fix:**
- One `normalizeArabic` and `toLatinDigits` in `lib/format.js`, with a twin in Python: أإآ→ا, ة→ه, ى→ي, no tashkeel, ٠-٩/۰-۹→0-9, spaces removed from phones.
- Store a normalised `search_name` and the phone's last 9 digits on Student.
- Use `type="text" inputMode="decimal"` plus the normaliser for every money field (the grade sheet already does this).

### 3. Protect money at the counter (HIGH)
- **Reused Bankak references are accepted:** a Bankak or bank reference already used on another payment is accepted (`services.py:206-228`). Refuse, or warn, on reuse within the school.
- **The amount is a bare number box** (`PaymentModal.jsx:146`). With today's prices, 150000 and 1500000 look alike. Show `formatMoney(amount)` live under the field, and let the button state it: «تسجيل 150,000 ج.س لـ رنا عوض».
- **The payroll payment method is typed into `window.prompt`** (`PayrollRun.jsx:80-85`): any typo records «نقداً» for the whole month's salaries, with no date. Use a small dialog with method, date and net.
- **Voiding a receipt and deleting a charge use browser pop-ups** (`ReceiptView.jsx:20`, `StudentDetail.jsx:92`). Use `ConfirmDialog` with a reason box and the amount and receipt number in the button.

### 4. Class rank is wrong in secondary tracks (HIGH)
`backend/school/exams.py:254-262` ranks everyone in the grade on one percentage, so علمي students are ranked against أدبي students who sat different subjects. `class_size` also counts incomplete rows (`exam_views.py:444`). The printed «الترتيب 3 من 60» will cause disputes with parents.

**Fix:** when `grade_level.has_specialization`, rank within each track and count only ranked rows. Add a test.

### 5. Families, not single students (HIGH value)
**Office:** brothers and sisters are never linked, although the portal already groups them by parent phone. A father with three children means three searches, three payment forms and three arrears rows to phone. Sibling discounts take one dialog per charge (`EnrollmentModals.jsx:268`).
- Add an «الأسرة» panel on the student file: siblings, what each owes, and the total.
- Let the arrears report group by parent phone.
- Allow a percentage discount on all of an enrolment's tuition at once.

**Portal home:** it shows remaining, overdue and paid, but not **the next instalment and its due date**, and no total across children (`portal/FeesPages.jsx:33-43`, `portal.py:218`).
- Add «القسط القادم: 150,000 ج.س قبل 1/1/2027».
- Add «مجموع المتبقي على الأبناء».

### 6. Expired subscription: write buttons still look active (HIGH)
Read-only mode greys out only `data-write` elements (`DashboardLayout.jsx:64-70`, `index.css:173`). These buttons have no `data-write`, so they open a confirm and then fail on the server:
- cancel an expense and turn a category on or off (`expenses/ExpensesTab.jsx:150,187`);
- stop or restart an employee and delete a salary advance (`EmployeesTab.jsx:97,160`);
- everything in `Finance.jsx`, which has no `data-write` at all.

Yet the banner says these actions are disabled.

**Fix:** audit every mutating `onClick`, or give read-only status through context and pass `disabled`.

### 7. Receipts and cash, the Sudanese way (MEDIUM-HIGH)
- **No sharing:** the receipt can only be printed. Add «إرسال عبر واتساب»: share via `navigator.share`, or a `wa.me` link with the portal receipt link to the parent's phone. Many counters have no printer.
- **No amount in words:** add «فقط مئة وخمسون ألف جنيه سوداني لا غير», normal on paper receipts.
- **No school details:** add the school's phone and address, and an optional «نسخة المدرسة» copy.
- **No end-of-day closing:** the receipts tab loads the whole year with no date or method filter (`Finance.jsx:36`, `views.py:666`). Add a date range defaulting to today, totals by cash / بنكك / bank, search by receipt number or reference, and pagination.
- **Arrears list unusable on phones:** it hides the parent's phone on phones (`Finance.jsx:179,192`). Show `tel:` and WhatsApp links on each row, with a prefilled polite reminder, and a print view per class.

### 8. Printouts that can mislead (MEDIUM)
- **Grade sheet:** the table is inside `overflow-x-auto`, so print clips the result columns on A4 portrait (`ExamSheet.jsx:320`, `index.css:133`).
- **Drafts print as final:** the status badge is hidden in print (`ExamSheet.jsx:225`; `PayrollRun.jsx:130`), so a draft prints like an approved sheet. Print «مسودة — غير معتمد».
- **Payroll printout gaps:** no gross column (base + allowances), the advance balance is hidden in print, and there is no per-employee «استلم» when cash is handed out over several days.
- **Grade sheet signatures:** add signature lines for المعلم / الوكيل / المدير.

### 9. Offline grade entry can lose refused marks (MEDIUM-HIGH)
If the server refuses queued marks (for example, the exam was submitted meanwhile), the only copy is the queue item. «تجاهل» deletes it with no confirm (`OfflineBanner.jsx:68`), and «أعد المحاولة» can't succeed.

**Fix:** confirm with a count before discarding, and show the refused marks as a list the teacher can copy or print, or restore them as a draft.

### 10. Public site: help the parent and the owner on a phone (MEDIUM)
- **Header below 1280 px:** the trial button and the sign-in links are hidden behind the menu on phones, tablets and small laptops (`site/SiteLayout.jsx:57,63`). Keep a compact «اطلب تجربة» and a WhatsApp icon always visible.
- **No fees on school pages:** the parent's first question has no section to answer it. Add an optional per-stage fees block (annual amount, instalments, uniform/books/transport, Bankak or cash), entered in the page editor.
- **Heavy cover photos:** covers are served at up to 3 MB, unresized (`page_views.py:260`). Resize to about 1600 px WebP on upload, and set `loading="lazy"` below the fold.
- **Unused fonts:** three font families load, and only Cairo is used (`index.html:30`). Load one family with three or four weights, ideally self-hosted.
- **WhatsApp for schools abroad:** links prepend «249» to Egyptian or Saudi numbers (`lib/schoolThemes.js:29`). This matters for displaced schools.
- **Parents on the staff sign-in page:** it has no route to the parent portal (`LoginPage.jsx`). Add «ولي أمر؟ ادخل من بوابة أولياء الأمور».
- **Trial length:** it is hard-coded in `brand.js` while the backend has its own setting (`subscriptions.py:24`). Serve it from the plans API.

### 11. Accessibility and touch (MEDIUM)
- **Unlinked labels:** in StudentForm, PaymentModal and EnrollmentModals, form labels aren't linked to their fields. Seen on screen: the payment form's 5 fields have no label.
- **Dialogs:** they lack `role="dialog"`, Escape to close and focus handling.
- **Mobile menu:** it doesn't trap focus or lock the page behind it (`DashboardLayout.jsx:115-128`).
- **Faint hints:** helper text at `text-gray-400`/`500` in the portal and the office. These are exactly the hints low-literacy parents need, such as «6 أرقام، صالح 7 أيام». Raise them to `text-gray-600`.
- **Absent mark on phones:** typing «غ» means switching keyboards on every cell. Add a key on the number pad for absent, plus `enterKeyHint="next"`.

### 12. Consistency (LOW)
- **Cards:** card styles are still mixed: `rounded-xl border` in ~45 places versus the rule's `rounded-2xl ring-1 shadow-sm`. Portal sections also mix styles. Define one `cardClass` and migrate.
- **Copy:** fix «بعد 1 يوم» and «بعد 2 يوم» (`DashboardLayout.jsx:298`). Replace the ✓ glyph for "paid" with the word «مسدد». The «←» back arrows point the wrong way in RTL.
- **Hard-coded promise:** «صالح 7 أيام» should come from `CODE_LIFETIME`.

## Area notes (medium and low items not listed above)

- **Office:** debounce student search (one request per keystroke on slow data). Suggest the next student code. Warn about a likely duplicate (same name and parent phone; matters with returning displaced pupils). Open the new student's page after saving. Show «متأخر» as a word on phones (the due-date column is hidden).
- **Academics:**
  - Tell the teacher the state and who acts next («رصدت كل درجات مادتك — بانتظار إرسال الوكيل»). Today it only says «تم».
  - Show the names of students missing marks.
  - Ask for confirmation before removing a subject or a teacher assignment.
  - Mark settings use two chained prompts and turn «٤٠» into NaN.
  - The sticky name column is too wide at 320–375 px, and it needs `z-10`.
  - `Exams.jsx` is 453 lines; split the curriculum part out.
- **Portal:**
  - The per-IP sign-in limits (15 and 30 per hour) will block parents sharing a school's Wi-Fi on code day. Limit per school and phone instead, and say plainly when an account is locked.
  - The unread badge never refreshes. The receipt «رجوع» uses `history.back()`.
- **Operator:** no exposure of school data was found. Failed loads look like "no schools" (`Schools.jsx:24`).
- **A decision of yours:** showing the plan («الباقة») to visitors was your request. The public-site review suggests parents don't need it. Keep it or drop it; it is not a defect.

## What already works well
- **Honest copy:** sample screens are labelled, prices and features come from plan data, and Bankak and cash are named.
- **Payments:** allocation to the oldest charge happens inside one locked transaction. Receipts are numbered per school, and voided receipts are kept with a reason. A non-cash payment requires a transaction number (checked on screen).
- **Teacher grade entry on a phone (checked on screen):** a number keypad, each cell labelled with student and subject, a sticky name column, Arabic-Indic digits accepted, drafts kept on the device, and offline queueing.
- **Role homes:** each role's home now leads with its real task. Stage scoping holds on screen.
- **Portal:** activation by a school code (no SMS cost), push notifications, and receipts that print correctly in any colour mode.

## Suggested order of work
1. **Network-error rule plus LoadError everywhere** (item 1), and the read-only audit (item 6). These are small, cross-cutting changes that remove the most misleading moments.
2. **Arabic and digit normalisation** (item 2), with a backend migration for `search_name` and the phone's last 9 digits, and tests.
3. **Counter safety:** reused reference, live amount, payroll pay dialog, void dialog (item 3), plus the rank fix and its test (item 4).
4. **Receipts the Sudanese way and daily cash close** (item 7), and the printing fixes (item 8).
5. **Family view and the portal's next due and family total** (item 5). This is the largest; it needs a short design pass first.
6. **Public-site items** (item 10), fonts and cards (item 12), and accessibility (item 11).
