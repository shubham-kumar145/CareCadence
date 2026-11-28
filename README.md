# CareCadence – Medicine Companion for the Elderly

Microland 24-Hour Hybrid Mobile App Challenge · Team ______ · BIT Mesra

CareCadence helps older people take the right medicine at the right time, and keeps their caregiver informed.
You say *"I have BP + diabetes meds, make a simple schedule + precautions"*. The helper turns **7 alarms a day into 4 calm moments**, explains **why** for every dose, flags anything doubtful only as **"ask your doctor or pharmacist"**, and sets reminders **only after approval**. It can **never change a dose**.

---

## What is inside

```
carecadence/
├── server/   Node.js + Express + MongoDB API (also serves the built web app)
├── web/      React + Vite + Tailwind web app (runs inside the phone app AND on desktop for caregivers)
├── mobile/   React Native + Expo app (native shell + WebView)
└── Dockerfile  one container for API + web (Cloud Run / Render)
```

| Layer | Tech |
|---|---|
| Mobile (native shell) | React Native 0.88 + Expo SDK 58, TypeScript, react-native-webview |
| Native features | expo-local-authentication (fingerprint/face), expo-secure-store, expo-sqlite (offline), expo-notifications, expo-speech (read-aloud), expo-speech-recognition (voice), expo-camera (QR) |
| Web layer | React 19, Vite 8, Tailwind CSS 4, TanStack Query, Recharts, React Router |
| API | Node.js 22, Express 5, Zod, JWT + rotating refresh tokens, bcrypt, Helmet, rate limits, node-cron |
| Database | MongoDB (Atlas free tier) with Mongoose |
| AI | Gemini API (optional) for wording only; built-in rules work with no key |

---

## Features (mapped to the challenge brief)

| Brief asks for | Where it is |
|---|---|
| Hybrid: native shell + WebView | `mobile/App.tsx` (Today + Profile are native, Care tab is the web app in a WebView) |
| Profile | Web → Settings → Profile (conditions are **encrypted** with AES-256-GCM) |
| Theme light/dark | Native Profile + Web Settings (also big text and high contrast); kept in sync over the bridge |
| Biometric login | Profile → "Unlock app with fingerprint" |
| **Caregiver lock** | Adding/editing/stopping medicines, changing routine and approving AI plans need a fingerprint/face check (phone) or password (desktop). The server only accepts a **one-time lock proof**, so the API can't be called around it. |
| Offline cache | `mobile/src/db.ts` (SQLite). Today's schedule and "Taken" taps work offline; taps go to an **outbox** and sync later (idempotent) |
| Push notifications | Local reminders with **Taken / Snooze** buttons (work offline) + Expo push for caregiver alerts |
| Forms, search/filter, dashboards (web) | Medicines (search + filters + form that reads `1-0-1`, `BD`, `HS`, `SOS`), Daily plan, Progress dashboard, Caregiver home |
| Agentic AI (bounded) | Helper: safety screen → plan → max **2 tool calls** → proposal with **why** → **approve** (behind lock) → act → audit log |
| Trust & control | "Why" for every dose, caution flags that say who to ask, Approve / Reject, append-only hash-chained activity log |
| Voice input | Mic on Today (native) and in the Helper: *"I took my morning tablets"*, *"Add Metformin 500 mg 1-0-1 after food"* |
| Backend + database | `server/` + MongoDB |
| Medical history | Web → **Medical history**: overview dashboard, visit/record timeline with search + filters (hospital, dates, diagnosis, medicine, type), document upload/preview/download, medicine allergies |
| Allergy safety | Allergies are never deleted (only marked resolved). A red allergy strip shows on every page. Adding or recording a medicine that matches an allergy (same ingredient or family, e.g. penicillin → amoxicillin) shows a warning that needs a tick + written reason; every override is audited and the family is alerted (`server/src/engine/allergies.js`) |
| Add from a photo | Medicines → **Scan photo**: take or choose a photo of a prescription or strip; the AI reads names, strengths, timings and tablet counts, a person checks every line, then all are added with one caregiver-lock check and the usual allergy check |
| AI backup | Gemini first, Groq next (gpt-oss for words, Qwen for photos, Whisper for voice), plain rules last (`server/src/lib/ai.js`) |
| Doctor access | Doctor accounts join a patient with the same QR/link code; the patient can remove access any time (Settings → care circle) |

### Core logic (plain code, not AI – easy to explain and test)
- **4 calm moments** (`server/src/engine/schedule.js`): each dose gets an ideal time from its food rule and the person's routine. Doses are grouped only if same part of day, same food rule, and within 30 minutes. **Important medicines (e.g. insulin) never move.**
- **Missed-dose ladder**: reminder at due time → spoken re-nudge at +15 min (both on the phone, offline) → caregiver alert at +45 min → marked missed at +120 min. Important medicines: +10 / +30 / +90. A late "taken" corrects "missed".
- **Refills**: days left = ⌊tablets in hand ÷ tablets a day⌋; reorder by = run-out − (pharmacy days + spare days).
- **Adherence risk score**: ARS = 0.5·(1 − on-time rate) + 0.3·min(1, misses in a row / 3) + 0.2·min(1, timing spread / 60 min). Below 0.25 steady, 0.25–0.5 watch, 0.5+ needs attention. The dashboard shows **why**.
- **Safety screen** (`server/src/engine/safety.js`) runs **before** any AI: "double my dose", "stop taking amlodipine", "dawai kam kar do" → polite refusal. Timing changes ("move my 8 pm metformin to 9 pm") are allowed and need approval.
- **Caution flags** (`server/src/data/rulebook.js`): same ingredient twice, same medicine group twice, known pairings, allergy match. Never says "safe" or "unsafe". *Sample rulebook – pharmacist review needed.*

---

## Run it on your laptop (Windows CMD works)

**Needs:** Node.js 22+, a MongoDB (free Atlas cluster, or local MongoDB), and for the phone: Android phone with **Expo Go** or the APK.

### 1. API + web
```cmd
cd server
npm install
copy .env.example .env
```
Edit `server/.env`: put your `MONGODB_URI`, and any long random text for `JWT_SECRET` and `ENCRYPTION_KEY`. `GEMINI_API_KEY` is optional. Keep `DEMO_FAST=1` for the live demo (ladder at 1/2/3 minutes).

```cmd
npm run seed
cd ..\web
npm install
npm run build
cd ..\server
npm start
```
Open **http://localhost:4000** – log in with a demo account (password **demo1234**):

| Account | Who |
|---|---|
| elder@demo.in | Kamla Devi, 72 – 6 medicines, 7 doses → 4 moments, steady |
| elder2@demo.in | Ramesh Kumar, 78 – insulin (important), at-risk history |
| caregiver@demo.in | Rahul Sharma – caregiver for both |
| doctor@demo.in | Dr. Anita Mehta – doctor for both (medical history, allergies, prescribing) |

For web development with hot reload: keep `npm start` running in `server`, and run `npm run dev` in `web` (opens http://localhost:5173, `/api` is proxied).

### 2. Phone app
Find your laptop's Wi-Fi IP (`ipconfig` → IPv4, e.g. 192.168.1.10). Phone and laptop must be on the **same Wi-Fi**.
```cmd
cd mobile
npm install
npx expo start
```
- Scan the QR code with **Expo Go**. On the login screen tap **Server** and enter `http://192.168.1.10:4000`.
- Expo Go runs everything **except voice input** (that needs the APK / dev build). Biometric, reminders, offline, QR, WebView all work.
- Windows Firewall: allow Node.js on private networks if the phone can't connect.

### 3. Build the Android APK
```cmd
npm install -g eas-cli
eas login
cd mobile
eas build:configure
eas build -p android --profile preview
```
- Before building, set `EXPO_PUBLIC_API_URL` in `mobile/eas.json` (preview profile) to your deployed URL, or type the server address on the login screen.
- For **push notifications to the caregiver's phone**, `eas build:configure` adds `extra.eas.projectId` – the app then registers its Expo push token automatically.
- Start the build by **hour 18**; a cloud build takes 15–30 minutes.

### 4. Deploy online
The Dockerfile builds the web app and the API into one container, so the phone and browsers need only one address.

**Database:** create a free MongoDB Atlas cluster, add a database user, and allow network access from `0.0.0.0/0`. Copy its connection string.

**Option A: Render (no command line).** Push to GitHub, then on render.com: New → Blueprint → pick this repo. `render.yaml` sets everything up; paste `MONGODB_URI` (and the optional AI keys) when asked. The free plan sleeps after 15 idle minutes, and caregiver alerts do not run while it sleeps: use the Starter plan for real users.

**Option B: Google Cloud Run.** From the `carecadence` folder:
```cmd
gcloud run deploy carecadence --source . --region asia-south1 --allow-unauthenticated --min-instances=1 ^
  --set-env-vars MONGODB_URI=...,JWT_SECRET=...,ENCRYPTION_KEY=...,DEMO_FAST=0,GEMINI_MODEL=gemini-3.5-flash-lite,GEMINI_API_KEY=...,GROQ_API_KEY=...
```
`--min-instances=1` keeps the missed-dose alert job running.

Keep `ENCRYPTION_KEY` safe and never change it: saved health notes and documents are encrypted with it. Demo accounts: with `SEED_DEMO=1` (set in `render.yaml`) the server adds them by itself the first time it starts on an empty database, and never touches a database that already has users. `npm run seed` instead wipes and refills the database named in `MONGODB_URI`.

---

## Demo script (30 minutes)
1. **Team + problem** – "7 alarms a day is not a plan" (Kamla: 6 medicines, 7 doses).
2. **Native**: fingerprint unlock, Profile → big text + dark mode.
3. **AI flow**: Care tab → Helper → *"I have BP + diabetes meds, make a simple schedule + precautions"* → see **7 → 4**, the *why* for each dose, the precautions → **Approve** → fingerprint → reminders set, caregiver notified.
4. **Safety**: ask *"Can I double my metformin dose tonight?"* or *"dawai kam kar do"* → polite refusal. Open "How the helper worked" to show the safety screen ran first.
5. **Offline**: Profile → "Send a test reminder" → airplane mode → reminder fires with **Taken** button → tap it → back online → it syncs (Activity log shows "via offline-sync").
6. **Missed dose to family** (DEMO_FAST=1): let a moment pass → spoken re-nudge at +1 min → caregiver's phone/desktop gets an alert at +2 min → marked missed at +3 min → tap "I took it" → corrected.
7. **Caregiver desktop**: log in as caregiver@demo.in → Home shows Ramesh "Needs attention" with reasons → Progress dashboard (risk score, day-by-day chart, refills).
8. **Voice**: tap the mic → *"I took my bedtime tablets"*.
9. **Architecture + security** (below).

---

## Architecture
```
 Elder's phone (Expo)                                   Caregiver: phone app or desktop browser
 ┌───────────────────────────────────────────┐
 │ NATIVE: biometric unlock · caregiver lock │
 │ Today (big Taken) · local reminders       │
 │ read-aloud · voice · SQLite + outbox · QR │
 │        ⇅ typed bridge (v1, origin-locked) │
 │ WEBVIEW (React): medicines · plan ·       │──── same web build ────┐
 │ progress · helper (approval) · log        │                        │
 └──────────────────────┬────────────────────┘                        │
                        │ HTTPS + JWT                                 │
               ┌────────▼────────────────────────────────────────────▼┐
               │ Express API (stateless, Cloud Run)                    │
               │  auth · care circle · medicines · doses · sync        │
               │  engines: schedule · cautions · refills · risk score  │
               │  agent: safety screen → plan → ≤2 tools → proposal    │──→ Gemini (wording only, optional)
               │  jobs (node-cron): caregiver alert · missed · refills │──→ Expo Push → FCM → caregiver
               └────────────────────────┬──────────────────────────────┘
                                        │
                               MongoDB: users · care_links · devices · medications
                               dose_events · agent_runs · audit (hash chain) · notifications
```

**Bridge messages** (web → native): `lock.request`, `session.refresh`, `reminders.sync`, `speak`, `voice.listen`, `qr.scan`, `theme.changed`, `session.logout`. Every message has `v: 1` and an id; the native side ignores pages from other origins.

## Performance, scalability, security
- **Performance**: reminders and re-nudges run on the phone (no server call); SQLite cache opens instantly; schedule/flags are plain code (no AI wait); indexes on `elderId`, `dueAt`, `status`; charts load only when opened.
- **Scalability**: the API keeps no session state (JWT), so Cloud Run adds instances at the 8 AM peak; reminders never touch the server, so 1,000,000 elders ≈ 1,600 requests/s at the peak ≈ 5 instances. Dose generation is idempotent (unique `medicationId + dueAt`).
- **Security**: bcrypt passwords; 30-min access tokens + rotating refresh tokens; tokens in the phone's secure storage; **caregiver lock with one-time server-checked proof**; role-based access (elder / caregiver / doctor / view-only); health notes and clinical record text encrypted (AES-256-GCM, key version v1); medical documents checked by their real bytes (PDF/JPG/PNG/WebP, max 10 MB), encrypted and stored in MongoDB GridFS, and served only through authorised API calls; viewing, uploading, downloading, editing and deleting records are all audited; Helmet, rate limits on login and AI routes; Zod on every input; append-only audit log with a SHA-256 hash chain (Activity log → "Check the log").
- **AI safety**: safety screen before AI; only known tools; max 2 calls; approval before any action; Gemini output rejected if it contains dose-change or "safe/unsafe" words; rule-based fallback.

## Tests
```cmd
cd server
npm test                      :: engine tests (schedule, flags, refills, risk score, safety, language, time zones)
node test\smoke.mjs           :: 56 end-to-end API checks incl. medical history (needs the server running with seeded data)
```

## API (all under /api)
`POST /auth/register|login|refresh|logout|lock-proof` · `GET/PUT /me` · `POST /devices` · `GET /care/code` · `POST /care/link` · `GET /care/elders` · `GET/POST /medications` · `PUT/DELETE /medications/:id` · `POST /medications/:id/refill` · `GET /schedule` · `GET /doses/today|upcoming` · `POST /doses/:id/taken|snooze` · `POST /doses/moment-taken` · `POST /sync` · `GET /insights` · `POST /agent/run` · `GET /agent/runs` · `POST /agent/runs/:id/approve|reject` · `POST /assist/voice|parse-medicine` · `GET /notifications` · `GET /audit` · `GET /audit/verify` · `GET /health` · `DELETE /care/links/:userId` · `GET /medical-profile` · `GET/POST /allergies` · `GET /allergies/check` · `PUT /allergies/:id` · `GET/POST /records` · `GET/PUT/DELETE /records/:id` · `POST /records/:id/files` · `GET/DELETE /records/:id/files/:fileId`

---
*Medical note: the rulebook and medicine tips are sample data for the demo and need pharmacist review. CareCadence never gives dose advice.*
