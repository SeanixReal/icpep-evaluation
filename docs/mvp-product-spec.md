# MVP Product Specification

**Status:** Frontend, Email/Password Auth, Firestore Rules/indexes, and a draft
campaign are deployed. Final submission/results still require the Firebase
Blaze upgrade, Functions deploy, and trusted admin provisioning.

**Date:** 2026-08-13
**Related:** [`PRODUCT.md`](../PRODUCT.md), [`architecture.md`](architecture.md)

**Deployment:** Native Next.js 16 App Router on Vercel project
`icpep-evaluation` (`icpep-evaluation.vercel.app`) with Firebase project
`icpep-evaluation-2026`. The project has one registered Firebase Web app;
Email/Password Auth is enabled by default, optional Google Auth is gated by
`NEXT_PUBLIC_FIREBASE_GOOGLE_AUTH_ENABLED`, Firestore Standard is
`asia-southeast1` (Singapore) with delete protection. Callable Functions are
pinned to `asia-southeast1` but their live deployment is pending a Blaze-plan
upgrade.

## 1. Scope

The MVP is a simple, mobile-first browser app for ICpEP member peer evaluation.
It evaluates fellow members, deliverables, and activities—not courses or
faculty. Firebase Authentication supports Email/Password by default and
optional Google sign-in when `NEXT_PUBLIC_FIREBASE_GOOGLE_AUTH_ENABLED=true`;
Cloud Firestore stores committee membership, campaigns, targets, criteria,
confidential ballots, progress, and privacy-preserving aggregates.

Each voter belongs to one committee. A campaign declares eligible committees
and a target list. Every eligible committee votes/evaluates every listed target.
There is one confidential ballot per voter per campaign; the ballot saves
target-by-target progress and finalizes once.

The MVP supports one ICpEP organization and a small administrator cohort. It
does not model billing, multi-tenant organizations, course/faculty evaluation,
or a general survey platform.

### 1.1 Functional requirements

| ID | Requirement | Acceptance signal |
| --- | --- | --- |
| FR-01 | Register/sign in with Email/Password by default, or optional Google. | Email/Password reaches the member profile with a simple password of at least six characters; Google is available only when the provider and `NEXT_PUBLIC_FIREBASE_GOOGLE_AUTH_ENABLED` are enabled. |
| FR-02 | Enroll with full name and class code. | Unknown/disabled/expired code cannot create an eligible member profile. |
| FR-03 | Assign one committee per voter. | The profile has a controlled committee membership used for campaign eligibility. |
| FR-04 | Seed and inspect organization targets. | Trusted operator seeds `president`/`execom` target snapshots; in-app admin verifies the locked roster before open. |
| FR-05 | Seed and inspect campaign criteria. | Trusted operator seeds the ten versioned 1–10 criteria; in-app admin verifies the locked rubric before open. |
| FR-06 | Manage campaign window. | Admin can schedule UTC start/end and manually open, pause, or close. |
| FR-07 | Evaluate every listed target. | An eligible committee voter sees all active targets in the campaign, not a random subset. |
| FR-08 | Save target-by-target progress. | Leaving/refreshing preserves the voter’s own draft and current target state. |
| FR-09 | One confidential ballot. | `campaignId + voterUid` is idempotent; a final ballot cannot be duplicated, edited, or read by another voter. |
| FR-10 | Score numeric rubric. | Every submitted target/criterion score is an integer from 1 through 10. |
| FR-11 | Aggregate results. | Admin sees target/criterion aggregates; committee breakdown is optional and threshold-suppressed. |
| FR-12 | Prevent self-promotion. | A client write cannot add/change admin role or claims. |
| FR-13 | Make mode visible. | Demo/Emulator/Live state is visible; fixtures never imply production persistence. |
| FR-14 | Render the pinned mobile interaction. | All targets are in a horizontal member strip; one member sheet shows all ten rows; swipe/Next moves members; final review states defaults started at 10. |

### 1.2 Default rubric

The default criteria are transcribed from the supplied spreadsheet/brief. Each
criterion uses the same inclusive numeric scale **1 (lowest) through 10
(highest)**. Criteria are versioned per campaign so a later wording change does
not reinterpret historical scores.

| Order | Criterion label |
| ---: | --- |
| 1 | Attendance of meetings |
| 2 | Quality of presentation for meetings |
| 3 | Active participation during discussions |
| 4 | Respect for team members' opinions |
| 5 | Ability to meet deadlines for work in progress & submissions |
| 6 | Contribution to project execution & achievement |
| 7 | Contribution to report writing |
| 8 | Leadership / initiative |
| 9 | Creative approach |
| 10 | Knowledge and understanding of project |

The spreadsheet itself is not present in the repository; verify labels against
the source before production and preserve the source/version in an admin audit
record.

### 1.3 Pinned voter interaction

The voter experience is deliberately a mobile-first, spreadsheet-like table,
not a long undifferentiated form:

1. **Member strip:** show every active target member in a horizontal strip that
   can scroll or swipe. The active member, role (`president`/`execom`), index,
   and completion state are visible. Swipe is a convenience; explicit
   Next/Previous controls and a reachable target list are required too.
2. **Member sheet:** selecting a member opens one sheet/table containing all ten
   criteria as rows. Keep the target identity visible while the voter scores
   that target.
3. **Explicit default-10 initialization:** when a sheet is first opened, each
   criterion receives integer score `10`. Store a default-initialization policy
   version and timestamp in draft metadata, and retain enough metadata to
   distinguish an untouched default from a value the voter changed back to 10.
   This is a deliberate initialization step, not an implicit rendering default.
4. **Score picker:** tapping a score opens a wheel-style numeric picker with
   exactly 1–10 integer values. A native `<select>` or +/- stepper is the
   equivalent fallback for keyboard, screen-reader, reduced-motion, or
   reduced-transparency contexts. No picker may permit decimals, blanks, or
   values outside 1–10.
5. **Member navigation:** swipe or Next/Previous moves to the next/previous
   target. Save progress before navigation and show completed/current/remaining
   state. A voter can return later while the campaign is open.
6. **Final review:** before one confidential submission, show a review table for
   every target and every criterion. State clearly that all values started at
   10, identify how many remain untouched defaults, and require an explicit
   acknowledgement. Final submission remains one idempotent ballot per voter/
   campaign.

The UI may use glassmorphism for the strip, sheet, and picker surfaces. Strong
text/focus contrast is mandatory, and an opaque/reduced-transparency fallback
must preserve the same information and controls when blur/transparency or
motion preferences make the glass treatment difficult to read.

### 1.4 Out of scope

- Course/faculty evaluations, grades, attendance systems, or teacher reviews.
- Social/phone/passwordless providers, except the default Email/Password
  provider and optional Google provider.
- Editing a final ballot, per-voter feedback, raw ballot downloads, identifying
  joins, free-text answers, or guaranteed offline submission.
- More than one ballot per voter/campaign, complex branching, billing, or
  multi-tenant organization administration.

## 2. Actors and permissions

Firestore Rules are the authority for client-mediated reads and draft writes;
trusted callable v2 `submitBallot` is the production finalization authority. UI
route guards and hidden buttons are not security controls.

| Capability | Anonymous | Member/voter (own UID) | Admin (trusted claim/allowlist) |
| --- | ---: | ---: | ---: |
| Read landing/sign-in | Yes | Yes | Yes |
| Create Email/Password (or optional Google) Auth identity | Yes (Auth only) | N/A | N/A |
| Validate class-code enrollment | Limited validation only | Own enrollment context | All codes |
| Read/update own profile | No | Own profile; controlled committee | Support access as policy allows |
| Read own committee/campaign eligibility | No | Own context | All campaign setup |
| Read active campaign targets/criteria | No | Yes when eligible/open | Yes |
| Create/update own ballot target progress | No | Yes, own UID/campaign, while open | No voter impersonation by default |
| Finalize own ballot | No | Once, while open | No direct voter impersonation |
| Read any ballot/raw score | No | No, including own final raw ballot after submit unless policy says otherwise | Trusted aggregation path only; not ordinary dashboard |
| Seed committees/codes/targets/campaigns/criteria | No | No | Trusted operator script/ADC; in-app admin reads setup |
| Read aggregate result view | No | No (unless future policy allows) | Yes, target/criterion and optional committee above `k` |
| Change admin role/claim | No | No | Trusted operator process only |

`role` and `committeeId` are controlled values. A registration form may collect
an enrollment code but cannot assign admin status or an arbitrary committee.

## 3. User stories and rules

### 3.1 Member registration and sign-in

1. A member selects **Use email and password** by default. **Continue with
   Google** is shown only when `NEXT_PUBLIC_FIREBASE_GOOGLE_AUTH_ENABLED=true`.
2. For Email/Password registration, the member enters full name, email, class
   code, and a password of at least six characters. No extra complexity
   checklist is shown for MVP.
3. The app validates the class code as active/not expired and maps it to the
   approved enrollment/committee context. A class code never grants admin
   access.
4. Firebase creates or signs in the Auth identity. The app creates/repairs
   `users/{uid}` with controlled role `member`, full name, and committee.
5. Google sign-in may return an existing Auth account. If the email matches an
   Email/Password account, follow the documented account-linking/recovery policy
   instead of silently creating a duplicate profile.
6. If Auth succeeds but profile/enrollment write fails, show a recoverable retry
   path and do not ask the member to create a second account.

### 3.2 Committee eligibility

- A member has exactly one active committee in the MVP (`committeeId`).
- A campaign stores eligible committee IDs. A member can read and ballot only
  when their committee is included and their enrollment/class code is valid.
- Every eligible committee sees every active target in the campaign. Committee
  membership controls eligibility and optional aggregate slicing; it does not
  change the target list or score scale.
- Changing a committee assignment after a ballot starts is an admin/audit action
  and must not expose or merge ballots unexpectedly.

### 3.3 Campaign targets and criteria

- Admins maintain organization people with role `president` or `execom`.
- A campaign snapshots the active target list and criteria version before open;
  edits after first ballot are blocked or create a new version.
- Each target has all ten active criteria. The voter sees every target in a
  horizontal member strip and opens one member sheet with criteria as rows.
  The target name/role stays visible while scoring.
- The campaign may describe a deliverable/activity context, but a target remains
  an organization person and result unit.

### 3.4 Campaign window

The effective state combines UTC schedule and manual override; manual close has
precedence. Writes re-evaluate state server-side/rules-side to prevent stale-tab
submissions.

| State | Voter behavior | Admin behavior |
| --- | --- | --- |
| Draft | No ballot access. | Edit target/criteria/committee setup. |
| Scheduled | Read-only waiting page. | Change schedule or open early. |
| Open | Read all targets; save progress; submit one ballot. | Monitor non-identifying counts; pause/close. |
| Paused | No new score writes; show paused state. | Reopen or close with reason. |
| Closed | No new writes; show closed message. | Inspect threshold-suppressed aggregates; reopen only by policy. |
| Archived | No voter access. | Retain aggregates per retention policy. |

Display local time with timezone label; store timestamps as Firestore server
timestamps/UTC. Browser clocks are display hints only.

### 3.5 Ballot progress and finalization

1. Eligible voter opens a campaign and receives the full target list in a
   horizontally scrollable/swipeable member strip.
2. The app creates/loads one ballot keyed by `campaignId + voterUid`.
3. Opening a member sheet explicitly initializes all ten criteria to integer
   score `10`. Draft metadata records the initialization policy/version and
   timestamp; untouched defaults are distinguishable from scores changed back
   to 10.
4. The member sheet displays all ten criteria as rows. Tapping a score opens a
   wheel-style picker with exactly integer values 1–10; native select or +/- is
   the accessible fallback.
5. Answers for one target are validated (criterion active, integer 1–10) and
   saved before swipe/Next navigation. Progress indicates completed/current/
   remaining members, and the voter can return later while open.
6. Final review shows every target and criterion value, clearly states that all
   values started at 10, identifies untouched defaults, and records explicit
   acknowledgement before submission.
7. Final submit requires every required target/criterion score and calls client
   helper `submitCampaignBallot`, which invokes callable v2 `submitBallot` in the
   `functions` package. The callable requires Auth (App Check recommended),
   validates every explicit target×criterion integer 1–10, re-checks
   campaign/open state and committee/target eligibility using server time, and
   transactionally marks deterministic `campaigns/{campaignId}/ballots/{uid}`
   submitted. A direct client Firestore final write is not sufficient.
8. After submission, the voter cannot update/delete the final ballot. A later
   correction requires an explicit admin policy and audit trail.

## 4. Logical data contract

The following names describe the contract, not a commitment to one exact
Firestore nesting shape. See [`diagrams/data-model.mmd`](diagrams/data-model.mmd).

### `users/{uid}`

| Field | Type | Rules |
| --- | --- | --- |
| `displayName` | string | Required, trimmed; not identity authority. |
| `email` | string | Display/support copy; Auth remains source of truth. |
| `role` | enum | `member` by default; `admin` trusted provisioning only. |
| `committeeId` | reference/string | Exactly one active committee in MVP; controlled assignment. |
| `joinCodeId` | reference/string | Enrollment link; controlled validation. |
| `authProvider` | enum | `google` or `password` (may be an array if linked). |
| `createdAt` / `updatedAt` | timestamp | Server timestamps. |

Never store `password`, OAuth tokens, or service credentials.

### `committees/{committeeId}`

Name, active flag, optional description, created/updated timestamps, and audit
actor. A committee is an eligibility unit and optional aggregate slice.

### `joinCodes/{joinCodeId}`

| Field | Type | Rules |
| --- | --- | --- |
| `label` | string | Human-readable enrollment label, not a course/faculty label. |
| document ID | normalized code | Bearer enrollment code used by direct lookup; never an admin credential. |
| `committeeId` | reference/string | Committee assigned by admin, not by voter. |
| `active` | boolean | Disabled codes reject new enrollment. |
| `expiresAt` | timestamp/null | Optional expiry. |
| `createdBy` / `createdAt` | UID/timestamp | Admin audit fields. |

The literal code is not a password or admin credential; do not put raw codes in
result exports.

### `campaigns/{campaignId}`

| Field | Type | Rules |
| --- | --- | --- |
| `title` / `description` | string | Member-facing campaign/context copy. |
| `status` | enum | `draft`, `scheduled`, `open`, `paused`, `closed`, `archived`. |
| `eligibleCommitteeIds` | string[] | Every listed committee evaluates every active target. |
| `targetIds` | string[] | Ordered IDs of active `president`/`execom` target snapshots. |
| `criterionIds` | string[] | Ordered IDs of exactly ten active criteria. |
| `expectedScoreKeys` | string[] | Exact ordered `targetId__criterionId` cells required by a draft/final ballot. |
| `rubricVersion` | integer | Immutable rubric snapshot/version after open. |
| `startsAt` / `endsAt` | timestamp | UTC schedule. |
| `manualOverride` | enum/null | `open`, `paused`, `closed`, or null. |
| `minRespondents` | integer | Default 5; aggregate suppression threshold. |
| `createdBy` / timestamps | UID/timestamp | Admin audit fields. |

### `campaigns/{campaignId}/criteria/{criterionId}`

Criterion label, prompt, order, active flag, `min: 1`, and `max: 10`.
The ten default labels are listed in section 1.2. Criteria edits after open are
blocked or versioned.

### `campaigns/{campaignId}/targets/{targetId}`

Snapshot display name, `president`/`execom` role, order, active flag, and
optional non-sensitive display metadata. Every eligible committee receives
every active target; no separate client-readable `people` collection is needed.

### `campaigns/{campaignId}/ballots/{voterUid}`

One confidential immutable final document per voter/campaign. Its document ID
is the protected voter UID; fields include `ownerUid`, committee snapshot,
`state: submitted`, complete nested `answers`, `rubricVersion`, exact
`scoreKeys`, durable `touchedScoreKeys`, review acknowledgement, and server
timestamps. Editable state lives separately at
`campaigns/{campaignId}/drafts/{voterUid}`. Client Rules deny every final-ballot
read and write; the trusted callable creates it transactionally.

### `campaigns/{campaignId}/drafts/{voterUid}`

One voter-owned draft document with a nested `answers` map
(`targetId -> criterionId -> integer 1..10`), `touchedScoreKeys`,
committee eligibility snapshot, updated timestamp, and rubric version. On first open, all ten scores are
explicitly persisted as integer `10`; `touchedScoreKeys` records which cells
the voter interacted with. Rules require voter UID ownership, active enrollment/
committee, open campaign, and exact rubric/version/provenance shape for draft
writes. Client validation rejects invalid score values for usability, while
callable v2 `submitBallot` is authoritative for complete nested-map membership
and every integer 1–10 score before finalization.

The final review must display every target/criterion score and state that values
started at 10 before the one-ballot submit. A score changed back to 10 remains
valid and stays in `touchedScoreKeys` so the review remains honest.

### Trusted `getCampaignResults` result

The admin-only callable computes, but does not expose or return raw ballot
rows. Its threshold-approved result is keyed by target + criterion and may
optionally include independently safe committee slices:

```text
targetId: string
criterionId: string
committeeId: string | null
respondentCount: number | null
scoreCount: number
mean: number | null
distribution: map<string, number> | null
suppressed: boolean
computedAt: timestamp
```

Never return UID, email, display name, raw score arrays, or free text in a
result. For a suppressed slice, do not return its exact small respondent count.
Optional materialized aggregate or audit collections are future trusted-server
work and are not required by the client MVP.

## 5. Privacy, abuse, and deduplication controls

- Keep ballot paths confidential; only the voter owns draft writes, and only a
  trusted aggregation path reads final raw scores.
- Enforce one final ballot with `(campaignId, voterUid)` as an idempotent key;
  retries must not duplicate a ballot or inflate aggregates.
- Require authenticated UID, active join-code enrollment, eligible committee,
  campaign/rubric provenance, and open window for every client draft write;
  require complete target/criterion membership and integer score 1–10 at the
  trusted finalization boundary.
- Suppress target/criterion and optional committee result when respondent count
  `< minRespondents` (`k=5` default). Do not reveal near-threshold hints.
- Do not expose raw scores, names, emails, UIDs, committee membership, or free
  text in ordinary admin result views or exports. A committee slice is optional,
  not a way to identify a small group.
- Enable email enumeration protection and avoid provider-specific account
  errors that reveal whether an email is registered.
- Rate-limit code validation, Auth attempts, and ballot submission at the
  available edge/server. Firestore Rules are authorization, not full abuse
  prevention.
- Define retention/deletion before production. Any correction/recompute is
  trusted, auditable, and cannot silently alter historical meaning.

## 6. Acceptance scenarios

1. A new member can choose Email/Password by default; it rejects a password
   shorter than six characters and does not show a complexity checklist. Google
   can be tested only when its provider and environment gate are enabled.
2. An invalid/disabled/expired class code cannot enroll a usable member or
   silently assign a committee.
3. A member has one committee; an eligible committee sees every active campaign
   target, while an ineligible committee cannot read or ballot.
4. Targets show role `president` or `execom`; the campaign is clearly peer
   evaluation, not course/faculty evaluation.
5. A voter sees all targets in a horizontal member strip, opens one member sheet
   with all ten criteria rows, and can move with swipe or Next/Previous.
6. Opening a sheet explicitly initializes all criteria to integer 10; metadata
   records policy/version/time and distinguishes untouched defaults from values
   changed back to 10.
7. A voter scores a target, leaves, returns, and resumes target-by-target draft
   progress with the same ballot.
8. Tapping a score opens a 1–10 wheel picker; native select or +/- fallback is
   keyboard/screen-reader usable and rejects non-integer/out-of-range values.
9. Final review lists every target/criterion value, states that every value
   began at 10, and requires acknowledgement before the confidential submit.
10. Scores outside integer 1–10, inactive criteria/targets, paused/closed
   campaigns, and stale-tab writes are rejected.
11. A voter retrying final submit cannot create a second ballot or double-count.
12. Another voter, target, or ordinary admin result query cannot read raw ballot
   data; only trusted aggregation can process it.
13. A normal member cannot write `role: "admin"`, alter another committee, or
   create an admin claim.
14. Target/criterion aggregate output is hidden at `n=4` and visible only at
   `n>=5`; optional committee output applies the same rule and contains no PII.
15. Campaign open/pause/close state and timestamps are visible, mobile-first,
   keyboard/screen-reader usable, and enforced at write time.
16. Demo/Emulator mode is clearly labelled, uses fixture accounts, and never
   calls live Firebase or accepts real member PII.

## 7. Open decisions before production

- Require email verification before a member can vote?
- Link Google to an existing Email/Password account with the same email, and
  what recovery UX is approved?
- Use custom claims, a protected `admins/{uid}` allowlist, or both?
- May an admin reopen a campaign or correct a submitted ballot? If yes, how is
  the correction audited and reflected in aggregates?
- Which committees are eligible per campaign and should committee aggregates be
  enabled by default?
- What anonymity threshold and ballot/aggregate retention period does ICpEP
  approve?
- Which Vercel preview environments, if any, may connect to production Firebase?
