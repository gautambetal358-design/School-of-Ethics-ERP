# School of Ethics Website

## Original problem statement
Build a complete modern School of Ethics website with a responsive homepage, About/principal story, academics, campus, pre-primary playground, digital classrooms, Admissions 2026–27, gallery, contact section, enquiry form, mobile navigation, animations, and modern styling.

## Architecture decisions
- React single-page marketing experience with Framer Motion section reveals and Lenis smooth scrolling.
- FastAPI endpoint `/api/enquiries` stores enquiry submissions in the existing MongoDB connection.
- Interim campus imagery uses the approved image references until school-owned photos are supplied.
- Premium editorial art direction uses Playfair Display, DM Sans, navy/cream/gold/coral/sage palette, bento learning layout, marquee, custom mark, and parallax hero image.

## Implemented
- Responsive School of Ethics homepage with kinetic masked-line hero, original circular “e” mark, navigation, mobile menu, and smooth anchor navigation.
- Story, values, learning bento, campus, playground, admissions, contact, footer, and enquiry sections with responsive styling and motion.
- Enquiry form validates required fields, posts to FastAPI, persists in MongoDB, and confirms success with toast and inline state.
- Fixed section anchor forwarding so all desktop/mobile/CTA navigation targets work.

## Prioritized backlog
- P0: Connect enquiry submissions to the owner’s provided email address once recipient and email delivery preference are supplied.
- P1: Replace interim image references with the school’s own campus and student photography.
- P2: Add a real school film/video and richer gallery lightbox interactions.
## Update — Dec 11, 2026: real logo and school photos
- Header/footer now use the school's uploaded logo (public asset URL) instead of the interim "e" mark; page title set to "School of Ethics".
- Real photos in place: hero (main building at dusk), learning bento large card (Primary School block), campus section (palm avenue).
- Mobile hero restacked so the photo sits below the copy instead of overlapping it.
- STILL INTERIM STOCK: "Many voices" students card and pre-primary playground image (no real photos supplied yet).
- Backlog: P1 real student/classroom/playground photos; P1 enquiry email delivery (recipient address not yet provided); P2 favicon from logo, real address/phone.

## Update — Dec 11, 2026 (later): site replaced with user's supplied redesign
- User uploaded `school_of_ethics_redesigned_with_new_photos.zip` (static HTML/CSS/JS) and asked to use it. `App.js` / `App.css` now reproduce that design (green / ivory / gold, DM Sans + Playfair Display) as a React page; the earlier navy/gold kinetic design is gone (framer-motion/lenis no longer used).
- Images: logo + 3 campus photos via public asset URLs; `campus.webp` and `classroom.webp` (from the zip, converted from PNG) live in `frontend/public`.
- Real details from the zip: address S.R.105/2, Kapasi Road, Kangaon, Th. Hinganghat, Dist. Wardha - 442304; info@schoolofethics.in; www.schoolofethics.in.
- Enquiry form (name, phone, class, message) posts to `POST /api/enquiries` and is saved in MongoDB; `email` and `message` are now optional in the API. The zip's own form only showed a message; the zip's mobile menu script targeted a wrong class and is fixed here.
- Verified by curl, pytest (2 passed) and desktop/mobile screenshots; testing agent not run.
- Backlog: P1 email enquiries to info@schoolofethics.in (not confirmed by user, needs email integration playbook); P2 favicon from logo, phone number in contact section, real student/playground photos.

## Update — Dec 11, 2026: English / मराठी switch
- All page text lives in `frontend/src/content.js` (`en` and `mr`). A button in the header (`language-toggle-button`) switches the whole site; choice is remembered in localStorage. Marathi uses Noto Sans/Serif Devanagari.
- Marathi copy was written by the agent (not reviewed by a native speaker / the school). Logo image and email stay in English.
- Verified with screenshots (desktop + mobile) and a Marathi enquiry submission; testing agent not run.

## Update — Dec 11, 2026: two more campus images
- Campus section now has a second row (`campus-feature-photos`): "Playground & Garden" and "Sports Campus Plan" (public asset URLs, captions in English and Marathi).
- Deployment: first deploy awaiting user's "confirm deploy" (50 ECUs); domain schoolofethics.in (GoDaddy) to be linked by the user after publish.

## Update — Dec 11, 2026: four themes + fresh layout
- User chose all four themes and a fresh layout. `App.css` rewritten around CSS variables with `data-theme` on `.site`: navy (default), maroon, bright, dark. Floating picker bottom-left (`theme-picker`, `theme-<id>-button`), choice saved in localStorage.
- New layout: split hero with angled photo + accent strip, centred intro, sticky learning heading with staggered cards, classroom image with offset frame, wide campus banner with overlapping note cards, 5-photo campus mosaic (`campus-mosaic`), admissions timeline, 3-tile gallery, contact info cards.
- Note: do not use the class name `dark` on elements (shadcn's `.dark` in index.css overrides `--primary`); the campus note uses `deep`.
- Open question for user: keep the picker for visitors, or lock one theme and remove it.

## Update — Dec 11, 2026: Google Map
- Contact section has an embedded Google Map (`school-map`, keyless iframe searching the school's address; Google resolves it to the "School of Ethics" listing at Kangaon) plus an "Open in Google Maps" button. Marathi village spelling changed to "कंगाव" to match Google's label.

## Update — Dec 11, 2026: Admissions 2027–28
- Admissions year changed from 2026–27 to 2027–28 (top bar, admissions section heading label, EN + MR) and a pulsing "Admissions Open for Academic Year 2027–28" badge added at the top of the hero (`hero-admissions-badge`, links to #admissions).

## Update — Dec 11, 2026: admission details + phone/WhatsApp
- Admissions section: 4 detail cards (`admission-details`): classes offered (Pre-Primary to Class 12 — user ticked all four options, widest used), age criteria and documents (usual Maharashtra norms, NOT confirmed by school), last date ("Contact the school office" — user skipped).
- Phone +91 94047 05804 (also assumed to be the WhatsApp number): top bar, contact card, footer, Call + WhatsApp buttons in Admissions, floating WhatsApp button bottom-right (wa.me link with prefilled message).
- Visual edits (Dec 11): hero admissions badge enlarged; first admissions step number shows "358" instead of "01" at the user's explicit request (both languages).
- Visual edit (Dec 11): second admissions step number ("Campus visit") shows "321" at the user's request; numbers live in `STEP_NUMBERS` in App.js.
- Visual edit (Dec 11): third admissions step number ("Interaction") shows "321" at the user's request (same as "Campus visit").
- Visual edit (Dec 11): fourth admissions step number ("Enrollment") shows "298" at the user's request. Timeline now 358 / 321 / 321 / 298.
- Visual edit (Dec 11): admission detail list items (all four cards) made bold and brighter.
- Visual edit (Dec 11): header menu links switched to the serif heading font (Playfair Display / Noto Serif Devanagari), slightly larger. Font was the agent's pick; user did not name one.
- Visual edit (Dec 11): header menu font reverted to the original DM Sans at the user's request (serif menu rule removed).

## Bug fix — Dec 11, 2026: header menu not visible
- Cause: at widths <=950px the menu links were hidden behind a hamburger. Fix: hamburger removed; links always show as a sticky, horizontally scrollable row under the logo bar on small screens. Testing agent (iteration_2.json): frontend 100% pass across 6 widths, 4 themes, EN/MR.
- Open cosmetic notes from test: dark-theme menu link contrast borderline; no visual hint that the phone menu row scrolls sideways (School Life / Enquire need a swipe at 390px).

## Update — Dec 11, 2026: enquiry email alerts (Emergent managed Resend)
- User reported no email after enquiry (was never implemented). Now `POST /api/enquiries` saves first, then a background task emails ADMISSIONS_EMAIL (info@schoolofethics.in) via `backend/email_service.py` (fixed template, escaped fields, guardrail gate). Result stored on the enquiry: `email_status` sent/failed, `email_id`/`email_error`.
- Env added: EMERGENT_EMAIL_KEY, EMAIL_FROM_NAME, ADMISSIONS_EMAIL. Sender address is the platform's; display name "School of Ethics".
- Preview test: proxy returned 202, enquiry marked sent (test enquiry "Website Test" sent to the real inbox). Inbox arrival not confirmed by user yet. Production (schoolofethics.in) needs a redeploy to get this.
- Deployed: production at https://schoolofethics.in.

## Update — Dec 11, 2026: enquiries to Google Sheet
- Google Sheets connector (connection b11bc716-102a-445f-bc1d-c4337a0bbf35). Sheet "School of Ethics - Admission Enquiries", tab "Enquiries", id 1V6I8CzJbdJRytztmeWiyFcHhAfK4fwX_7W-ArqKKoaA. Columns: Date & Time (IST) | Parent / Guardian | Phone | Class | Message.
- `backend/sheets_service.py` appends one RAW row per enquiry inside `notify_admissions` (after email); result stored as `sheet_status` added/failed. Env: GOOGLESHEETS_CONNECTION_ID, ENQUIRIES_SHEET_ID; EMERGENT_LLM_KEY is platform-injected.
- Verified token + read of the sheet from the backend (200). Append not exercised by the agent (no test writes to the user's sheet); user to submit one enquiry. Production needs redeploy.
- Connector tool `append-values-to-spreadsheet` failed with "Requested entity was not found" for the header write; instead the backend writes the heading row itself together with the first enquiry when the sheet is empty.

## Update — Dec 11, 2026: primary school photo + theme picker removed
- Primary School photo removed from the campus mosaic (now 4 tiles: playground, sports plan, building, entrance).
- Theme picker removed; site locked to the navy & gold theme (user did not name a theme; other theme CSS variables remain in App.css under `data-theme` but are unused).

## Update — Dec 17, 2026: School ERP (behind "ERP Login")
- Public site moved to `frontend/src/pages/Site.js`; `App.js` is now the router: `/` site, `/sign-in`, `/sign-up`, `/erp/*`. Clerk loads only on auth/ERP routes.
- Sign-in: Emergent-managed Clerk (email + password, Google). `backend/clerk_auth.py` (verbatim recipe). Roles in `backend/erp.py`: admin, staff, pending (default; no access). ADMIN_EMAIL=info@schoolofethics.in. One `require(action)` check, PERMS matrix; staff cannot delete, edit fee structure, manage users, remove sample data.
- ERP (`/api/erp/*`, `frontend/src/erp/`): Dashboard (8 KPIs, enrollment/attendance/fee charts, activities, website enquiries), Students (search, filters, CSV export, view/edit/delete), Add/Edit Student (photo + documents via Emergent object storage, `backend/storage.py`), Student Profile (print), Student Fee Details + Collect Fee (records Cash/UPI/Card/Bank Transfer only, no online payment) + printable Receipt, Fees & Finance (defaulters report, WhatsApp notice link, recent payments, class-wise fee structure), Attendance marking, Exam marks entry, Users (admin).
- Sample data: 36 students `SAMPLE/001..036` + fee structures for all classes (made-up amounts, academic year 2026-27), payments, attendance, marks; seeded once per database (`meta.erp_sample_seeded`); admin can remove from the dashboard banner.
- Not built from the mockups (no dead links shown): Admissions, Teachers & Staff, Academics, Timetable, Library, Transport, Hostel, LMS, Communication, Inventory, Reports, Settings, events, approvals, import/bulk update/ID cards, online UPI QR payment.
- Tested: testing agent iteration_3 — backend 36/36 (`backend/tests/test_erp_backend.py`), frontend critical flows pass. Real Clerk form sign-up not automatable (bot protection); user must verify by signing up.
- Preview leftovers: 2 `TEST_Alpha Updated` students with payments (set Inactive). Live needs redeploy; Live users/roles are separate from preview.

## Update — Dec 17, 2026 (later): ERP expanded to all 18 module areas
- `backend/erp_more.py`: Teachers & Staff (`staff_members`, admin write), Admissions pipeline on `enquiries` (stage/note/student_id; "Admit as Student" -> `/erp/students/new?enquiry=<id>`), fee reminder emails (3 days before due, one per student+head+due date in `fee_reminders`), cron `POST /api/cron/fee-reminders` (`.emergent/crons.yml`, 9:00 IST daily, WEBHOOK_CRON_SECRET).
- Student form/profile: Aadhaar, APAAR/ABC ID, PEN, religion, caste, category, previous class, LC no., last exam passed, parents' occupation/income/mobile, bank account details.
- `backend/erp_registers.py`: generic registers (`registers` collection, SPEC dict; soft delete; admin-only: institution, academic_years) for applications, transfers, departments, subjects, courses, class_sections, curriculum, leave_requests, staff_attendance, exams, expenses, payroll (net pay computed), recruitment, timetable (clash check 409), books, book_issues, vehicles, routes, hostel_*, mess_menu, lessons, assignments, notices, assets, suppliers, purchases, purchase_orders. Also `/notifications`, `/reports`, `/attendance/report`.
- Frontend: `erp/Admissions.jsx`, `Staff.jsx`, `Register.jsx` (+Modules), `Extras.jsx` (ID card, report card, monthly attendance report), `More.jsx` (certificates: Leaving, Bonafide, Character, DOB, NOC, Migration; weekly timetable grid; Reports).
- Roles now: admin, staff, teacher (attendance + marks only, NOT limited to own classes), pending.
- Tested: iteration_4 — backend 86 passed / 1 skipped, frontend listed flows pass.
- NOT built: student and parent logins, teacher restricted to own classes, online tests, SMS, on-demand email to parents (not allowed on shared sender: reminders/alerts only), biometric, live vehicle tracking, salary slips, integrations/security settings, audit log screen. Registers are simple lists, not linked workflows (e.g. library issue does not reduce book copies).
- Preview leftovers: TEST_ students with payments (set Inactive), 6 test rows in reminder log.

## Update — Dec 17, 2026 (night): portal, teacher scope, finance tabs, receipts
- `backend/erp_extra.py`: settings (`meta.erp_settings`: academic_year, upi_id, upi_name, letterhead_file_id) + letterhead upload; `/portal` (pending users see students whose record `email` = their verified email); `/students/import` (CSV rows), `/students/bulk-update`, `/activities`; `/students/{id}/certificates` (issued log, CERT-NNNN); `/payments` list, `/fees/paid-students`, `/concessions` (admin write, soft delete).
- `erp.py`: `fee_summary(heads, paid, concession)`, `fee_context()` returns 3; `class_scope/check_scope` (teacher matched to `staff_members` by verified email; assignments + class_teacher_of) enforced on attendance, marks, monthly report; `meta.my_classes`; new student fields birth_place, mother_tongue, admission_quota; payment mode "Net Banking".
- Frontend: `erp/Admin.jsx` (QuickActions, ActivitiesCard, Administration, GeneralRegister, IdCards, AdmissionReceipt office+student copy, PrintDoc salary slip/cash voucher, Settings, Portal), `erp/FeeTabs.jsx` (All Payments, Paid Students, Expenses & Salary links, Concessions); Collect Fee dialog with mode tabs + UPI QR (`qrcode.react`); certificate "Record as Issued & Print" + letterhead; profile header redesign.
- Admission receipt letterhead text (Marathi society name, registration no. २७०८०४०४६००१, address, school.ethics358@gmail.com) transcribed from the user's image — user to verify.
- Tested: iteration_5 — backend 128 passed / 1 skipped; frontend smoke of key screens. Print layouts and import/bulk/QR dialogs not visually checked by the agent.
- NOT built: UPI payment auto-verification (staff record manually), card/net-banking gateway, online tests, SMS, biometric, tracking, parent self-linking (office must put parent email on the student record).

## Update — Dec 17, 2026 (late): login page, enquiry popup, light-blue ERP
- `/sign-in`, `/sign-up`: split login card (`AuthPage` in App.js, `.erp-login-*` in erp.css) with the user's wide School of Ethics logo, campus avenue photo and "Welcome." panel; Clerk form rendered flat via `flatForm` appearance.
- Public site: top bar message and hero "Admissions Open 2027–28" badge open an enquiry popup (`EnquiryForm tid="modal-enquiry"`, same `POST /api/enquiries`) with an ERP Login link; ERP Login link added to top bar. Enquiries appear in ERP > Admissions (verified).
- ERP palette changed from navy/indigo to light blue (sidebar #e2f1ff→#cfe7fb, primary #1583d8).
- Self-tested by screenshot only (no testing agent run). One TEST_ Modal Parent enquiry was created during the check and its notification email went to the school inbox.

## Update — Dec 18, 2026: logo everywhere, reports export, certificates, sign-in
- Sign-in: Google removed (`clerk_init sign_in=["email"]`); `/set-password` (`erp/SetPassword.jsx`) = first-time / forgot password by email OTP (Clerk `reset_password_email_code`), linked from the login card. info@schoolofethics.in exists in Clerk without a password (was a Google account) → owner must use Set Password once. Mobile-number login is NOT available on web. No password was seeded by the agent.
- Login page background: campus avenue photo with a light tint.
- Logo (`LOGO`, `SchoolHead`, `ReceiptHead` in `erp/ui.jsx`) on sidebar, fee receipt, admission receipt, ID cards, report card, salary slip/voucher, certificates.
- Fee receipt (`Receipt.jsx`): Office Copy + Student Copy in the admission-receipt format, amount in words.
- Certificates (`More.jsx`): Leaving = grid form per user's sample (SARAL/PEN, UID, name split, DOB in words…); Bonafide = framed letter per user's sample; NOC/Character/DOB/Migration = Sr. No./Particulars/Details table.
- Letterheads per type: settings.letterheads {leaving, bonafide, noc, other}; `POST|DELETE /api/erp/settings/letterhead?kind=`; "other" is the fallback.
- Reports: `backend/erp_reports.py` — `GET /api/erp/reports/catalog`, `GET /api/erp/reports/export?key=&fmt=xlsx|pdf&class_name=&section=&date_from=&date_to=` (11 built-in reports + every register module; fpdf2 + Noto fonts in backend/fonts for Marathi; openpyxl). UI card on Reports page.
- Tested: iteration_6 (177 backend passed, 1 skipped; frontend flows passed). After that run, added and self-checked by screenshot only: /set-password OTP flow, lighter login background, new Leaving and Bonafide layouts.
- Open: Marathi popup wording (waiting for user's text); popup labels don't switch language while open (reopen fixes); TEST_ enquiries left in Admissions.

## Update — Dec 18, 2026 (later): installable mobile app (PWA)
- User chose "Installable app from your website" for everyone (admin, staff, teachers, parents, students).
- `public/manifest.json` (start_url /erp, standalone, theme #1583d8), icons (icon-192/512, maskable, apple-touch-icon cropped from the logo), `public/sw.js` (no caching; offline message only), registration + beforeinstallprompt capture in `src/index.js`.
- `erp/Install.jsx` InstallButton (Android/Chrome prompt; iPhone shows Add to Home Screen steps) on login card, ERP top bar, parent portal and mobile menu.
- Mobile bottom nav: first 4 links + "Menu" sheet listing every page the role may open (previously Users, Staff, Reports, Admissions, Settings, Administration were unreachable on phones).
- Self-tested at 390px (service worker registered, manifest served, menu navigation). Real install on a phone not tested by agent. Production was deployed around the same time; a redeploy is needed for the PWA files if they were not included.

## Update — Dec 18, 2026 (night): parent home + quick attendance
- `/api/erp/portal` children now include `today` {date,status} and `latest_result` {exam,got,max,subjects,percent}; portal shows three home cards (Fees Due, Today's Attendance, Latest Result) above the details.
- Attendance: "Mark all present" is the main button; tapping a student's name toggles present/absent; sticky summary bar ("N present · M absent") with Save, sits above the phone bottom nav.
- Self-tested by API + 390px screenshots only (no testing agent). Marathi popup wording still waiting for the user's text.

## Update — Dec 20, 2026: staff face attendance, year-wise enrolment, admissions tabs, attendance dashboard
- Staff self-attendance (`backend/erp_staffatt.py`, `face.py`, models in backend/models, `erp/StaffAttendance.jsx`): staff+teacher (perm selfattendance:mark) register face once, check-in/out with live selfie matched by OpenCV SFace + GPS; admin (staffattendance:read) sees selfie, IST time, coordinates, distance; campus {lat,lng,radius_m,restrict,late_after} in meta.erp_settings.campus; admin resets faces.
- Dialog fix: `.erp-content` animation fill `backwards` (a filled transform trapped fixed dialogs under the top bar).
- Public site top bar removed (user visual edit). Public enquiry form: + student_name, source Website/App (installed app), enquiry_no ENQ-NNNN.
- Year-wise model (`erp.py`): request-scoped academic year (`?year=`, default Settings year; `use_year` router dependency, `active_year()`); student doc = latest enrolment (`academic_year`), earlier years in `enrollments`; `roster()`, `student_in_year()`, `structures_for(year)` (fee structure per class+year, new year copied from previous with dates +1y); payments, concessions, attendance, marks carry `academic_year`; `migrate_years()` at startup back-fills and swaps indexes. `/meta` returns academic_year, current_year, years. Frontend: Academic Year select in ERP top bar (sessionStorage `erp_year`, appended to every API call).
- `backend/erp_years.py`: `/students-history?q=` (all-years search), `/promotion` GET/POST, `/results` PUT (perm promotion:manage = admin). Admin decides Pass/Fail, publishes, then promotes (Pass → next class, Fail → repeats, Class 12 Pass → passed out/Inactive). UI `erp/Promotion.jsx` at /erp/promotion.
- Admissions page tabs (`erp/Admissions.jsx`): Online Admission Enquiries (ID, reference, source, student, parent, class, phone, email, date, status New/Contacted/Converted/Rejected; view / convert / delete(soft); manual Add Enquiry), Add New Student (current year only), New Admissions (+ Add Previous Year Student, Bulk Import Previous Year CSV with academic_year column). Conversion blocks duplicates (same student name + phone).
- Attendance dashboard (`backend/erp_attdash.py`, `erp/AttendanceHub.jsx` at /erp/attendance and /erp/staff-attendance): tabs Students Attendance (class-wise day table, donut, activity), Mark Attendance, Staff Attendance (KPIs Present/Absent/Late/On Leave, daily list, month calendar, donut, trend, recent), Records & Settings. Late = check-in after campus.late_after (default 09:30); On Leave = approved Staff leave request with the same name.
- Students have only Present/Absent (no Late/Leave) — shown as Present/Absent/Not marked.

## Update — Dec 20, 2026 (later): General Register redesign
- `erp/GeneralRegister.jsx` (route /erp/general-register; old one removed from Admin.jsx): tabs General Register Entry (student form), Search (register in the paper layout from the user's image: Sr/GR No, name block with PEN + UID boxes, nationality/mother tongue, religion/caste/sub-caste, birth place, DOB in words, previous school, admission date, class…; pages of 200; FirstName-MiddleName-LastName checkbox; landscape print), Scan Copy menu (Upload / Change), Upload General Register Excel.
- Backend (`erp_extra.py`): `POST /api/erp/general-register/excel` (.xlsx → students via import), `GET|POST /api/erp/general-register/scans` (files kind gr_scan; `replace_id` retires the old scan).
- Progress, Conduct, Reason for leaving, Class left, Leaving date are not stored on students yet → print as "-".
- Tested: iteration_7.json (243 backend passed; UI smoke of admissions tabs, attendance dashboard, promotion page, dialogs, public site). NOT covered by testing agent: full promotion run in UI, per-screen year isolation, staff selfie UI at phone size, General Register (self-checked by API + one screenshot).

## Update — Dec 20, 2026 (evening): User Control, Exam & Result Management, GR entry
- User Control (`backend/erp_users.py`, `erp/Users.jsx`; routes /erp/users, /erp/users/new): admin creates a login (Clerk Backend API, email + password typed by admin; password never stored/emailed), sets role, department, designation, employee ID, module switches, access level (full / view only), valid until, active. `GET|POST /api/erp/user-control`, `PUT /api/erp/user-control/{user_id}` (optional new password). Enforcement in `erp.py`: `MODULES`, `perms_of(member)` used by `require()` and `/me`; inactive/expired users are treated as role pending. One full-access admin must always remain; no self-reduction. No username login, no user photo, no welcome email, no activity-log tab (not built).
- Exams (`backend/erp_exams.py`, `erp/ExamHub.jsx`; routes /erp/exams, /erp/exams/new, /erp/exams/:id/edit): collection `exam_plans` (year-scoped; subjects with max marks, dates, times, total/pass marks, status Draft/Scheduled/Ongoing/Completed); `/api/erp/exams` CRUD (perm exam:manage = admin+staff), `/exams/{id}/results` (per-student subject marks, grade, Pass/Fail/Incomplete, subject averages, top 3). Marks Entry tab = old Exams page; exam names/subjects feed `/marks/options`. Old More Modules > Exam Setup rows are copied once at startup.
- General Register Entry tab: year-wise register list → Choose → entry form (`PUT /api/erp/general-register/{student_id}`: nationality … leaving_date, gr_progress, gr_conduct, leaving_reason, left_class); the printed register shows these.
- Admissions third tab renamed "Old Student".

## Update — Dec 20, 2026 (night): user photos, publish exam results
- User photos: `POST|GET /api/erp/user-control/{user_id}/photo` (upload admin only; view admin or the user; JPG/PNG/WEBP ≤ 2 MB; object storage, `photo_path` never returned). Avatar in users list/details, Change Photo in details, Upload Photo on Add New User (uploaded right after creation).
- Publish results: `exam_plans.published`; `POST /api/erp/exams/{id}/publish {publish}` (exam:manage; needs marks, not Draft). `/portal` now returns only marks of exams that are published for the child's class and year — marks typed under an exam name with no exam in the Exams List are hidden from parents. Publish / "Published · Hide" button in the exams table.
- Fixed: exam rename guard and publish check looked for a class on marks (marks have none) — now uses the class roster.
- Self-tested by API + screenshot (no testing agent run for this batch).

## Update — Dec 20, 2026 (later): enquiry details page, teacher staff management
- `/erp/admissions/:id` (`erp/EnquiryDetails.jsx`): step tracker, ID/date/status/priority cards, student + parent info, timeline (`history`), actions (call, email, WhatsApp, convert, reject). Stages now New, Contacted, Under Review, Converted, Rejected; `priority` High/Normal/Low.
- `/erp/staff` rebuilt (`erp/Staff.jsx`): KPI cards, list + details panel with tabs; `/erp/staff/new`, `/erp/staff/:id/edit` full-page form with photo (`POST|GET /api/erp/staff/{id}/photo`), new fields department, gender, dob, blood_group, marital_status, experience_years, specialization, salary (admin only), joining_type, notes, status Draft.
- Tested: iteration_9 (no defects).

## Update — Dec 20, 2026 (night): Teacher App, Parent App, Principal / Admin panel
- User choices: keep light blue; class WhatsApp group links + one-tap chats AND official WhatsApp messages; Pay Now = dues + UPI QR + pay at school (NO online gateway; Stripe not available for India, user declined Razorpay for now); separate Principal login.
- New role `principal` (reads ERP, `request:decide`, `notice:school`, `field:report`; no admission:read, no writes). New perms: `request:create`, `notice:send`, `message:send`, `field:work` (teacher, staff).
- `backend/erp_app.py` (`/api/erp/app/*`): staff requests (leave + other, attachment, balance from `erp_settings.leave_allowance`, decision once, comments, history, cancel), notifications (per user, read/unread), notices (school / staff / class, read_by, delivery), teacher–parent threads with read receipts, class WhatsApp group links (`class_groups`), student face attendance (matches scan to student photo; embeddings cached in `student_faces`), `/home`, `/parent`, `/my-photo`, `/student-photo/{id}`. Approved leave → "On Leave" in staff attendance overview. Parents are notified on attendance marked today and on exam result publish.
- `backend/whatsapp.py`: Meta Cloud API v27.0 template sender (template + language in `erp_settings.whatsapp`, default `school_update` / `en`, body {{1}} heading {{2}} text), log in `whatsapp_log`, webhook `GET|POST /api/whatsapp/webhook`. Needs META_ACCESS_TOKEN, META_PHONE_NUMBER_ID, META_WEBHOOK_VERIFY_TOKEN, META_APP_SECRET — NOT supplied yet, so sends are stored as `not_connected` (shown as such in the UI).
- `backend/erp_field.py`: teacher-collected admission enquiries (source "Teacher App", appear in Admissions with village, previous school, follow-up date, collected-by), mobilization visit reports (`field_visits`), four surveys with 5 rating questions (`survey_responses`), teacher-wise mobilization report, `/profile`.
- Frontend: `erp/TeacherApp.jsx` (/erp/home, /erp/face-attendance, /erp/notifications), `Requests.jsx` (/erp/requests: teacher view or Principal / Admin Panel), `Communication.jsx` (/erp/communication), `FieldWork.jsx` (/erp/field, /erp/enquiry, /erp/profile), `ParentApp.jsx` (replaces the old Portal; tabs via `?tab=`), `AppCommon.jsx` (Bell, NotificationCentre, Conversation), `FeePay.jsx`. Phone top bar overflow at 390px fixed.
- Tested: iteration_10 — 46 new backend tests pass, frontend teacher / parent / admin / principal flows pass. Not verified by a real camera: a positive face match for student attendance.
- Preview test data left: teacher test user linked to staff record TEST Anjali Deshmukh (Class 5-A); sample student Kabir Bhoyar linked to pending+clerk_test; TEST_ requests, notices, enquiry, visit, survey response, a fake Class 5-A group link.

## Backlog (Dec 20, 2026)
- P0: connect the school's WhatsApp Business keys and approved template; then verify real delivery and status webhook.
- P1: online fee payment (Razorpay) if the school wants it; parents answering surveys in their own app; file attachments in teacher–parent messages; Google Sheets enquiry sync check; fee-reminder cron check.
- P2: stale/order-dependent tests (iter5 TeacherScope, iter7 flow, iter9 staff photo/salary); payroll, timetable clashes, LMS tests, transport tracking.

## Update — Dec 20, 2026 (12-point change list + new login / phone look)
- Login: own form `erp/Login.jsx` -> `POST /api/erp/login {mobile, password}` (erp_users.py) checks the password with Clerk, returns a 60s sign-in ticket; 5 wrong tries / 15 min -> 429 (`login_attempts`). Mobile = `users.phone` (last 10 digits); parents: mobile on the child's record -> account with that record's email. Email works only for accounts with no mobile saved (prevents lock-out of the first admin). Role tabs on the form only change the hint. EN/मराठी switch, Remember Me (stores number only).
- User Control: mobile required + unique, email optional (placeholder `m<mobile>@login.schoolofethics.in`). Staff without login listed as "No login yet"; admin sets a password (`POST /user-control/staff/{id}/login`, user gets `staff_id`). Deleting a staff record deletes its login (never an admin, never when another staff record shares the email). Teacher classes also resolve via `staff_id`.
- `backend/erp_office.py`: certificate applications (`cert_applications`: apply with uploaded application -> principal/admin decision -> issue; leaving certificate 2nd copy needs FIR; issued LC adds a Transfers row), ID card issue record (`id_card_issues`, SID-/TID- numbers), `GET /fees/receivable`, `GET|POST /cleanup` (admin; enquiries soft-deleted, orphan payments moved to `deleted_payments`).
- Perms: `certificate:apply` (admin, staff), `certificate:decide` (admin, principal); module "Certificates".
- Frontend: `Certificates.jsx` (/erp/certificates, /erp/staff-certificates/:id), `IdCards.jsx` (/erp/id-cards tabs), student certificate page needs `?app=`; Fees tabs: + All Receivable Fees, − Reminder Emails, − Expenses & Salary; Administration − Applications; More Modules shows only Student, Timetable, Transport, Settings; Students list: no delete button, round lazy photos; roll no. auto (`next_roll`, `fill_roll_numbers` at startup); Settings: Data Clean-up card.
- Look: login / set-password / sign-up page and the Parent App are navy + gold (`.lg-*`, `.ap-navy`); teacher screens use navy + gold on phones (<900px); office ERP stays light blue. Parent App: banner, My Profile tab, footer.
- Tested: iteration_11 (40 new backend tests, UI flows) — no defects. Navy/gold restyle and Parent profile self-checked by screenshot only.
- Stale tests to update: iter8 user-control email-only creation, test_new_features TestRegisters groups, old free certificate issue.

## Update — Dec 20, 2026 (alerts, staff ID photo, teacher phone shell)
- Dashboard `/api/erp/notifications`: added certificate applications waiting for approval (needs `certificate:decide`), approved certificates ready to issue (`certificate:apply`, links to `/erp/certificates?status=Approved`), pending staff requests (`request:decide`). Removed alerts for the retired leave_requests and purchase_orders registers. Enquiry and pending-user alerts now shown only to roles with `admission:read` / `user:manage`.
- ID Cards > Teacher & Staff: Take Photo / Retake Photo button per row (phone camera via file input `capture`), image shrunk to 900px JPEG client-side, posted to existing `/staff/{id}/photo`. Needs `staffmember:write`.
- Teacher phone app shell (ErpLayout, `.ap-navy`): logo + school name header, bottom nav Home / Notifications / Profile / More, 3-column tiles, navy footer. Inner teacher pages keep existing layouts.
- Self-tested by screenshot (390px teacher, principal + admin dashboard, photo upload). Not run through testing agent.
- Preview data note: test staff TEST Anjali Deshmukh (EMP-0023) photo was replaced by a plain blue test image.
- Dec 20, 2026: ID Cards > Student tab also has Take Photo / Retake Photo per row (rear camera, shrunk to 900px JPEG, posts to existing `/students/{id}/files` kind=photo, needs `file:write`). Self-tested by screenshot. Preview: sample student Vivaan Mehta (SAMPLE/004) now has a plain blue test photo.

## Update — Dec 20, 2026 (classes by section, streams, fee fixes)
- Classes: `CLASS_GROUPS` in erp.py (Pre-Primary, Primary 1-4, Higher Primary 5-7, Secondary 8-10, Higher Secondary = Class 11/12 Arts, Commerce, Science). Plain "Class 11"/"Class 12" (`OLD_CLASSES`) stay valid only for students already in them and are listed only while in use; new admissions must pick a stream. `/meta` returns `class_groups` + `streams`; every class dropdown uses `<ClassOptions>` (optgroups).
- Promotion: `next_class()`; Class 10 passers need a stream chosen on the Promotion screen (`stream` in POST /promotion, 422 without it); Class 11 X -> Class 12 X; any Class 12 passes out. User chose: existing 11/12 students moved by hand, Class 10 placed by hand.
- Certificates > New Application: student/staff list shows straight away (no typing needed), with "Choose a student" heading.
- Fees: Total Fees KPI on Defaulters & Payments (`total_fees`). All Payments: rows of deleted students have an admin Delete (`DELETE /payments/{id}/of-deleted-student`, settings:write, moved to `deleted_payments`, refused 409 if student exists).
- Requests page title: "Leave & Requests".
- Self-tested by screenshot/API. Not exercised: a real Class 10 promotion with stream (logic checked by direct function call only). New stream classes have no fee structure until set.
- Dec 20, 2026: Certificates > New Application (students): step 1 Academic Year, step 2 Class (grouped), step 3 list of that class's students for that year (search within class). Staff flow unchanged. Self-tested by screenshot.

## Update — Dec 20, 2026 (round app icon, certificate alerts, teacher inner screens)
- App icon: PWA icons regenerated from the user's square logo on white (`icon-192`, `icon-512`, `apple-touch-icon`, `icon-maskable-512` with the crest inside the round safe zone); manifest/index links carry `?v=2`.
- Certificates: on approve/reject the parent login of the student (or the staff member's own login) also gets a notification (rejection reason included), besides the office user who entered it.
- Teacher phone app inner screens: top bar = Back + page title (PageHead portals its title into `#ap-page-title`), page icon/heading hidden, segmented tabs, navy buttons, no footer on inner screens. Attendance report: defaults to the teacher's own class, Student / My Attendance tabs, attendance ring with present/absent days.
- Self-tested by screenshot at 390px and DB check of notifications. Preview test data left: certificate applications CA-0003 (approved) and CA-0004 (rejected) for sample student Kabir Bhoyar.

## Update — Dec 21, 2026 (roll series, user delete, staff documents, student records tab, application form)
- Roll numbers: `next_roll` now one series for the whole school per academic year (highest numeric roll + 1); existing rolls untouched (user choice).
- User Control: `DELETE /api/erp/user-control/{user_id}` (user:manage). Deletes the sign-in account + ERP user (copy kept in `deleted_users`) and soft-deletes the linked Teachers & Staff record (by staff_id, else by email for staff/teacher roles). `staff:<id>` rows delete the staff record. Guards: not yourself, not the only full administrator. Delete buttons: `detail-delete-button`, `staff-login-delete-button`. The six live users named by the user must be deleted by them on production after redeploy (agent has no production access).
- Staff documents: `staff_files` collection; GET/POST `/staff/{id}/documents`, GET/DELETE `/staff-documents/{file_id}` (all need staffmember:write = administrators). Kinds: aadhaar, qualification, experience, joining_letter, other. PDF/JPG/PNG/WEBP up to 8 MB. Staff form has a Documents card (uploaded on save); profile has a Documents tab.
- Attendance tabs: Students Attendance / Student Records & Settings (`GET /attendance/records`, date range + class/section/status filters) / Staff Attendance / Staff Records & Settings. Marking moved to a Mark Attendance button on Students Attendance (`?tab=mark`); teachers still land on the marking screen.
- Admission application form: `/erp/students/:id/application-form` (AdmissionForm.jsx), opens automatically after a NEW student is saved; also an Application Form button on the profile. Signature lines: student, parent/guardian, principal & seal.
- ID cards (student + staff): footer shows www.schoolofethics.in instead of the phone number.
- Self-tested by API calls in the browser + screenshots. Preview test data left: students TEST Serial One (roll 1047) and TEST Serial Two (roll 1048).
- Gotcha: do not reuse one shared `Query(...)` object (e.g. `DAY`) for two parameters of the same endpoint; the second one silently reads empty.

## Update — Dec 21, 2026 (Payroll & Expenses module)
- New module `/erp/payroll` (backend `erp_payroll.py`, prefix `/api/erp/payroll`; frontend `Payroll.jsx`, `PayrollMore.jsx`). Permissions: `payroll:write` = admin only (enter, approve, pay, delete); `payroll:read` = principal (view only). Nobody else. Module name "Payroll & Expenses" in MODULES.
- Tabs: Dashboard, Add Staff Salary, Salary Slips (printable slip `/erp/payroll/slip/:id`), Salary Structure, Add Expense, Approvals (approve + record Cash / NEFT / Cheque / UPI payment with optional proof; reject with reason), Reports (Monthly Payroll, Annual Expense; PDF + Excel).
- Rules (user choices): every day of the month is a working day; absent days (from Staff Attendance check-ins of the staff member's login; approved leave not cut; future days and days before joining not counted) cut pay as round(gross x absent / days in month); absent days editable. Staff without a login have no check-ins, so nothing is cut unless typed.
- Amounts prefill from the salary structure whose designation matches the staff designation, else basic from the staff record.
- One salary per staff per month (unique index). Paid salaries and approved expenses cannot be edited or deleted. Deleted pending rows are copied to `deleted_salaries` / `deleted_expenses`.
- Collections: `salary_structures`, `salaries`, `expenses`. Annual report = approved expenses of a calendar year; salaries paid shown separately.
- Tested: testing agent iteration 12, 93/93 backend tests (`tests/test_iter12_payroll.py`), UI for admin / principal / teacher. No defects.
- Open (cosmetic): a teacher/office user typing /erp/payroll sees the page title and tabs before "Not allowed" (no data shown).
- Preview test data left: structure "TEST Teacher Grade", December 2026 salaries for Gautam (paid) and TEST Anjali Deshmukh (pending), expenses EXP-0001 (approved), EXP-0002 (pending).

## Update — Dec 21, 2026 (protected admin, staff Aadhaar/PAN, More Modules, paging, student faces, teacher fee collection)
- Protected login: `PROTECTED_EMAILS` in erp_users.py (info@schoolofethics.in). Update, delete and photo upload return 403; UI shows a read-only panel with a Protected badge.
- Staff: `aadhaar_no` (12 digits) and `pan_no` (ABCDE1234F) on the staff form; like salary, returned only to administrators (`PRIVATE` in erp_more.py).
- Sidebar: User Control, Reports and Settings moved into More Modules > System tiles (`module-users|reports|settings`).
- Students list: 20 per page (client-side pager; export still exports all).
- Student face attendance (erp_app.py): `student_face_reg` collection. Teacher registers a face once per student (`POST /app/student-faces/{id}`), scan (`POST /app/face-attendance`) matches against the class's registered faces: first scan = check-in + present, a scan 30+ minutes later = check-out (`CHECKOUT_GAP_MIN`). Result shows student details. Reset = `DELETE /app/student-faces/{id}` (student:write, administrators). Registered face shown on the student profile.
- Attendance > Student Records & Settings: Date / Name / Check In / Check Out / Status table, School Location card (admin), Registered Faces with Reset.
- Staff self attendance: Face Matched card with the person's details after check-in/out.
- Teacher fee collection: perm `fee:collect` (teacher only). `/erp/collect-fee`, `GET /app/fee-students` (search or class, whole school), `POST /app/fee-collect` (Cash / UPI / Cheque, reference needed for UPI/Cheque, saved at once, same receipt series), `GET /app/fee-receipt/{id}` (own collections only). `Cheque` added to PAYMENT_MODES; payments store `collected_by_id`.
- Tested: testing agent iteration 13, 21/21 backend (`tests/test_iter13_faces_fees.py`), UI as admin / principal / teacher. No defects. Not exercised: live camera capture on a phone, staff Face Matched card, unknown-face 404 branch, hand-marking after a scan.
- Preview data left: payment RCP-0079 (Rs 500, Cheque, Kabir Bhoyar) collected by the test teacher.

## Update — Dec 23, 2026 (WhatsApp check-in / check-out alerts)
- On a face scan check-in or check-out (`face_attendance` in erp_app.py), `scan_alert` sends a WhatsApp template to the parent's mobile (father_mobile, else mobile, else mother_mobile). Hand marking sends nothing (user choice).
- Templates (names editable in Communication > WhatsApp set-up, with an on/off toggle `scan_alerts`): `student_check_in`, `student_check_out`; body variables {{1}} name, {{2}} date (23 December 2026), {{3}} time (08:15 AM IST), {{4}} class (Class 5 - A). The exact text to submit to Meta is shown in the set-up card.
- `whatsapp.send(..., template_key, params)`; log rows kind `scan`, ref_id `<student_id>:<date>:in|out`. Student Records & Settings shows the WhatsApp status under each time; the teacher's scan result says whether a message went.
- WhatsApp keys still NOT added (user: later): every alert is logged as not_connected until META_ACCESS_TOKEN + META_PHONE_NUMBER_ID are saved and Meta approves both templates.
- Self-tested by direct function call (log row + request payload with a stubbed HTTP client). Not tested: real WhatsApp delivery, the new settings fields in the browser.

## Update — Dec 23, 2026 (School van tracking)
- New role `driver` (perm `transport:drive` only; lands on DriverApp, not the ERP shell). `transport:read` = admin, principal, staff, teacher (every van, user choice). `transport:manage` = admin.
- Backend `erp_transport.py` (prefix `/api/erp/transport`): vans CRUD (`vans` collection: driver, stops, riders; one van per student, one van per driver), `/drivers`, driver endpoints `/driver`, `POST /trips` (pickup|drop), `/trips/{id}/board` (student_id or QR code `SOE-STUDENT:<admission_no>`), `/unboard`, `/start` (needs location), `/location`, `/reached-stop` (drop trip: drops boarded students of the stop; saves stop coordinates), `/reached-school`, `/delay`, `/end`; `/live` + `/trips` for staff; `/my` for parents (own child only). `van_trips` collection with partial unique index (one open trip per van); trips left open from an earlier day auto-close.
- Alerts (`tell`): in-app notification (kind `van`) + WhatsApp (generic school_update template, kind `van`; NOT connected yet) at boarding, start, reached stop, reached school, delay. Delay and reached school also notify staff.
- ETA: straight-line distance x 1.3 / phone speed (25 km/h when slow). Morning: to school (needs School Location set) or, for a parent whose child has not boarded, to the child's stop; afternoon: to the child's stop. Stop positions are learned when the driver taps Reached Stop.
- Frontend: `DriverApp.jsx` (GPS watch every ~8 s, screen wake lock, jsQR scanner), `Transport.jsx` at `/erp/van-tracking` (Live Tracking, Vans & Students [admin], Trip History), `ParentVan.jsx` (parent tile School Van), `VanMap.jsx` (Leaflet + OpenStreetMap), student ID card QR. Packages: leaflet, jsqr.
- Limit: web app, so GPS is sent only while the driver keeps the app open on screen.
- Tested: testing agent iteration 14, 25/25 backend (`tests/test_iter14_transport.py`), driver + parent UI. No defects. Not exercised: QR scan with a real camera, real phone GPS, Vans form click-through, teacher live view by the agent (main agent screenshot only).
- Preview data: driver login 9000000005 (TEST Driver Ramesh), TEST Van 1 with Kabir Bhoyar + Shruti Ingole.
