# Firebase and Vercel Setup Guide

This guide documents the current live backend and frontend for the ICpEP
**member peer-evaluation** MVP. Voters use the Next.js frontend on Vercel to
sign in, enroll with a class code, belong to a committee, and submit one
confidential ballot per campaign.

## Current deployment contract

| Surface | Current value |
| --- | --- |
| Frontend | Native Next.js 16 App Router on Vercel project `icpep-evaluation` |
| Production domain | `icpep-evaluation.vercel.app` |
| Firebase project | `icpep-evaluation-2026` |
| Firebase client | One registered Firebase **Web app**; values are supplied through `NEXT_PUBLIC_FIREBASE_*` |
| Authentication | Email/Password enabled by default; Google optional and disabled unless `NEXT_PUBLIC_FIREBASE_GOOGLE_AUTH_ENABLED=true` |
| Cloud Firestore | Standard edition, `asia-southeast1` (Singapore), delete protection enabled |
| Callable Functions | Source pinned to `asia-southeast1`; deployment pending Blaze upgrade |

The repository keeps reviewed `firestore.rules`, indexes, and callable Functions
source. It does not contain service-account JSON. Project credentials and
Vercel/Firebase environment values belong to the project owner and trusted
deployment environment.

Official references: [web setup](https://firebase.google.com/docs/web/setup),
[Google sign-in](https://firebase.google.com/docs/auth/web/google-signin),
[password auth](https://firebase.google.com/docs/auth/web/password-auth),
[CLI reference](https://firebase.google.com/docs/cli),
[rules deployment](https://firebase.google.com/docs/rules/manage-deploy), and
[Vercel environment variables](https://vercel.com/docs/environment-variables).

## 1. Prerequisites and project selection

- Node.js `24.x` for the Next.js/Vercel app. The `functions` package separately
  pins the supported Firebase Node.js 22 runtime.
- A Google account with access to Firebase project `icpep-evaluation-2026` and
  Vercel project `icpep-evaluation`.
- The repository checked out locally.
- Firebase CLI for provider/rules/Functions deployment:

  ```powershell
  npm install -g firebase-tools
  firebase login
  firebase use icpep-evaluation-2026
  firebase projects:list
  ```

- Vercel CLI when using the terminal workflow (the dashboard is equivalent):

  ```powershell
  npx vercel login
  npx vercel link --project icpep-evaluation
  ```

Do not paste service-account credentials into shell transcripts, source files,
browser variables, ballots, Vercel logs, or support screenshots.

To restore the Firebase skills used by this repository in a new Codex
environment, run:

```powershell
npx skills add firebase/agent-skills --agent=codex
```

## 2. Use the registered Firebase Web app

The Firebase project already has the Web app required by the Next.js frontend.
In Firebase Console, open **Project settings** and select that registered Web
app; do not create a second app for the same production domain. Confirm the
project ID is `icpep-evaluation-2026` before copying its public configuration.

Populate local development from [`.env.example`](../.env.example):

```text
NEXT_PUBLIC_FIREBASE_API_KEY=...
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=icpep-evaluation-2026.firebaseapp.com
NEXT_PUBLIC_FIREBASE_PROJECT_ID=icpep-evaluation-2026
NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET=...
NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=...
NEXT_PUBLIC_FIREBASE_APP_ID=...
NEXT_PUBLIC_FIREBASE_CAMPAIGN_ID=icpep-2026-evaluation
NEXT_PUBLIC_FIREBASE_GOOGLE_AUTH_ENABLED=false
NEXT_PUBLIC_FIREBASE_FUNCTIONS_REGION=asia-southeast1
NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID=...       # optional
```

Firebase Web configuration values are public client identifiers when restricted
to Firebase services. They do not protect Firestore data; Rules, Auth, and
optional App Check are the security boundary. Never add an Admin SDK private key
to `NEXT_PUBLIC_*` or `.env.local`.

Initialize one Firebase App in a client-safe module and import only Auth,
Firestore, and Functions products used by the UI. Modular imports are
recommended for bundlers and tree-shaking.

## 3. Authentication providers and domains

### Email/Password (default)

1. In Firebase Console, open **Authentication → Sign-in method**.
2. Keep **Email/Password** enabled. This is the default provider for the
   production UI.
3. In **Authentication → Settings → Password policy**, keep the MVP minimum of
   six characters. Do not add an invented uppercase/lowercase/number/symbol
   checklist unless the product contract changes with the UI copy.
4. Decide and document whether email verification is required before voting;
   the MVP leaves that policy open. Enable email-enumeration protection where
   available and use generic Auth errors.

Email/password identities follow the same class-code enrollment,
committee-eligibility, ballot, and admin-claim rules as every other identity.
Passwords are handled only by Firebase Auth and are never stored in Firestore.

### Google (optional)

Google is intentionally optional. The client hides/blocks the Google path when
`NEXT_PUBLIC_FIREBASE_GOOGLE_AUTH_ENABLED=false` (the default). To enable it:

1. Enable **Google** under **Authentication → Sign-in method** and select the
   approved support email.
2. Add the exact production domain
   `icpep-evaluation.vercel.app` under **Authentication → Settings → Authorized
   domains**. Add `localhost` for local development and only explicitly
   approved preview domains; never add wildcards or unrelated domains.
3. Set `NEXT_PUBLIC_FIREBASE_GOOGLE_AUTH_ENABLED=true` in the local/Vercel
   environment that should offer Google sign-in.
4. Test popup or redirect cancellation, mobile behavior, and collisions with an
   existing Email/Password account. Use Firebase's documented linking/recovery
   flow instead of silently creating a duplicate member profile.

Google identity proves Auth identity; it does not bypass class-code enrollment,
committee eligibility, campaign state, ballot ownership, or admin checks.

## 4. Create/verify Cloud Firestore

The production database is the **Standard edition** in
**`asia-southeast1` (Singapore)**. Confirm **delete protection is enabled** in
the Firebase/Google Cloud console before seeding or collecting ballots. Do not
create a second database or move the production database without a migration
and retention review.

1. Start in **production/locked mode**. Never use allow-all test rules for real
   member ballots.
2. Deploy the repository's reviewed `firestore.rules` and
   `firestore.indexes.json`; the checked-in files are the source of truth for
   CLI releases.
3. Model the collections in [`mvp-product-spec.md`](mvp-product-spec.md):
   `users`, `committees`, `joinCodes`, and `campaigns` with target/criteria/
   draft/ballot children.
4. Seed campaigns with eligible committee IDs, target snapshots (`president`/
   `execom`), ten versioned 1–10 criteria, UTC schedule/manual state, and
   `minRespondents` (default 5).
5. Use Firestore server timestamps/UTC. The browser clock is never authoritative
   for open/close or ballot writes.

Rules require authenticated UID, active join-code enrollment and committee,
campaign membership, exact rubric/version/provenance shape, and an open window
for client draft writes. The callable, not generic Rules map iteration,
authoritatively validates every nested target/criterion integer 1–10. Ordinary
admins receive aggregate payloads, not raw ballot rows; optional committee
aggregates must independently satisfy the privacy threshold. Production
finalization is not a direct client Firestore write: callable v2 `submitBallot`
is authoritative.

## 5. Deploy callable Functions in Singapore

The Functions package is pinned to **`asia-southeast1`**, colocated with the
production Firestore database. Its deployment requires the project to use the
Blaze plan. Keep the client region aligned:

```text
NEXT_PUBLIC_FIREBASE_FUNCTIONS_REGION=asia-southeast1
ENFORCE_APPCHECK=false       # set true only after App Check is configured
```

Install the package and deploy reviewed Rules, indexes, and callable handlers:

```powershell
npm --prefix functions install
firebase use icpep-evaluation-2026
firebase deploy --only firestore:rules,firestore:indexes,functions:submitBallot,functions:getCampaignResults --project icpep-evaluation-2026
```

The repository shortcut is:

```powershell
npm run firebase:deploy
```

If Firebase reports that Cloud Build requires Blaze, upgrade the project at
Firebase Console -> Usage and billing, then rerun the deploy. Until both
callables deploy successfully, keep the campaign in `draft` and do not collect
real ballots.

`submitBallot` is callable v2. It requires Auth, recommends App Check, checks
server time/open state and committee/target eligibility, validates every
explicit target×criterion integer 1–10, and transactionally writes exactly one
`campaigns/{campaignId}/ballots/{uid}` final ballot. The client must call it via
`submitCampaignBallot`; do not add a direct final Firestore write.

`getCampaignResults` is admin-claim-only and returns privacy-safe aggregate
counts and target/criterion means. It never returns raw ballot rows, voter UIDs,
names, or emails, and it suppresses cohorts below the campaign threshold
(`minRespondents`, never lower than 5).

Local CLI deployment overwrites Rules configured in the Console. Use one source
of truth, review diffs, and keep a known-good ruleset in version control. Rules
releases do not have the same rollback behavior as a Vercel frontend release.

## 6. Deploy the Next.js frontend to Vercel

The Vercel project is **`icpep-evaluation`** and its production domain is
**`icpep-evaluation.vercel.app`**. Vercel builds the native Next.js 16 app; it
does not host Firestore or run the privileged Functions package.

1. Link the checkout to the project in the dashboard or with
   `npx vercel link --project icpep-evaluation`.
2. Add the public Web app variables to each intended Vercel environment
   (**Development**, **Preview**, and **Production**). Keep production pointed
   at `icpep-evaluation-2026`; use a separate Firebase project for test data if
   previews are used by non-test voters.
3. Keep `NEXT_PUBLIC_FIREBASE_GOOGLE_AUTH_ENABLED=false` unless the Google
   provider and exact domain have been reviewed. Email/Password remains
   available by default.
4. Deploy after environment changes; Vercel injects values at build time.

Example CLI workflow (the dashboard can perform the same operations):

```powershell
npx vercel login
npx vercel link --project icpep-evaluation
npx vercel env add NEXT_PUBLIC_FIREBASE_API_KEY production
npx vercel env add NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN production
npx vercel env add NEXT_PUBLIC_FIREBASE_PROJECT_ID production
npx vercel env add NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET production
npx vercel env add NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID production
npx vercel env add NEXT_PUBLIC_FIREBASE_APP_ID production
npx vercel env add NEXT_PUBLIC_FIREBASE_CAMPAIGN_ID production
npx vercel env add NEXT_PUBLIC_FIREBASE_GOOGLE_AUTH_ENABLED production
npx vercel env add NEXT_PUBLIC_FIREBASE_FUNCTIONS_REGION production
npx vercel env pull .env.local
npx vercel --prod
```

Repeat for Preview/Development as approved. A local `.env.local` is never a
substitute for Vercel project configuration; conversely, `vercel env pull` is a
convenience for local testing, not a reason to commit environment values.

## 7. Verify voter interaction state

The default-10 behavior is part of the data contract, not merely a UI display:

1. Opening a member sheet explicitly persists all ten criterion scores as
   integer `10`, with initialization policy/version and timestamp.
2. Draft metadata distinguishes untouched defaults from a score the voter
   changed back to 10. Do not infer this from an empty field or rendered
   component.
3. Tapping a score opens a wheel-style picker with exactly 1–10. The same range
   must be available through a native select or +/- fallback.
4. Horizontal member-strip swipe and explicit Next/Previous move member-to-member
   after saving the current sheet. All campaign targets must remain reachable.
5. Final review lists every target/criterion value, states that all values began
   at 10, and records acknowledgement before the one confidential ballot write.
6. Callable v2 `submitBallot` (invoked by client helper
   `submitCampaignBallot`) requires Firebase Auth and recommended App Check,
   revalidates server time/open state, committee/target/criteria eligibility,
   and every explicit target×criterion integer 1–10, then transactionally marks
   deterministic `campaigns/{campaignId}/ballots/{uid}` submitted. Picker or
   review UI state alone is never authorization, and Rules alone are not a
   substitute for arbitrary-map final validation.

Glassmorphism may be used for the member strip/sheet/picker surfaces, but strong
contrast is required. Verify an opaque/reduced-transparency fallback preserves
the same table, picker, progress, and review controls when blur/transparency or
motion preferences make the glass treatment difficult to read.

## 8. Provision the first admin safely

Admin status is not self-service. A trusted operator provisions the first admin
UID through a controlled server/CI path using Firebase Admin SDK (or an
equivalent protected allowlist). A conceptual Node-only operation is:

```ts
// Trusted environment only; never ship to the browser.
await getAuth().setCustomUserClaims(uid, { role: "admin" });
```

Admin credentials belong in a secret manager/CI secret. This repository includes
the trusted operator bootstrap script:

```powershell
node scripts/set-admin.mjs --uid AUTH_UID
node scripts/set-admin.mjs --uid AUTH_UID --revoke
```

After a claim change, the admin refreshes/signs in again so the client receives
a fresh ID token. Rules should check `request.auth.token.role == "admin"` (or
the chosen protected allowlist) and deny client writes to role/claim/committee
fields.

Seed the first committee, join code, ten-item rubric, and campaign from a
trusted terminal using Application Default Credentials:

```powershell
node scripts/seed-campaign.mjs --config .\campaign.seed.json
```

The script refuses to overwrite an existing campaign unless the operator
explicitly opts into its documented force flag. Use fixture names in staging;
never commit a production roster or private key.

## 9. Local Emulator Suite (recommended)

Use emulators to test Auth behavior, committee eligibility, ballot
confidentiality, draft provenance, campaign windows, deduplication, and Rules;
test final score bounds through the callable emulator without touching real
member data:

```powershell
firebase init emulators
# Select Authentication and Firestore; record any non-default ports.
firebase emulators:start
```

For emulator-only `.env.local`:

```text
NEXT_PUBLIC_FIREBASE_USE_EMULATORS=true
NEXT_PUBLIC_FIREBASE_EMULATOR_HOST=127.0.0.1
NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_PORT=9099
NEXT_PUBLIC_FIREBASE_FIRESTORE_EMULATOR_PORT=8080
NEXT_PUBLIC_FIREBASE_FUNCTIONS_EMULATOR_PORT=5001
```

Use fixture accounts/committees/targets, not real names/emails. Real Google
OAuth redirects may not be available in the emulator; test optional provider
wiring in staging with approved accounts and never with production ballots.
Reset data between runs and show `EMULATOR`/`DEMO`, not `LIVE`.

## 10. Live-mode verification checklist

- [ ] `.env.local` and each intended Vercel environment have the registered Web
      app config and no private key.
- [ ] Firebase project is `icpep-evaluation-2026`; Web app config resolves to it.
- [ ] Email/Password is enabled; six-character minimum and copy match.
- [ ] `NEXT_PUBLIC_FIREBASE_GOOGLE_AUTH_ENABLED=false` unless Google provider,
      support email, and exact authorized domains are approved.
- [ ] `icpep-evaluation.vercel.app` is an authorized Firebase Auth domain.
- [ ] Firestore is Standard `asia-southeast1` with delete protection enabled,
      locked Rules, and reviewed indexes.
- [ ] Functions deploy to `asia-southeast1`; client and runtime region values
      match.
- [ ] Join/class code enrolls member into a controlled committee; invalid codes
      fail.
- [ ] Every eligible committee sees every active campaign target.
- [ ] Targets have role `president` or `execom`; criteria version is ten-item
      1–10.
- [ ] Every target is reachable in the horizontal member strip; each sheet has
      ten criteria rows and saves before Next/Previous/swipe.
- [ ] Opening a sheet explicitly initializes all scores to integer 10 with
      policy/version/time metadata; changed-back-to-10 is distinguishable.
- [ ] Wheel picker and native select/+/- fallback accept only integer 1–10.
- [ ] Final review states all values started at 10 and records acknowledgement.
- [ ] `submitCampaignBallot` invokes callable v2 `submitBallot` (Auth required,
      App Check recommended), which validates every explicit target×criterion
      integer 1–10, re-checks eligibility/open state with server time, and
      transactionally writes deterministic `campaigns/{campaignId}/ballots/{uid}`.
- [ ] No direct client Firestore final-ballot write exists; one ballot per
      voter/campaign is deterministic and final is immutable.
- [ ] Other voters/targets cannot read raw ballots or draft target scores.
- [ ] Glass surfaces preserve contrast and an opaque/reduced-transparency
      fallback preserves all controls.
- [ ] Campaign open/pause/close checks use server timestamps and reject stale
      writes.
- [ ] Target/criterion and optional committee aggregates suppress cohorts `< k=5`.
- [ ] Admin was provisioned out of band and refreshed the Auth token.
- [ ] Emulator/Rules tests pass before production Rules deployment.
- [ ] Vercel preview/production release and rollback owner are recorded in the
      admin runbook.
