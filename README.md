# ICpEP Member Evaluation App

The ICpEP Member Evaluation App is a simple, mobile-first peer-evaluation
workspace for the Institute of Computer Engineers of the Philippines (ICpEP).
Members use one free **group code** to join a shared roster. When a facilitator
opens a campaign, that roster freezes and every member evaluates everyone in it
with the same spreadsheet-like 1–10 rubric. A ballot is confidential and only
privacy-safe aggregates are reported.

## Runtime and cost boundary

The frontend is a native **Next.js 16 App Router** application deployed to the
Vercel project `icpep-evaluation` at `icpep-evaluation.vercel.app`. Firebase
provides identity and data:

- Firebase project: `icpep-evaluation-2026`.
- Firebase Authentication: **Google-only**. Email/Password and anonymous sign-in
  are disabled. The production Google provider is enabled and the Vercel flag
  `NEXT_PUBLIC_FIREBASE_GOOGLE_AUTH_ENABLED=true` documents that fact.
- Cloud Firestore Standard is in `asia-southeast1` (Singapore) with delete
  protection. The zero-cost baseline stays on the Firebase **Spark** plan; no
  billing account is enabled and no Firebase Functions deployment is required.
- Trusted Next/Vercel API routes verify Firebase ID tokens and use the Admin SDK
  only on the server. They handle onboarding, final ballot submission, campaign
  state transitions, roster freeze, and admin aggregates. The browser never
  receives service-account credentials.
- Vercel Hobby quotas apply to those routes and deployments. They are an
  operational limit, not a billing authorization or a reason to enable billing.

The old callable Functions/Blaze path is not part of the current runtime
contract. Historical notes may mention it, but new work must use the trusted
Vercel routes described in [`docs/architecture.md`](docs/architecture.md).

## Quick start

Prerequisite: Node.js `24.x` (see `package.json`).

```powershell
npm install
Copy-Item .env.example .env.local
npm run dev
```

Fill the Firebase Web app values before running the application. Keep
`.env.local` out of version control. The app requires the six public Web app
identifiers, a campaign ID, and the Google provider flag.

```text
NEXT_PUBLIC_FIREBASE_API_KEY=...
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=icpep-evaluation-2026.firebaseapp.com
NEXT_PUBLIC_FIREBASE_PROJECT_ID=icpep-evaluation-2026
NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET=...
NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=...
NEXT_PUBLIC_FIREBASE_APP_ID=...
NEXT_PUBLIC_FIREBASE_CAMPAIGN_ID=icpep-2026-group-evaluation
NEXT_PUBLIC_FIREBASE_GOOGLE_AUTH_ENABLED=true
```

Deterministic fixture data remains available to local development and tests but
is not presented as production status or deployment copy.

## Product contract

- Access starts with **Continue with Google**. There is no email/password form,
  password storage, or registration form in the UI.
- A signed-in member who has no profile must manually enter a full name and
  group code. The name is not copied from Google, and shared validation requires
  first and last name parts. `POST /api/onboard` verifies the Firebase bearer
  token, validates both fields, writes the private profile, and adds a PII-free
  member entry under the group roster.
- A group code is a free join key, similar to a Microsoft Teams team code. It
  puts every entrant into one group roster; it is not a password or admin
  credential. The roster shows people currently in the group before open.
- Group positions are `member`, `president`, or `execom`. Position is displayed
  as context; membership in the group is what determines who evaluates whom.
- Opening a campaign copies active group members into the campaign target
  snapshot and records `rosterFrozenAt`, `rosterCommitteeId`, and
  `rosterVersion`. Scheduled/draft pages explain that the list freezes on open.
- While open, every member sees every frozen person in a horizontal rail and a
  ten-row score sheet. Scores explicitly begin at 10, a wheel/native picker
  accepts integers 1–10, and progress saves member by member.
- Final review states the default-10 initialization and requires an
  acknowledgement before one immutable confidential ballot is submitted.
- `POST /api/ballots/submit` is the trusted finalizer; it rechecks the campaign,
  group, rubric version, complete score map, and `reviewAcknowledged: true`.
- Admins use `POST /api/campaigns/[campaignId]/state` with `open`, `paused`, or
  `closed`. Opening freezes the roster. `GET /api/campaigns/[campaignId]/results`
  returns threshold-suppressed aggregates only.

## Commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the Next.js development server. |
| `npm run build` | Build the Next.js application for Vercel. |
| `npm run start` | Start the built application locally. |
| `npm test` | Build, then run rendered HTML and helper tests. |
| `npm run lint` | Run ESLint. |

## Brand and visual direction

Use the standalone [ICpEP logo](public/brand/icpeplogo.jpg) without distortion.
The campaign header reference remains excluded. The UI follows the local Here
reference’s Inter-led, premium utility grammar: soft white elevated surfaces,
16–24px radii, compact uppercase labels, clear weight hierarchy, and mobile
safe-area spacing. ICpEP navy/electric blue replaces Here’s maroon/gold. The
workbook remains a functional glass treatment with an opaque fallback for
reduced transparency.

The Google button uses the official standard-color G asset at
[`public/brand/google-g-logo.png`](public/brand/google-g-logo.png) and the exact
label **Continue with Google**.

## Security and privacy

Firebase Web config values are public identifiers; they do not authorize data
access. Keep `FIREBASE_ADMIN_CREDENTIALS` (JSON string) in trusted Vercel
server-only configuration. Never put it in `NEXT_PUBLIC_*`, the browser bundle,
ballots, logs, or screenshots.

Rules protect authenticated reads and draft ownership. The Vercel routes verify
ID tokens, enforce group/campaign eligibility, freeze roster snapshots on open,
validate every target×criterion integer, and prevent duplicate final ballots.
Result views contain no names, emails, UIDs, roster rows, or raw scores and
suppress cohorts below `k=5` by default.

## Documentation map

- [`PRODUCT.md`](PRODUCT.md) — product schema, Google-only access, group roster,
  cost boundary, accessibility, and brand commitments.
- [`DESIGN.md`](DESIGN.md) — Here-reference visual system adapted to ICpEP.
- [`docs/architecture.md`](docs/architecture.md) — Next/Vercel route boundary,
  Firebase Spark topology, token verification, and roster freeze.
- [`docs/mvp-product-spec.md`](docs/mvp-product-spec.md) — requirements,
  group-code lifecycle, rubric, campaign states, and acceptance signals.
- [`docs/firebase-setup.md`](docs/firebase-setup.md) — Google-only Firebase
  setup, Spark guardrails, Vercel environment, and route smoke checks.
- [`docs/admin-session-runbook.md`](docs/admin-session-runbook.md) — pre-open
  roster confirmation, open/freeze, pause/close, and aggregate review.
- [`docs/accessibility-checklist.md`](docs/accessibility-checklist.md) — mobile
  rail/table, Google access, keyboard picker, and empty states.
- [`docs/diagrams/`](docs/diagrams/) — Mermaid sources for access, roster,
  campaign state, ballot submission, role routes, and data model.
- [`CHANGELOG.md`](CHANGELOG.md) — dated implementation and product decisions.

## Current implementation status

The mobile workbook, Google-only access, group-code onboarding, live group
roster preview, frozen campaign targets, trusted Vercel route contracts,
private resumable drafts, admin window controls, and privacy-safe aggregate path
are implemented in the current branch. Existing historical campaign data is
preserved; the new group-roster deployment uses the owner-configured campaign
ID through environment configuration. Run the build, lint, and rendered tests
before collecting real ballots.
