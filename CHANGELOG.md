# Changelog

This changelog records product/documentation decisions and implementation
milestones. It is intentionally honest about what is a target versus what is
verified in the running app.

## 2026-08-21 — Late-join eligibility explanation

### Fixed

- Event participation exports now derive “Can still answer?” from the event's
  effective deadline instead of treating every non-removed voter as eligible.
  Once the window closes, an untouched ballot is labeled “Didn't answer” for
  that event and exported as unable to answer.
- Event closing dates are now checked against the authoritative event document
  during final submission, campaign opening/resume, Firestore draft writes, and
  event participation reporting. A partial campaign deadline fan-out can no
  longer leave one group accepting or reporting answers after the event closes.
- Expanding an officer's criteria no longer changes the summary table's column
  structure. Result summaries use fixed column geometry and open their criteria
  in a quiet, bordered detail panel beneath the officer row.
- Admin dialogs no longer dim or visually shift the persistent desktop sidebar;
  they center within the workspace while keeping background navigation blocked.
- Closed evaluations no longer offer the “Opened with the wrong roster?” redo
  prompt, because a finished run should be replaced by selecting the next event.
- Club-wide drag reordering now moves rows immediately, uses a recognizable grip
  handle, and reloads authoritative order if persistence fails.
- Group roster reordering now uses the same pointer-based, immediate interaction
  as club-wide people. Closed runs may arrange the live roster for the next
  event without changing the roster frozen into the completed run.
- The event-wide “who hasn't answered” export now includes only groups that
  actually opened that event. Merely selecting an event no longer turns an
  untouched draft roster into a list of missing voters.
- Members who join after an evaluation opens no longer reach an interactive
  score sheet that fails with Firestore's raw permission message on first save.
  The group page checks the campaign's frozen voter list up front, keeps the
  roster visible, and explains that the current run is unavailable and that
  they will be included in the next evaluation. Their current history row uses
  the same late-join state instead of incorrectly saying "Waiting for you."
  Firestore Rules and the ballot route remain the enforcement boundary.

### Changed

- Score aggregates now have a three-respondent disclosure floor, including old
  campaigns that stored a lower threshold. Member and admin UI state that
  responses are never linked to names and explain when averages become visible.
- The “who has not answered” download moved from group rosters to one
  admin-only event export with group and participation status.
- Leader progress now uses the same active eligible-voter list as the roster,
  preventing removed voters and late joiners from creating contradictory totals.

- The active People directory no longer renders every removed membership as a
  dashed chip. Removed person/group pairs remain available in Archive, where
  their restore action already lives.
- Club-wide people use a purpose-built mobile row: name and inclusion first,
  title and linked account second, and ordering/removal controls together.
  Reordering now uses Pointer Events from the visible handle, so dragging works
  with mouse, touch, and pen; up/down buttons and keyboard arrows remain.

## 2026-08-15 — PR #3 review follow-up

### Fixed

- Invite fragments are observed after initial page load, and leaders now share
  only the group's current active, unexpired code through an authenticated
  leader/admin route rather than historical membership metadata.
- Every campaign lifecycle obeys its configured deadline. Closed campaigns are
  final even when an old draft lacks freeze metadata, and the state route rejects
  an open request after the deadline before it can freeze or update the roster.
- Legacy seeded groups can recover their campaign pointer from their join code;
  new seeds write the pointer to the committee document as well. ADC operator
  credentials now require and resolve an explicit Firebase resource project.
- The mobile score scroller selects the number physically centered in its
  viewport, including at responsive widths, and admin event selection is scoped
  to the currently managed group.
- Profile rename reuses first-and-last-name validation, linked officer UIDs no
  longer fall back to a same-name member in another group, and only an exact
  singleton President title receives the president classification.
- PostHog's pre-send privacy filter removes all URL, path, host, referrer, and
  hash properties, protecting invite fragments on explicit analytics events.
- Opening now binds the leader/admin confirmation to the exact active member
  UID set shown in the dialog. If anybody joins or leaves before the request is
  committed, the route rejects it and refreshes the roster for confirmation.
- Reusable-group event selection rejects archived campaigns and keeps its core
  campaign switch transactional while moving membership/code pointer fan-out
  to retryable bulk writes, avoiding Firestore's transaction write ceiling.
- Historical event results now derive eligibility from the frozen campaign and
  its drafts/ballots instead of the group's current campaign pointer. Switching
  the reusable group to a later event no longer hides or duplicates old ratings.
- Group and event lists refresh when a leader opens a group, invite fragments
  remount the join dialog reliably, and joins resolve the group's current event
  campaign rather than treating an older invite pointer as authoritative.
- Group renames now commit the authoritative name first and update membership
  and invite labels through retryable bulk writes, so large supported rosters do
  not exceed Firestore's transaction limit.
- Global-officer event results apply the five-respondent privacy threshold to
  every criterion independently, including when groups use different rubric
  IDs. Event campaigns inherit a configured closing deadline only while it is
  still in the future, so an expired event cannot disable the next one.
- Legacy officer-name deduplication now links only an exact unique roster match.
  If two members share an unlinked officer's name, the officer remains a
  separate frozen target instead of being assigned to an arbitrary account.
- Opening now rechecks the reusable group's current campaign pointer inside the
  state transaction, so a stale tab cannot reopen a superseded event. Campaign
  `eventId` is immutable from creation in Firestore Rules, protecting historical
  ballots from being moved between event aggregates.
- Profile rename commits the authoritative private name first, then updates
  existing roster copies through bounded reads and retryable bulk writes. An
  account with hundreds of group memberships no longer exceeds the transaction
  write ceiling.

### Verified

- Production build, TypeScript, lint, and 33 tests pass.

## 2026-08-15 — Event evaluations, reusable groups, inline scoring, and private analytics

### Added

- Admin-created events and deterministic one-campaign-per-group/event selection
  let a group reuse its invite, members, and ten criteria without mixing ratings
  between events.
- Opening a new event requires an explicit leader/admin roster confirmation,
  recorded without a user identifier. A closed event campaign cannot reopen.
- Global officers now accept free-form titles and an optional verified Google
  account link. Event results show every criterion average and one overall
  average, count a Google UID once per event across groups, and remain hidden
  below five unique respondents.
- Group leaders/admins can rename a reusable group. Signed-in members can rename
  their full name for future event snapshots.
- Group creation now immediately presents its invite link and fallback code.
- PostHog product analytics is configured for US Cloud in local, Preview, and
  Production environments with fixed lifecycle events only. Autocapture, URLs,
  replay, exceptions, text, attributes, scores, names, emails, IDs, and codes
  are excluded.

### Changed

- The score popup is replaced by a horizontal snap scroller on each criterion.
  It centers the selected score, reveals only the nearest numbers at each side,
  and keeps the live value visible at the right; keyboard arrows/Home/End remain available.
- Sidebar group rows now use a stable group icon instead of a disclosure chevron.
- “Research and Development Committee” replaces the publicity placeholder.
- The redundant “Are you an admin?” access-page disclosure is removed because
  every role uses the same Google sign-in and claims decide the destination.

## 2026-08-15 — Shareable group invites and post-merge PR #2 fixes

### Added

- Leaders and admins can copy a `/#join=CODE` invite link. The URL fragment
  stays client-side, survives Google sign-in, and pre-fills the join dialog;
  manual code entry remains available.
- Product, architecture, role-flow, and accessibility documentation now define
  invite-link handling and clarify that the five-person privacy threshold means
  five submitted ballots, not five evaluation targets.
- Create-group examples now use “Research and Development Committee” in both
  member and admin forms.

### Fixed

- Standard well-known Application Default Credentials from
  `gcloud auth application-default login` are no longer rejected merely because
  no project environment variable is set.
- Explicit opening retains the configured closing deadline, and Rules reject
  writes after it even for legacy manual-open overrides.
- A member waiting on a legacy scheduled campaign automatically transitions
  from the roster to scoring when its start time passes.

### Verified

- Production build, TypeScript, lint, 27 tests, the Impeccable detector, and
  desktop/390px browser checks pass with no runtime overlay, console errors, or
  horizontal overflow.

## 2026-08-15 — PR #2 review follow-up

### Fixed

- Existing leaders no longer start with an empty per-leader group counter.
  `scripts/migrate-memberships.mjs` backfills `groupOwners/{uid}` from
  `committees.ownerUid` in a transaction, and group creation transactionally
  counts existing owned groups when a tally is still missing.
- `npm run firebase:seed` now uses the shared Admin SDK credential loader, so
  `FIREBASE_ADMIN_CREDENTIALS` in `.env.local` works consistently across seed,
  migration, and admin scripts. The loader also recovers a pretty-printed JSON
  value for operator scripts without exposing it.
- Seeded evaluations now always start in draft and reject `--starts-at`, keeping
  roster freeze behind an explicit open action just like app-created groups.

### Documented

- Added the ownership tally to the data model and documented the seed command,
  shared credential flow, tally migration, and explicit-open lifecycle.

## 2026-08-15 — Multiple groups, group leaders, and a new app shell

### Added

- **Multiple groups per member.** `users/{uid}/memberships/{groupId}` is now the
  authoritative record of who belongs where, replacing the single
  `users/{uid}.committeeId` field. A member joins as many group codes as they
  like and each group runs its own evaluation.
- **Group leaders.** Any signed-in member can create a group and becomes its
  leader (`committees/{groupId}.ownerUid`). Leaders share the code, watch the
  roster fill, and open/pause/close their own evaluation without waiting for an
  administrator. `POST /api/campaigns/[id]/state` and the results route now
  accept the group's leader as well as an admin claim, checked server-side.
- **Club-wide people.** `globalTargets` holds officers — president and ExeCom —
  who are appended to every group's roster when it opens, skipping anyone with
  a matching name already on that roster. Managed in the admin console; editing
  the list never alters an already-frozen roster.
- `POST /api/groups` creates a group, its evaluation, the ten criteria, and its
  join code in one transaction. `POST /api/groups/join` replaces
  `/api/onboard` and is repeatable for additional groups.
- Results now include an unsuppressed `progress` block (eligible/started/
  submitted) so a leader can tell whether the group has finished. Scores remain
  suppressed below the campaign threshold, and no respondent is ever named.
- `tests/ballot-integrity.test.mjs` pins the anti-tampering boundary: a draft
  edited in the browser to hold an out-of-range score, an unknown target, an
  invented criterion, or a missing cell is rejected by the submit route, which
  re-reads the draft server-side and stores its own normalised map. Documented
  in the README so the guarantee is reviewable rather than assumed.
- `scripts/set-admin.mjs` accepts `--email` as well as `--uid`, since custom
  claims cannot be granted from the Firebase console and hunting for a UID was
  the awkward part. README documents the whole grant/revoke flow.

### Changed

- **New app shell.** The three top-level tabs are gone. A signed-out visitor
  sees only the Google door with a small “Are you an admin?” disclosure; a
  signed-in member gets a sidebar of their groups, a groups dashboard, and one
  group at a time. Admin is a sidebar entry gated on the claim.
- **New visual system.** Replaced the navy hero, glass surfaces, and Inter with
  a neutral two-theme token set (Archivo, hairline borders, one blue accent).
  Light and dark are both authored, with a sidebar toggle and the system
  preference as the default; the theme is applied before first paint.
- Rewrote member-facing copy to drop explainer sentences that restated the
  control beside them. The default rubric now lives in one place
  (`DEFAULT_RUBRIC_CRITERIA`) instead of three diverging copies.
- Firestore Rules prove membership from the member's own membership document
  rather than a profile field, and treat a join code as an invite rather than a
  session: revoking a code stops new joins, while access ends by deactivating a
  membership.
- Dropped `NEXT_PUBLIC_FIREBASE_CAMPAIGN_ID`; a campaign is reached through the
  member's membership. Removed the demo/fixture roster from the client.

### Fixed

- The results route derived eligibility from the retired single-`committeeId`
  profile field, which would have undercounted members of any group other than
  their most recent one. It now reads the per-group membership.
- The sign-in button rendered as a disabled “Opening Google…” on first paint,
  before anyone clicked.

## 2026-08-13 — Required full-name onboarding and cleaner member copy

### Changed

- New Google users now receive a blank **Full name** field after sign-in. The
  app no longer copies the Google display name, and shared client/server
  validation requires first and last name parts before group enrollment.
- Removed production-facing environment and fixture language, including the
  Firebase status badge, demo-data footer note, and embedded design-direction
  comments. Campaign availability now uses direct member language such as “The
  evaluation has not started yet.”
- Simplified unauthorized-admin and unavailable-configuration messages so they
  explain the user action without exposing implementation details.

## 2026-08-13 — Google-only group roster and zero-cost route boundary

### Changed

- Switched access to **Continue with Google** only. Email/Password, anonymous
  sign-in, registration, and password copy were removed from the UI and product
  contract; Google is enabled in the live Firebase project.
- Reframed the join code as a free, campaign-scoped **group code** similar to a
  Microsoft Teams team code. Everyone entering one code joins the same roster;
  the code is not a password or admin credential.
- Added live/frozen roster language and an explicit roster preview/empty state.
  Opening a campaign freezes active group members into target snapshots with
  `rosterFrozenAt`, `rosterCommitteeId`, and `rosterVersion`.
- Documented trusted Next/Vercel API routes for onboarding, ballot submission,
  campaign state/freeze, and admin results. Firebase Spark and Vercel Hobby are
  the supported zero-cost baseline; billing remains disabled/no account and no
  Firebase Functions/Blaze deployment is required.
- Adapted the UI to the local Here reference’s Inter-led premium utility system:
  soft white elevated surfaces, 16–24px radii, compact uppercase labels, and a
  mobile-safe floating shell, recolored to ICpEP navy/electric blue. Added the
  official Google G asset and retained the standalone ICpEP logo only.
- Tightened Firestore Rules so browsers cannot read or enumerate join-code
  documents; the authenticated onboarding route is the member validation path.
- Pinned the Firebase Admin runtime to the Vercel-compatible 13.7 release after
  production smoke testing exposed an ESM loader conflict in 14.2.

### Documentation

- Rewrote `PRODUCT.md`, `DESIGN.md`, `README.md`, `docs/architecture.md`,
  `docs/mvp-product-spec.md`, `docs/firebase-setup.md`,
  `docs/admin-session-runbook.md`, `docs/accessibility-checklist.md`, and
  `docs/metrics-dictionary.md` around the group roster/freeze and Spark route
  contracts.

## 2026-08-13 — Native Next.js/Vercel and Firebase deployment contract

### Changed

- Documented the current frontend as native Next.js 16 App Router on Vercel
  project/domain `icpep-evaluation` / `icpep-evaluation.vercel.app`.
- Documented Firebase project `icpep-evaluation-2026` and its registered Web
  app as the backend/client configuration source.
- Set Email/Password Auth as the default provider. Google sign-in is optional
  and remains disabled unless `NEXT_PUBLIC_FIREBASE_GOOGLE_AUTH_ENABLED=true`
  and the provider/domain are enabled in Firebase Console.
- Recorded Cloud Firestore Standard `asia-southeast1` (Singapore) with delete
  protection, and callable Functions pinned to `asia-southeast1`. The first
  Functions deploy was correctly blocked because the project still needs Blaze.
- Added local `.env.local` and Vercel Development/Preview/Production variable
  workflows, plus the Firebase skills restore command
  `npx skills add firebase/agent-skills --agent=codex`.
- Synchronized architecture, setup, product, runbook, and Mermaid diagrams to
  the current Firebase Auth/Firestore/Functions plus Vercel frontend topology.
- Registered the Firebase Web app, enabled Email/Password, created Firestore
  Standard in Singapore with delete protection, deployed reviewed Rules and
  indexes, and seeded the draft `icpep-2026-evaluation` campaign with six
  placeholder members and the ten confirmed criteria.
- Created the Vercel project and verified the public production alias
  `https://icpep-evaluation.vercel.app` returns the Email/Password entry UI.
- Published the credential-checked source as the public GitHub repository
  `SeanixReal/icpep-evaluation` from a clean root history and connected it to
  the Vercel project for future `main` deployments.
- Kept the seeded campaign in `draft`: callable Functions and aggregate results
  are intentionally unavailable until the owner enables Blaze and redeploys.

Historical entries below retain the earlier Vinext/Cloudflare/D1 starter and
hosting-decision context; those entries are not current deployment guidance.

## 2026-08-12 — Mobile workbook and Firebase MVP completed

### Added

- Replaced the starter screen with the responsive glass spreadsheet workbook,
  six-member target rail, ten default-10 score rows, wheel-style 1–10 editor,
  member navigation, full-ballot review, acknowledgement, and submitted state.
- Added Google and Email/Password access screens, member join-code onboarding,
  trusted admin-claim gating, demo/live mode labels, and a table-oriented admin
  console for campaigns, committees, targets, rubric, and privacy-safe results.
- Added the standalone ICpEP logo and a 1200×630 social preview derived from it;
  the campaign header remains excluded.
- Added Firebase client helpers, strict Firestore Rules/indexes, an idempotent
  callable ballot finalizer, Functions package lock, and first-admin setup
  script.

### Verified

- Production build, lint, rendered HTML, and evaluation helper tests pass.
- The final mobile browser smoke covers score-wheel editing, member navigation,
  review acknowledgement, demo submission, admin controls, auth contrast, and
  the 44px touch-target floor.
- Desktop (1440px) and phone (390px) browser captures render without a runtime
  error overlay or page-level horizontal overflow; the smoke check found all
  six target tabs, ten score buttons, and the accessible 1–10 picker.
- Firestore Emulator parsed the Rules. A live Firebase project deployment still
  requires the operator's project configuration and credentials.

### Finish-review follow-up completed

- Independent Luna Max review approved the compact glass/spreadsheet visual
  direction and identified live-mode integration/privacy issues. The release now
  loads dynamic campaigns/targets/criteria and resumable drafts, persists every
  explicit default-10 cell with durable touched provenance, protects submitted
  state, operates real admin window controls, and obtains callable aggregates.
- Tightened finalization to require an active committee and active/unexpired
  join code, exact ten-item rubric, President/ExeCom targets, immutable campaign
  snapshot, committee-stable drafts, server-time open state, and idempotent
  deterministic ballot creation.
- Suppressed aggregate values and participation counts below `k=5`, including
  exact small `n`, denominator, started/submitted counts, and completion rate.
- Fixed mobile/control touch targets, auth and picker contrast, two-surface focus
  visibility, dialog focus trapping, schedule refresh, mobile form-first access,
  and soft glass depth.
- Added trusted seed tooling and synchronized Firebase setup, architecture,
  metrics, accessibility, runbook, and Mermaid data/onboarding/submission docs.
- Preserved valid saved scores while repairing legacy partial drafts, trigger
  default-grid persistence when scheduled campaigns become open, bind the UI to
  effective server-time state, surface admin data failures, and keep auth error
  copy non-enumerating.

## 2026-08-12 — Authoritative callable ballot submission

### Changed

- Production final submission is now required to use client helper
  `submitCampaignBallot`, invoking callable v2 `submitBallot` in the `functions`
  package. There is no direct client final-ballot Firestore write.
- `submitBallot` requires Firebase Auth (App Check recommended), validates every
  explicit target×criterion integer score from 1–10, re-checks committee/target
  eligibility and campaign open state using server time, and transactionally
  marks deterministic `campaigns/{campaignId}/ballots/{uid}` submitted.
- Firestore Rules remain essential for client draft/ownership reads and writes,
  but Rules alone are not claimed to validate an arbitrary nested final score
  map atomically. The trusted callable is authoritative for finalization.
- The trusted admin bootstrap remains `scripts/set-admin.mjs`; claim changes
  require a token refresh and must never be client self-service.

### Deployment note

The root Firebase CLI configuration must include the `functions` source. After
installing the Functions package and running emulator tests, deploy with
`firebase deploy --only firestore:rules,firestore:indexes,functions:submitBallot`.

## 2026-08-12 — Voter interaction pinned

### Changed

- Pinned a mobile-first, spreadsheet-like voter table: all campaign target
  members are visible in a horizontally scrollable/swipeable member strip.
- Pinned one member sheet per target with all ten rubric criteria as rows;
  swipe or explicit Next/Previous moves member-to-member.
- Pinned explicit default initialization of every criterion to integer **10**.
  The initialization policy/version/time and untouched-default state are
  reviewable; a value changed back to 10 remains an integer score but is not
  silently counted as untouched.
- Pinned a wheel-style numeric picker from 1 through 10, with native select or
  +/- fallback for keyboard, screen-reader, reduced-motion, and
  reduced-transparency contexts. All score values remain integers 1–10.
- Pinned a final review that shows every target/criterion value and clearly says
  all values started at 10 before the single confidential ballot submission;
  explicit review acknowledgement is required.
- Documented glassmorphism as a requested UI surface treatment with strong
  contrast and an opaque/reduced-transparency fallback. The fallback must retain
  the same controls and information.

### Documentation updated

- `PRODUCT.md`, `README.md`, `docs/mvp-product-spec.md`, `docs/architecture.md`,
  `docs/metrics-dictionary.md`, `docs/accessibility-checklist.md`,
  `docs/admin-session-runbook.md`, and `docs/firebase-setup.md` now describe
  the pinned interaction and its review/privacy implications.
- Mermaid source diagrams now show the member strip, per-member sheet, default
  10 initialization, score picker, target navigation, and final review.

## 2026-08-12 — Scope corrected to ICpEP member peer evaluation

### Changed

- Reframed the product from a course/faculty-style evaluation into a simple,
  mobile-first **ICpEP member peer-evaluation app** for fellow members,
  deliverables, and activities.
- Confirmed Google sign-in **or** Email/Password sign-in (simple minimum six
  characters) and retained class-code enrollment.
- Added committee-aware voting: each voter belongs to a committee and every
  eligible committee evaluates every listed target.
- Modelled organization people as campaign targets with role `president` or
  `execom`; targets are not courses or faculty.
- Confirmed one confidential ballot per voter per campaign, with progress saved
  target-by-target and final scores kept private.
- Added the supplied ten-criterion 1–10 numeric rubric as the default: meeting
  attendance; meeting presentation quality; discussion participation; respect
  for team opinions; deadlines for work/submissions; project execution/
  achievement contribution; report-writing contribution; leadership/initiative;
  creative approach; and project knowledge/understanding.
- Clarified that the supplied campaign header image was used only as an
  external color reference and intentionally excluded from the
  repository/product; it must not be presented as a site asset. The standalone
  `public/brand/icpeplogo.jpg` remains the binding identity asset.

### Documentation updated

- `PRODUCT.md`, `README.md`, and all `docs/*.md` now use member/committee/
  campaign terminology, mobile-first requirements, Google provider setup, the
  1–10 rubric, target/ballot privacy, and the corrected scope.
- Mermaid diagrams now include committee voters, president/execom targets,
  campaign target lists, one ballot per voter/campaign, target-by-target draft
  progress, and per-target/per-criterion 1–10 scores.

## 2026-08-12 — Product contract and Firebase target

### Added

- MVP product contract in [`PRODUCT.md`](PRODUCT.md), including the Impeccable
  product schema, ICpEP identity commitments, operating modes, accessibility,
  and open decisions.
- Detailed requirements and logical Firestore field contract in
  [`docs/mvp-product-spec.md`](docs/mvp-product-spec.md).
- Target trust boundaries, Demo/live behavior, role security, aggregate privacy,
  and hosting tradeoffs in [`docs/architecture.md`](docs/architecture.md).
- Firebase Console/CLI, Google and Email/Password Auth, Firestore, emulator,
  admin provisioning, and deployment guidance in [`docs/firebase-setup.md`](docs/firebase-setup.md).
- Metrics, accessibility, and admin campaign-operation documents plus Mermaid
  source diagrams under [`docs/`](docs/).

### Confirmed baseline limitations

- The repository began as a Vinext/Next React TypeScript starter with optional
  Cloudflare D1/Drizzle examples.
- Firebase client/Admin packages may be present, but Firebase initialization,
  rules/indexes, and `firebase.json` are not yet confirmed in the baseline.
  Live Firebase mode is therefore not ready for real member ballots until
  implementation and rules tests land.
- Existing starter tests verify the loading skeleton only; they do not prove
  provider login, committee eligibility, ballot confidentiality, campaign
  windows, score bounds, deduplication, or aggregate privacy.

### Open decisions

- Final hosting target (Cloudflare Sites/Worker versus Firebase Hosting).
- Custom claims versus a protected admin allowlist (or both).
- Email verification and Google-account linking behavior.
- Campaign reopen/correction policy, committee aggregation policy, approved
  anonymity threshold, and retention period.

## Unreleased implementation notes

Add an entry when Firebase client wiring, provider flows, rules, emulator tests,
admin provisioning, member/committee/campaign flows, or deployment config are
actually implemented and verified. Include command/test evidence and any
migration or rollback note; do not mark a target complete merely because its
docs exist.
