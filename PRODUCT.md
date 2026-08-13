# ICpEP Member Evaluation App — Product Definition
<!-- impeccable:product-schema 1 -->

**Status:** MVP target and shared product contract (living document)  
**Audience:** ICpEP members/voters, committee facilitators, and administrators  
**Last reviewed:** 2026-08-13

## Platform

web

## Stack

**Native Next.js 16 App Router + React + TypeScript on Vercel** is the frontend
runtime. The Vercel project/domain is `icpep-evaluation` /
`icpep-evaluation.vercel.app`. The backend is Firebase project
`icpep-evaluation-2026`: its registered Web app supplies public client config,
Email/Password Auth is enabled by default, Google Auth is optional and gated by
`NEXT_PUBLIC_FIREBASE_GOOGLE_AUTH_ENABLED`, Cloud Firestore Standard runs in
`asia-southeast1` (Singapore) with delete protection. Callable Functions are
pinned to that region but require a Blaze-plan upgrade before deployment. See
[`docs/architecture.md`](docs/architecture.md).

## Users

- **Anonymous visitor:** sees a simple mobile-first landing page and sign-in or
  registration entry points. No member roster, ballots, or results are readable.
- **ICpEP member/voter:** registers or signs in with Email/Password by default;
  optional Google sign-in is available only when the configured provider gate is
  enabled. The member enrolls with a class code, belongs to one committee, and
  casts one confidential ballot per campaign.
- **Target member:** an ICpEP person listed in a campaign as `president` or
  `execom`. Targets are people being evaluated, not courses or faculty.
- **Admin/facilitator:** a separately provisioned Firebase account with a
  trusted admin claim. Operates campaign windows, verifies seeded roster/rubric/
  enrollment setup, copies join codes, and sees privacy-safe aggregates. A
  trusted operator script creates pre-open setup in the MVP.

## Product Purpose

Give ICpEP members a fast, understandable way to evaluate fellow members,
deliverables, and activities from a phone, while giving authorized admins
controlled campaign windows and anonymous aggregate insight. The app replaces
paper/manual collection without exposing a voter's individual ballot.

## Positioning

The ICpEP Member Evaluation App is a focused peer-evaluation workspace for the
**Institute of Computer Engineers of the Philippines (ICpEP)** community. It is
a class-code-enrolled, committee-aware campaign tool for evaluating listed
members/deliverables/activities. It is not a course evaluation, faculty review,
grading system, public survey marketplace, or social network.

## Operating Context

- **Mobile-first is mandatory.** Voters commonly use phones, intermittent
  connectivity, and shared devices. The core flow is a simple spreadsheet-like
  table: all target members remain visible in a horizontally scrollable/swipeable
  member strip, and one member sheet shows all ten criteria as rows.
- A voter belongs to one committee. Every eligible committee votes on every
  target listed in the campaign; committee-level results are optional and must
  clear the privacy threshold.
- A campaign has a controlled open window plus schedule/manual open, pause, and
  close. All timestamps are stored in UTC and displayed with an explicit local
  timezone.
- Firebase live mode is intended for production. A clearly labelled Demo or
  Emulator mode may use deterministic fixtures only; it must not accept real
  PII or imply durable live writes.
- The MVP assumes one organization, one final ballot per voter per campaign,
  ten default criteria, and small admin cohort. Multi-tenant billing and
  general-purpose survey branching are out of scope.

## Capabilities and Constraints

### Required capabilities

1. Register with full name, Email/Password identity (or optional Google), class
   code, and (for Email/Password) a simple password with a minimum of six
   characters. The class code is validated before the member is enrolled.
2. Record each voter's committee membership. A campaign declares eligible
   committees and every eligible committee evaluates the listed targets.
3. Let trusted operators seed committees, join codes, target roles
   (`president`/`execom`), campaigns, criteria, and schedules; let in-app admins
   inspect that setup, copy join codes, operate open/pause/close controls, and
   read privacy-safe results.
4. Use the supplied default 1–10 numeric rubric criteria:
   - Attendance of meetings
   - Quality of presentation for meetings
   - Active participation during discussions
   - Respect for team members' opinions
   - Ability to meet deadlines for work in progress & submissions
   - Contribution to project execution & achievement
   - Contribution to report writing
   - Leadership / initiative
   - Creative approach
   - Knowledge and understanding of project
5. Let a voter move target-by-target through the member strip, save a draft
   after each member sheet, and submit one confidential ballot per campaign.
   Each score is an integer from 1 through 10 for a target/criterion pair.
   Every score starts explicitly at 10; tapping a score opens a wheel-style
   1–10 picker, and the final review states which values remained at the default.
6. Enforce voter ownership, committee eligibility, campaign window, score
   bounds, target membership, and final-ballot immutability in Firestore Rules
   for client-mediated requests and explicitly authorized trusted code (the
   production `submitBallot` callable). Client-only guards are not security.
7. Show admins aggregate results by target and criterion, with optional
   committee breakdown only when the privacy threshold is met. Never expose
   names, emails, UIDs, or raw ballot rows in result views.

### Constraints and tradeoffs

- Email/Password is the default identity provider; optional Google sign-in is
  controlled by `NEXT_PUBLIC_FIREBASE_GOOGLE_AUTH_ENABLED`. Passwords are
  handled only by Firebase Auth; never store plaintext passwords or Auth tokens
  in Firestore or local storage.
- A class code links a member to an eligible enrollment/committee context; it
  is not a password, ballot credential, or admin credential. Enumeration and
  reuse need separate controls.
- An admin role cannot be set by a registration form or client-writable profile.
  Claims/allowlist entries are provisioned by a trusted operator.
- Browser Auth persistence defaults to local in the Firebase Web SDK. Shared
  devices should offer session persistence and a prominent sign-out action.
- Scores are intentionally numeric 1–10. Criteria labels/order are versioned so
  later edits do not change historical meaning.
- Default-10 initialization is explicit and reviewable, not a hidden shortcut:
  the draft records its initialization version/time, the UI identifies untouched
  defaults, and final review asks the voter to acknowledge that values started
  at 10 before submission. Defaults remain editable integer scores from 1–10.
- The voter UI uses the requested glassmorphism treatment only as a surface
  treatment. Strong text/focus contrast and a reduced-transparency/opaque
  fallback are mandatory for readability, zoom, and motion preferences.
- A successful Auth signup followed by failed enrollment/profile creation needs
  a retry or repair path. Ballot writes use an idempotent `campaignId + uid`
  key to prevent duplicate final ballots.
- Aggregates are suppressed below `k=5` by default; the owner may raise `k`
  after privacy review. Free-text comments are out of scope for MVP.

## Voter Interaction Contract

- **Member strip:** show every campaign target member in a horizontally
  scrollable/swipeable strip. The strip must expose the active member, position,
  and completion state; swipe is an enhancement, not the only navigation path.
- **Member sheet:** selecting one member opens a sheet/table with all ten rubric
  criteria as rows. The sheet keeps the target name/role visible and shows the
  1–10 score for each row.
- **Default values:** when a voter starts a target, every criterion is
  initialized explicitly to integer `10`. The initialization policy/version and
  timestamp are reviewable in draft state; untouched defaults are distinguishable
  from values the voter changed back to 10.
- **Picker:** tapping a score opens a wheel-style numeric picker from 1 through
  10. A native select or +/- control is an equivalent fallback for keyboard,
  screen-reader, reduced-motion, or reduced-transparency contexts.
- **Navigation:** swipe or an explicit Next/Previous control moves member to
  member. Progress is saved target-by-target and can be resumed later while the
  campaign is open.
- **Final review:** before the single confidential submit, show every target,
  each criterion score, and a clear statement that all values started at 10.
  Require an explicit review acknowledgement; do not silently submit a sheet
  whose defaults the voter has not seen.
- **Surface:** glassmorphism may be used for the strip/sheet/picker surfaces,
  but content must retain strong contrast and switch to an opaque fallback when
  transparency, blur, motion, or contrast settings make it harder to read.

### Non-goals for MVP

- Course/faculty evaluations, grades, attendance tracking, or teacher reviews.
- Public account discovery, social/phone/passwordless login, or organization
  SSO beyond Google and Email/Password.
- Per-voter feedback, raw ballot exports, identifying joins, or free-text
  responses.
- Multiple ballots per campaign, guaranteed offline submission, billing, or
  multi-tenant organization administration.

## Brand Commitments

- The product identifies the **Institute of Computer Engineers of the
  Philippines (ICpEP)** and uses that exact club identity in user-facing copy.
- The standalone logo [icpeplogo.jpg](public/brand/icpeplogo.jpg) is the binding
  supplied identity asset. Preserve its proportions and do not invent a
  replacement mark or tagline.
- A supplied campaign header image was used **only as an external color
  reference** and is intentionally excluded from the repository/product. It
  must not be rendered, embedded, or presented as a site asset. It is evidence
  for dark navy, electric blue, and graphite commitments, not a page header or
  logo; do not recreate or ship it as UI.
- Product work should honor those color commitments while deferring exact
  tokens, contrast variants, and component treatments to the approved design
  implementation. This document does not prescribe a visual recipe.
- Brand treatment must remain legible and respectful on narrow mobile screens,
  keyboard focus states, high contrast, and zoomed views.

## Evidence on Hand

- Confirmed product brief: member peer evaluation of fellow members,
  deliverables, and activities; class-code enrollment; committee voters; listed
  targets with role `president` or `execom`; one confidential ballot per voter
  per campaign; target-by-target saved progress; admin window/roster/criteria/
  code/result controls.
- Supplied spreadsheet rubric: the ten criteria listed above, each scored on a
  1–10 numeric scale. The spreadsheet file is not present in this repository;
  the labels are transcribed from the confirmed brief and should be checked
  against the source before production.
- Current deployment: native Next.js 16 App Router on Vercel project
  `icpep-evaluation` (`icpep-evaluation.vercel.app`), with Firebase project
  `icpep-evaluation-2026`, its registered Web app, Email/Password Auth,
  Firestore Standard `asia-southeast1` with delete protection, and callable
  Functions source pinned to `asia-southeast1` (deployment pending Blaze).
- Supplied identity asset: standalone
  [`public/brand/icpeplogo.jpg`](public/brand/icpeplogo.jpg) (binding logo).
  A separate supplied campaign header image was used only as an external color
  reference and intentionally excluded from the repository/product.
- Firebase concepts used: Email/Password Auth by default, optional Google Auth
  gated by `NEXT_PUBLIC_FIREBASE_GOOGLE_AUTH_ENABLED`, Firestore Rules with
  `request.auth`, trusted custom claims/allowlists, server timestamps, emulator
  testing, and aggregate queries.
- The final anonymity threshold, retention period, email verification, committee
  naming, and reopen/correction policy remain open product decisions.

## Product Principles

1. **Fast member flow:** mobile-first, one target at a time, clear progress, and
   no unnecessary fields or visual complexity.
2. **Peer context:** the product evaluates listed ICpEP members, deliverables,
   and activities—not courses or faculty.
3. **Confidential by design:** a voter can trust that an individual ballot is
   not shown to another voter, target, or ordinary admin result view.
4. **Explicit campaign state:** scheduled, open, paused, closed, and archived
   states are visible and enforced at write time, including stale-tab attempts.
5. **Least privilege:** Auth identity, Firestore Rules, committee eligibility,
   and trusted admin provisioning each have clear boundaries.
6. **Anonymous insight:** aggregate by target/criterion and optionally committee
   only when enough voters contribute; never turn a result into an identity tool.
7. **Honest modes:** Demo, Emulator, and Live Firebase states are distinguishable;
   fixtures are never presented as saved production ballots.
8. **Operational traceability:** campaign controls, role changes, and repairs
   are auditable without exposing ballot contents.
9. **Accessible by default:** the flow works with keyboard, touch, assistive
   technology, zoom, reduced motion, and understandable error recovery.

## Accessibility & Inclusion

- Meet WCAG 2.2 AA intent for the MVP, subject to an accessibility review.
- Mobile-first layout must support narrow widths, orientation changes, text
  zoom/reflow, touch targets, and one-handed target-by-target completion.
- Every input/control has a programmatic label, visible focus, keyboard
  operation, and associated error/help message; never rely on color alone.
- Use logical headings/landmarks and a skip link. Announce campaign-state,
  save-progress, validation, and submission changes appropriately.
- The 1–10 rubric must be usable by keyboard and screen readers; expose the
  scale endpoints and selected value in text, not only colored stars/tiles.
- Write plain, respectful copy; avoid exposing a voter's committee, identity,
  or ballot in URLs, logs, toasts, screenshots, or exports.
- Offer clear sign-out for shared devices and explain whether the session is
  remembered on the current device.
- Test Demo, Emulator, and Live error states with keyboard-only navigation,
  screen reader, high contrast, reduced motion, and narrow mobile viewport.

## Open decisions

- Require email verification before a member can vote?
- Allow linking a Google account to an existing Email/Password account with the
  same email, and what recovery flow should be shown?
- Use custom claims, a protected `admins/{uid}` allowlist, or both?
- May an admin reopen a closed campaign or correct a submitted ballot?
- Is committee-level aggregation enabled by default, and what threshold does
  ICpEP approve for small committees?
- What retention/deletion policy applies to confidential ballots and aggregates?
- Which Vercel preview environments, if any, may connect to production Firebase?

## Source of truth

Detailed requirements and field contract live in
[`docs/mvp-product-spec.md`](docs/mvp-product-spec.md). Runtime/security
decisions are in [`docs/architecture.md`](docs/architecture.md), Firebase
provider setup is in [`docs/firebase-setup.md`](docs/firebase-setup.md), and
changes belong in [`CHANGELOG.md`](CHANGELOG.md).
