# Architecture and Runtime Boundaries

**Status:** Current implementation and deployment contract for the ICpEP member
peer-evaluation MVP. **Date:** 2026-08-13

## 1. Deployment topology

The production frontend and backend have separate responsibilities:

| Component | Current deployment | Responsibility | Trust level |
| --- | --- | --- | --- |
| Next.js 16 App Router | Vercel project `icpep-evaluation`, domain `icpep-evaluation.vercel.app` | Render the mobile-first UI, serve the browser bundle, and expose no privileged credentials. | Public/untrusted client boundary |
| Firebase Web SDK | Browser, initialized from `NEXT_PUBLIC_FIREBASE_*` | Email/Password Auth by default, optional Google Auth, Firestore reads, and voter-owned draft writes. | Authenticated client; constrained by Rules |
| Firebase Authentication | Firebase project `icpep-evaluation-2026` | Create/sign in identities. Email/Password is enabled; Google is optional and client-gated by `NEXT_PUBLIC_FIREBASE_GOOGLE_AUTH_ENABLED`. | Identity authority |
| Cloud Firestore | Standard edition, `asia-southeast1` (Singapore), delete protection enabled | Store profiles, committees, campaign snapshots, private drafts, immutable ballots, and approved result records. | Data authority; Rules guard client access |
| Firebase Functions | Source pinned to `asia-southeast1`; deployment pending Blaze upgrade | Callable v2 finalization/aggregation, server-time checks, deduplication, admin provisioning, and trusted jobs. | Privileged server boundary |
| Firebase Console/CLI | Operator workstation/CI | Configure providers/domains/database, deploy Rules/indexes/Functions, and inspect release state. | Operator-only |
| Vercel environment configuration | Project-scoped Development/Preview/Production variables | Supply the registered Firebase Web app values to each Next.js build. | Deployment configuration; never a data authorization layer |

The registered Firebase Web app supplies public identifiers only. Rules, Auth,
optional App Check, and trusted Functions/Admin SDK authorization protect data;
Vercel environment visibility does not make a browser value secret.

## 2. Product/runtime boundaries

| Boundary | Responsibility | Required controls |
| --- | --- | --- |
| Mobile-first React components | Provider buttons, class-code enrollment, committee/target context, horizontal member strip, ten-row sheet, explicit default-10 initialization, wheel picker, progress/review/status, accessible errors. | Treat every field and client transition as untrusted input. |
| Next.js/Vercel frontend | Build and serve the browser UI; read public Firebase config at build/runtime. | No Admin SDK or service-account credentials in the bundle; preserve mode labels. |
| Firebase Web SDK | Email/Password Auth, optional Google Auth, Firestore client reads/writes, callable invocation. | Use modular imports; rely on Rules/callable for authorization, not route guards. |
| Firestore Security Rules | UID ownership, active enrollment/committee eligibility, campaign state, rubric/version/provenance shape for drafts, admin result access, and rejection of direct final-ballot writes. | Rules are authoritative for client-mediated requests; they do not replace callable validation of an arbitrary nested final map. |
| Callable Functions in `asia-southeast1` (after Blaze upgrade/deploy) | `submitBallot` finalization and `getCampaignResults` aggregation; Auth/App Check checks, complete score-map validation, server-time eligibility/window checks, deterministic transaction, and audit/claims operations. | Admin SDK/IAM and least-privilege service account; never expose raw ballot rows to ordinary admins. |

The browser may use Next.js route handlers for non-privileged orchestration, but
any server client library bypasses Firestore Rules and authenticates through IAM.
Privileged routes need explicit Auth verification, authorization, validation, and
audit logging; the current final-submit authority remains the callable.

## 3. Domain model

The logical model is shown in [`diagrams/data-model.mmd`](diagrams/data-model.mmd).

- **Member/voter:** Firebase Auth identity plus `users/{uid}` profile, one
  controlled `committeeId`, and validated `joinCodeId` enrollment.
- **Committee:** eligibility unit. A campaign lists eligible committee IDs;
  every eligible committee evaluates every active target.
- **Person/target:** an ICpEP organization person with role `president` or
  `execom`. Campaign target snapshots preserve historical meaning.
- **Campaign:** evaluation context/window with schedule/manual state, eligible
  committees, target list, criteria version, and privacy threshold.
- **Criteria:** ten default 1–10 numeric rubric items from the supplied
  spreadsheet/brief, versioned per campaign.
- **Draft:** one private, resumable target-by-target score map per voter and
  campaign. Explicit score initialization and touched provenance are stored.
- **Ballot:** one confidential immutable document keyed by `campaignId + voterUid`.
- **Aggregate:** target/criterion summary, optionally scoped to committee only
  above threshold; never a raw ballot or identity join.

## 4. Request and data flow

1. The Next.js browser bundle initializes one Firebase App from
   `NEXT_PUBLIC_FIREBASE_*` values. The project ID must resolve to
   `icpep-evaluation-2026` in Live mode.
2. A member uses Email/Password by default. The Google button is rendered and
   the provider is attempted only when
   `NEXT_PUBLIC_FIREBASE_GOOGLE_AUTH_ENABLED=true`; Firebase Console must also
   have Google enabled and the Vercel/localhost domain authorized.
3. Firebase Auth returns an identity token. Class-code enrollment creates or
   repairs a controlled `users/{uid}` profile and committee assignment; a join
   code never grants admin access.
4. The browser reads eligible campaign metadata and renders every target in a
   horizontally scrollable/swipeable member strip. Selecting a member opens a
   sheet/table with all ten criteria as rows.
5. On first opening a member sheet, the client writes an explicit integer `10`
   for every criterion and records initialization policy/version/time. Tapping
   a score opens a wheel-style 1–10 picker; native select or +/- is the
   accessible fallback. Swipe or Next/Previous moves member-to-member after a
   draft save.
6. Final review shows every target/criterion value, says all values started at
   10, and records an acknowledgement. `submitCampaignBallot` invokes callable
   v2 `submitBallot` in `asia-southeast1`. The callable requires Auth (App Check is
   recommended), validates every explicit target×criterion integer 1–10,
   re-checks campaign/committee eligibility and open state using server time,
   and transactionally creates deterministic
   `campaigns/{campaignId}/ballots/{uid}`. A direct client Firestore final write
   is not sufficient.
7. Admin-only `getCampaignResults` processes final ballots and returns only
   approved target/criterion aggregates; optional committee aggregates
   independently satisfy the privacy threshold. It never returns raw ballot
   rows to the dashboard.
8. Admin claims are provisioned out of band. After a claim change, the admin
   refreshes Auth so `request.auth.token` is current.

See [`diagrams/role-route-map.mmd`](diagrams/role-route-map.mmd),
[`diagrams/account-onboarding-state.mmd`](diagrams/account-onboarding-state.mmd),
[`diagrams/evaluation-window-state.mmd`](diagrams/evaluation-window-state.mmd),
and [`diagrams/student-submission-state.mmd`](diagrams/student-submission-state.mmd).

## 5. Environment and operating modes

### Local development

Copy [`.env.example`](../.env.example) to `.env.local` and fill the registered
Web app values. Keep `.env.local` untracked. The default local settings point
Functions at `asia-southeast1`, set Google Auth disabled, and leave emulators off.
Use `NEXT_PUBLIC_FIREBASE_USE_EMULATORS=true` only for a fixture-backed local
run; never mix emulator data with Live mode.

### Vercel deployment

Link the local checkout to Vercel project `icpep-evaluation`, then add the
`NEXT_PUBLIC_FIREBASE_*` values to the Development, Preview, and Production
environments that should use this Firebase project. Pull a matching local file
with `vercel env pull .env.local`; a changed environment variable is included
only on a new deployment. The Vercel domain
`icpep-evaluation.vercel.app` must be listed in Firebase Authentication’s
authorized domains. A preview domain requires an explicit decision before it is
used for real ballots.

### Demo mode

Demo mode supports a design review without a Firebase project. It must show a
`DEMO` badge, use deterministic fixtures, and avoid sending real names, emails,
passwords, committees, or scores to a network. A demo ballot is not proof of
Auth/Firestore authorization and must be resettable between runs.

### Emulator mode

Emulator mode uses Firebase Auth/Firestore Local Emulator Suite with fixture
accounts and Rules tests. It must show an `EMULATOR` status, use no real member
PII, and be reset between tests. Emulator success does not prove production
provider, domain, region, or Vercel environment configuration.

### Live Firebase mode

Live mode requires the `icpep-evaluation-2026` project, the registered Web app
configuration, Email/Password enabled, optional Google provider/domain setup,
Firestore Standard `asia-southeast1` with delete protection, reviewed Rules and
indexes, and—after the Blaze upgrade—Functions deployed to
`asia-southeast1` (Singapore). Missing config must fail
closed to setup guidance or explicit Demo mode; it must not pretend a ballot was
durably saved.

Firebase web config identifies a project and is safe to expose when restricted
to Firebase services. It does not replace Rules, Auth, App Check, or trusted
server authorization. Never put service-account JSON/Admin private keys in
browser variables or Vercel `NEXT_PUBLIC_*` values.

The voter surfaces may use glassmorphism as a UI treatment for the member strip,
sheet, and picker. Strong text/focus contrast is required, and an
opaque/reduced-transparency fallback must retain the same table values, picker
controls, and review acknowledgement.

## 6. Identity, committee, and role security

Recommended MVP policy:

1. Every newly enrolled Auth account receives controlled role `member`.
2. Registration accepts a class code; a trusted process resolves its committee
   and writes `committeeId`. The client cannot choose an arbitrary committee.
3. A trusted operator sets admin custom claim (`role: "admin"`) with Admin SDK,
   or writes a protected admin allowlist. Client profile writes cannot alter
   role/claim/committee fields.
4. Rules require `request.auth != null`, the voter UID owner, active enrollment,
   eligible committee, campaign target/criteria membership, and effective open
   state for ballot writes.
5. Admin routes check the claim for UX, but direct Firestore calls still need
   Rules to pass. Role changes require token refresh and audit.

Email/Password and optional Google identities that represent one person require
an explicit account-linking/recovery decision. Do not silently create duplicate
member profiles solely because provider sign-in returned the same email.

## 7. Ballot confidentiality and deduplication

- Use `campaigns/{campaignId}/ballots/{voterUid}` as the immutable final ballot
  key, with editable state at `campaigns/{campaignId}/drafts/{voterUid}`. Other
  voters and targets cannot read it through client Rules. Draft writes can be
  client-mediated, but production final submission must use
  `submitCampaignBallot` -> callable v2 `submitBallot`; no direct final ballot
  write is permitted.
- Persist explicit default-10 initialization metadata (policy/version/time),
  deterministic `scoreKeys`, and `touchedScoreKeys`. A score changed back to 10
  remains valid but is not silently represented as untouched. Final review
  acknowledgement belongs to the ballot record before submission.
- Require one final transition from `draft` to `submitted` through callable v2
  `submitBallot` in `asia-southeast1`. It requires Auth (App Check recommended),
  validates every explicit target×criterion map entry as integer 1–10, re-checks
  campaign/open and committee eligibility using server time, and transactionally
  marks deterministic `campaigns/{campaignId}/ballots/{uid}` submitted so
  retries cannot create duplicate ballots or inflate aggregates. Rules alone
  are not a substitute for this arbitrary-map validation.
- Keep raw score processing in a trusted aggregation path. Ordinary admin UI
  reads only threshold-approved aggregate docs.
- Store a criteria/target version with each ballot so later edits do not change
  historical meaning. Correct/reopen only through explicit audited policy.
- Do not log raw scores, voter emails, names, committee membership, or Auth
  tokens. Security telemetry may use non-identifying event IDs/time buckets.

## 8. Aggregate privacy

Aggregate by `targetId + criterionId`; optionally include `committeeId` only when
that slice independently has at least `k=5` submitted voters (default). A
result document can contain respondent count, score count, mean, distribution,
suppressed flag, and computed timestamp—never UID, email, display name, raw
score arrays, or free text.

Firestore aggregation queries (`count`, `sum`, `average`) still obey Rules for
client queries, but a permissive query can reveal small cohorts. Enforce the
threshold in a Rules-guarded result document or trusted aggregation path, not
only in mobile UI code. Do not reveal “4 of 5” near-threshold hints.

## 9. Failure and consistency

- Auth signup followed by failed enrollment/profile write needs retry/repair;
  never require a second account.
- Optional Google/Email provider collisions need an explicit link/recovery flow.
- A stale campaign tab must fail on closed/paused state at write time; browser
  time is not authoritative.
- An incomplete target-by-target draft remains private to its voter and
  resumable until the campaign closes.
- Score validation rejects non-integers/out-of-range values and inactive
  target/criteria versions.
- Committee reassignment or target/criteria edits require audit/versioning;
  never silently reinterpret submitted ballots.
- Rules are not rate limiting, and Rules alone are not sufficient to validate an
  arbitrary nested target×criterion final map atomically. Add callable v2
  `submitBallot`, App Check (recommended), edge/server throttling, and
  email-enumeration protection before production.
- A Vercel build with missing Firebase Web variables must fail closed to setup
  guidance or Demo mode. A Functions deployment with missing region/config must
  fail before accepting final ballots.

The callable requirement is deliberate: Firestore Rules document-access and
evaluation limits make iterating/validating an arbitrary nested target×criterion
final map atomically unsuitable as the sole finalization authority.

## 10. References

- [Next.js deployment](https://nextjs.org/docs/app/building-your-application/deploying)
- [Vercel Next.js guide](https://vercel.com/docs/frameworks/nextjs)
- [Firebase Web setup](https://firebase.google.com/docs/web/setup)
- [Google sign-in](https://firebase.google.com/docs/auth/web/google-signin)
- [Password auth](https://firebase.google.com/docs/auth/web/password-auth)
- [Firestore rules conditions](https://firebase.google.com/docs/firestore/security/rules-conditions)
- [Custom claims](https://firebase.google.com/docs/auth/admin/custom-claims)
- [Firestore aggregation queries](https://firebase.google.com/docs/firestore/query-data/aggregation-queries)
- [Firebase API keys](https://firebase.google.com/docs/projects/api-keys)
