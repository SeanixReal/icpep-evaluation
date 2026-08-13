# ICpEP Member Evaluation App

The ICpEP Member Evaluation App is a simple, **mobile-first** peer-evaluation
workflow for members of the **Institute of Computer Engineers of the
Philippines (ICpEP)**. A voter enrolls with a class code, belongs to a
committee, and casts one confidential ballot per campaign to score listed
members/deliverables/activities. It is not a course or faculty evaluation.

## Current runtime

The frontend is a native **Next.js 16 App Router** application (React and
TypeScript) deployed to the Vercel project **`icpep-evaluation`** at
**`icpep-evaluation.vercel.app`**. The public source is
[`SeanixReal/icpep-evaluation`](https://github.com/SeanixReal/icpep-evaluation),
connected to Vercel for deployments. Firebase provides the backend:

- Firebase project: **`icpep-evaluation-2026`**.
- A Firebase **Web app is registered** for the project; its public web config is
  supplied through `NEXT_PUBLIC_FIREBASE_*` variables.
- Firebase Authentication has **Email/Password enabled by default**. Google
  sign-in is optional and is disabled unless
  `NEXT_PUBLIC_FIREBASE_GOOGLE_AUTH_ENABLED=true` and the Google provider and
  authorized domain are enabled in Firebase Console.
- Cloud Firestore is the Standard edition in **`asia-southeast1` (Singapore)**
  with database delete protection enabled.
- Callable Firebase Functions are pinned to **`asia-southeast1` (Singapore)**.
  Their source provides `submitBallot` and `getCampaignResults`; deploying them
  requires the Firebase project to be upgraded to the Blaze plan.

The browser uses the Firebase Web SDK. Firestore Security Rules protect client
reads and draft writes; trusted Functions/Admin SDK code performs final ballot
validation, deduplication, aggregation, and admin provisioning. The Vercel
frontend is not a replacement for those Firebase controls.

## Quick start

Prerequisite: Node.js `24.x` for the Next.js/Vercel app (see `package.json`).
Firebase Functions use their separately pinned Node.js 22 runtime.

```powershell
npm install
Copy-Item .env.example .env.local
npm run dev
```

For cmd.exe, copy `.env.example` to `.env.local` with
`copy .env.example .env.local`. Fill the Firebase Web app values before using
Live mode. Keep `.env.local` out of version control. The
`NEXT_PUBLIC_FIREBASE_*` values identify the Firebase Web app; they do not
replace Authentication, Firestore Security Rules, App Check, or trusted
Functions.

The app may expose a clearly labelled **Demo** or **Emulator** mode when live
Firebase values are absent. Fixture data is disposable, must not contain real
PII, and must never imply that a ballot was saved to production Firebase. See
[`docs/firebase-setup.md`](docs/firebase-setup.md) for live setup.

### Environment variables

Copy the complete template from [`.env.example`](.env.example). At minimum,
Live mode needs the six Firebase Web app identifiers, a campaign ID, and the
Functions region:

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
```

Set `NEXT_PUBLIC_FIREBASE_GOOGLE_AUTH_ENABLED=true` only when Google sign-in is
enabled and reviewed in Firebase Console. Email/Password remains the default
available provider. `ENFORCE_APPCHECK` belongs to the Functions deployment
environment and never to browser-visible `NEXT_PUBLIC_*` configuration; the
Functions source itself is pinned to `asia-southeast1`.

### Vercel environment workflow

The Vercel project is `icpep-evaluation`; its production domain is
`icpep-evaluation.vercel.app`. Add the same non-secret Firebase Web app values
to the Vercel project’s **Development**, **Preview**, and **Production**
environments as appropriate. The Vercel dashboard or CLI can be used:

```powershell
npx vercel login
npx vercel link --project icpep-evaluation
npx vercel env add NEXT_PUBLIC_FIREBASE_API_KEY production
npx vercel env add NEXT_PUBLIC_FIREBASE_PROJECT_ID production
npx vercel env add NEXT_PUBLIC_FIREBASE_APP_ID production
npx vercel env add NEXT_PUBLIC_FIREBASE_GOOGLE_AUTH_ENABLED production
npx vercel env pull .env.local
npx vercel --prod
```

Repeat `vercel env add` for the remaining variables and for Preview or
Development when those environments use different Firebase projects. A change
to a Vercel environment variable applies on the next deployment; pull a local
copy with `vercel env pull .env.local` when testing the same values locally.
Never add Firebase Admin SDK service-account JSON, private keys, or other
privileged credentials to `NEXT_PUBLIC_*` or the browser bundle.

## Product contract

- Members sign in with Email/Password by default (simple six-character minimum).
  Google sign-in is an optional provider controlled by
  `NEXT_PUBLIC_FIREBASE_GOOGLE_AUTH_ENABLED`; when enabled, it reaches the same
  enrollment and committee flow.
- Registration/enrollment captures full name, identity, and class code. Each
  voter belongs to one committee; eligible committees evaluate every target in
  the campaign.
- Trusted operators seed campaigns, committees, member targets, join codes,
  criteria, and schedules. In-app admins inspect that setup, copy a join code,
  operate open/pause/close, and read privacy-safe aggregate results.
- Targets are ICpEP people with role `president` or `execom`. Campaigns may
  cover fellow members, deliverables, and activities; they are not courses or
  faculty reviews.
- The default rubric has ten criteria from the supplied spreadsheet, each
  scored 1–10: attendance; presentation quality; active discussion
  participation; respect for team opinions; meeting deadlines; contribution to
  project execution/achievement; report-writing contribution; leadership/
  initiative; creative approach; and project knowledge/understanding.
- Voters complete targets one at a time, save progress, and submit one
  confidential ballot per campaign. Admin results aggregate by target/criterion
  and optionally committee only above the privacy threshold (`k=5` default).

### Voter interaction (pinned)

The member-facing flow is a mobile-first, spreadsheet-like table. All target
members remain visible in a horizontally scrollable/swipeable member strip. A
selected member opens one sheet with all ten criteria as rows. Every criterion
starts explicitly at integer **10**; tapping a score opens a wheel-style picker
from 1–10, with native select or +/- fallback for accessibility. Swipe or
Next/Previous moves member-to-member, and each sheet saves progress.

Before the one confidential ballot is submitted, final review shows every
target/criterion score and clearly states that all values started at 10. The
voter must acknowledge that review. Default initialization is recorded and
reviewable; a score changed back to 10 remains an integer 10 but is not silently
treated as an untouched default.

The UI may use glassmorphism for its strip/sheet/picker surfaces, but strong
text and focus contrast is required. Reduced-transparency or opaque fallback
must preserve the same information and controls when blur/transparency or motion
preferences make glass surfaces harder to read.

See [`PRODUCT.md`](PRODUCT.md) for the one-page contract and
[`docs/mvp-product-spec.md`](docs/mvp-product-spec.md) for testable
requirements/data fields.

## Commands

Run these commands from the repository root:

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the Next.js development server. |
| `npm run build` | Build the Next.js 16 application for Vercel. |
| `npm run start` | Start the built Next.js application locally. |
| `npm test` | Build, then run the Node rendered-HTML tests. |
| `npm run lint` | Run ESLint. |
| `npm run firebase:seed` | Seed a campaign with trusted local credentials. |
| `npm run firebase:deploy` | Deploy Firebase Auth/Firestore/Functions to `icpep-evaluation-2026`. |

For a reviewed production Firebase release, install the Functions package and
deploy the callable together with Firestore rules/indexes:

```powershell
npm --prefix functions install
firebase use icpep-evaluation-2026
firebase deploy --only firestore:rules,firestore:indexes,functions:submitBallot,functions:getCampaignResults --project icpep-evaluation-2026
```

The client calls callable v2 `submitBallot` through
`submitCampaignBallot`; the callable is the authoritative finalizer (Auth
required, App Check recommended). Vercel deploys the Next.js frontend; Firebase
CLI deploys backend resources. Do not use a stale hosting recipe from the
historical starter.

To restore the repository’s Firebase skills in a new Codex environment:

```powershell
npx skills add firebase/agent-skills --agent=codex
```

## Brand and asset handling

Use the standalone [ICpEP logo](public/brand/icpeplogo.jpg) as the binding
identity asset, preserving its proportions. The supplied campaign header image
was used only as an **external color reference** and is intentionally excluded
from the repository/product; it must not be rendered, embedded, or presented as
a site asset. The brand commitments are dark navy, electric blue, and graphite,
subject to contrast/accessibility review; no visual recipe is implied here.

## Security and privacy notes

Firebase web configuration values are public client identifiers when restricted
to Firebase services; they do not authorize data access. Keep Admin SDK
service-account credentials in a trusted server/CI secret store. Never put them
in `NEXT_PUBLIC_*`, the browser bundle, ballots, or `.env.example`.

Do not treat a join/class code as a password or admin credential. Draft Rules
verify authenticated UID, active enrollment/committee eligibility, campaign
membership, rubric/version/provenance shape, and open window. The callable
authoritatively checks the complete nested score map and its 1–10 range. In
production, final ballot submission is **required** to go through callable v2
`submitBallot` in the `functions` package, invoked by client helper
`submitCampaignBallot`: Auth is required, App Check is recommended, every
explicit target×criterion value is validated server-side as an integer 1–10,
eligibility/window are re-checked using server time, and a deterministic
`campaigns/{campaignId}/ballots/{uid}` transaction prevents duplicate ballots.
A direct client Firestore write is not a fully trustworthy final submit. Admin
claims are bootstrapped by `scripts/set-admin.mjs`, never by a client-writable
profile field.

Individual ballots are confidential. Admin result views contain target/criterion
aggregates only and suppress cohorts below `k=5` by default; optional committee
breakdowns use the same threshold. Raw ballot exports and identifying joins are
out of scope.

## Documentation map

- [`PRODUCT.md`](PRODUCT.md) — product schema, member roles, mobile-first and
  ICpEP brand commitments, accessibility, and deployment decision.
- [`docs/architecture.md`](docs/architecture.md) — Next.js/Vercel runtime
  boundary, Firebase regions/providers, committee/target model, and trust
  decisions.
- [`docs/mvp-product-spec.md`](docs/mvp-product-spec.md) — requirements,
  ten-criterion 1–10 rubric, campaign/ballot data contract, and acceptance.
- [`docs/firebase-setup.md`](docs/firebase-setup.md) — Firebase Console/CLI,
  registered Web app, Auth providers, Firestore, Functions, Vercel env, and
  emulator setup.
- [`docs/metrics-dictionary.md`](docs/metrics-dictionary.md) — aggregate
  formulas, target/criterion and optional committee scope, and privacy rules.
- [`docs/accessibility-checklist.md`](docs/accessibility-checklist.md) — mobile
  table/strip, keyboard and screen-reader picker fallback, rubric, and
  result-view checks.
- [`docs/admin-session-runbook.md`](docs/admin-session-runbook.md) — campaign
  pre-open, open/pause/close, incident, and post-run procedure.
- [`docs/diagrams/`](docs/diagrams/) — Mermaid sources for role routes,
  onboarding, campaign window, ballot progress, and logical data model.
- [`CHANGELOG.md`](CHANGELOG.md) — dated changes, scope decisions, and known
  gaps, including the historical Vinext/Cloudflare/D1 starter context.

## Current implementation status

The mobile workbook, Email/Password Auth flow, optional Google Auth gate,
join-code onboarding, private resumable drafts, callable final-submission
source, admin campaign controls, and privacy-safe aggregate result path are
implemented.
The Next.js frontend is prepared for Vercel project `icpep-evaluation`; the
Firebase backend is project `icpep-evaluation-2026` with the registered Web app,
Email/Password provider, Firestore Standard `asia-southeast1` database with
delete protection, deployed Rules/indexes, and a seeded draft campaign. The
callable Functions remain undeployed because the project is not yet on Blaze;
final ballot submission and aggregate results therefore stay unavailable until
that upgrade and deploy. A trusted admin claim is also still required. Complete
the launch checklist before collecting real ballots.

## Official references

- [Next.js deployment](https://nextjs.org/docs/app/building-your-application/deploying)
- [Vercel Next.js guide](https://vercel.com/docs/frameworks/nextjs)
- [Add Firebase to a JavaScript project](https://firebase.google.com/docs/web/setup)
- [Password-based Authentication](https://firebase.google.com/docs/auth/web/password-auth)
- [Federated Google sign-in](https://firebase.google.com/docs/auth/web/google-signin)
- [Cloud Firestore Security Rules](https://firebase.google.com/docs/firestore/security)
- [Custom claims and Security Rules](https://firebase.google.com/docs/auth/admin/custom-claims)
- [Firebase CLI reference](https://firebase.google.com/docs/cli)
