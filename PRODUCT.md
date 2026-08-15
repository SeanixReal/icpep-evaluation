# ICpEP Member Evaluation App — Product Definition

<!-- impeccable:product-schema 1 -->

**Status:** MVP target and shared product contract (living document)  
**Last reviewed:** 2026-08-15

## Platform and cost

Native Next.js 16 App Router + React + TypeScript runs on Vercel project
`icpep-evaluation`. Firebase project `icpep-evaluation-2026` supplies Google
Authentication and Cloud Firestore Standard in `asia-southeast1`. The supported
baseline is Firebase Spark with billing disabled/no account. Trusted Next/Vercel
API routes use a server-only Admin SDK credential to perform privileged work;
Vercel Hobby quotas apply. Firebase Functions and Blaze are historical options,
not current requirements.

## Users and purpose

- **Anonymous visitor:** sees the access page and no roster, ballot, or result.
- **Member:** signs in with Google, joins one or more groups with group codes,
  sees each group's roster, and submits one confidential ballot per group
  evaluation while it is open.
- **Target member:** a person in the frozen roster with position `member`,
  `president`, or `execom`. Positions provide context; every roster person is a
  peer-evaluation target.
- **Club-wide person:** an officer in `globalTargets` who is evaluated by every
  group. Facilitators manage this list once; open appends it to each roster.
- **Group leader:** the member who created a group, recorded as
  `committees/{groupId}.ownerUid`. They share that group's invite link or code, watch the
  roster fill, and open/pause/close that group's evaluation themselves. Their
  authority covers their own groups only.
- **Facilitator/admin:** trusted account with the same powers over every group,
  plus the club-wide roster and privacy-safe aggregates.

The product replaces paper/manual collection with a fast phone-first workbook.
It is not a course/faculty evaluation, grading system, public survey, or social
network.

## Group-code and roster contract

1. Access starts with **Continue with Google**. Email/password, anonymous auth,
   and an in-app registration form are not supported.
2. A leader normally shares a client-side invite link in the form
   `/#join=CODE`. Its fragment is not sent in HTTP requests or referrers. After
   Google auth, the join dialog uses that code automatically; manual code entry
   remains available. A member without a profile also enters a full name. The
   name field starts blank instead of copying the Google display
   name, and shared client/server validation requires first and last name parts.
   The trusted `POST /api/groups/join` route validates the bearer token and
   active code, writes the private profile on the first join, and adds both
   `users/{uid}/memberships/{groupId}` and a PII-free entry to
   `committees/{groupId}/members/{uid}`. The route is repeatable: joining
   another code adds a membership without disturbing existing ones.
3. A group code is a free join key, like a Microsoft Teams team code. Everyone
   entering it joins the same roster. It is not a password, ballot credential,
   or admin credential; codes are scoped to a campaign and can expire.
   `users/{uid}/memberships` is the authoritative list of a member's groups;
   eligibility is never derived from a single field on the profile.
4. Before open, members and admins see the roster/empty state so they know who
   will be evaluated. Member-facing copy says the evaluation has not started
   and that the roster can still be reviewed.
5. `POST /api/campaigns/[campaignId]/state` with `state: open` copies active
   group members into campaign targets, appends every active `globalTargets`
   person whose name is not already on the roster, freezes `rosterFrozenAt`,
   records `rosterCommitteeId` and `rosterVersion`, and locks target
   IDs/positions for that campaign. Pause stops writes without changing the
   snapshot. Editing the club-wide list never alters an already-frozen roster.
6. `POST /api/groups` lets any signed-in member create a group together with
   its evaluation, the ten criteria, and its join code. The creator becomes the
   group's leader and is joined to it. A group owns exactly one evaluation and
   shares its document ID with it. One account may lead at most twelve groups.
7. `POST /api/campaigns/[campaignId]/state` and
   `GET /api/campaigns/[campaignId]/results` accept the group's leader as well
   as an admin claim; every other route keeps its existing boundary. A leader
   never gains access to another group.

## Campaign and ballot contract

- Campaign states are `draft`, `scheduled`, `open`, `paused`, `closed`, and
  `archived`. Store UTC; display Asia/Manila with an explicit timezone.
- An explicit open can supersede a future start, but never a configured end.
  The browser and Firestore Rules both stop scoring at that deadline.
- Every open eligible member evaluates every frozen target. The horizontal
  member rail is an enhancement; explicit navigation remains available.
- The default rubric has ten supplied criteria, each an integer 1–10 score:
  attendance; meeting presentation quality; discussion participation; respect
  for opinions; deadlines; project execution/achievement; report writing;
  leadership/initiative; creative approach; project knowledge/understanding.
- A member sheet has criteria as rows and a fixed score column. Every cell is
  explicitly initialized to 10. A wheel or accessible native select/stepper
  accepts only 1–10. Touched provenance distinguishes an untouched default from
  a value changed back to 10.
- Drafts save target by target while open. Final review shows every frozen
  target/criterion value, says all values began at 10, and requires an explicit
  acknowledgement.
- `POST /api/ballots/submit` verifies Firebase Auth, group/campaign eligibility,
  rubric version, complete score map, open state, and
  `reviewAcknowledged: true`; `campaignId + uid` is the immutable idempotency
  key.
- `GET /api/campaigns/[campaignId]/results` returns aggregate target/criterion
  metrics only. Suppress population and committee/group slices below `k=5`.
  This means five distinct members must submit ballots; it does not mean five
  people must appear in the roster being evaluated. Groups with fewer than five
  eligible respondents can run and submit, but their score aggregates remain
  hidden under the current privacy policy. A
  separate `progress` block returns eligible/started/submitted counts
  unsuppressed, because a leader must know whether the group has finished
  before closing; it carries no score and never names a respondent.

## Security and privacy boundaries

Firestore Rules guard authenticated ownership, group eligibility, and drafts.
Trusted routes verify ID tokens and perform privileged writes with the server
credential. The client cannot choose a group, position, role, or admin claim.
Never expose email, UID, raw ballot rows, or a reversible voter-to-score join in
the admin console. Do not log tokens, names, group membership, or raw scores.

## Design commitments

A quiet, dense workspace rather than a marketing shell. A persistent sidebar
lists the member's groups; the main column shows one group at a time. Admin is
a sidebar entry gated on the claim, never a top-level tab, and never visible to
a signed-out visitor. Light and dark are both authored from one token set, with
a control in the sidebar and the system preference as the default. One
typeface (Archivo), neutral surfaces, a single blue accent for actions and
current state, hairline borders instead of shadows and glass, tables as the
primary content. The supplied standalone logo is binding; the campaign header
reference is excluded. Copy is short and plain: no explainer sentence that
restates the control next to it. Details in `DESIGN.md`.

## Accessibility

Target WCAG 2.2 AA intent: semantic headings/landmarks, visible focus, 44px
touch controls, keyboard/screen-reader picker fallback, readable score endpoints,
200% zoom/reflow, reduced motion/transparency support, explicit empty/error/
paused/scheduled states, and plain non-enumerating copy.

## Source of truth

Detailed field and acceptance contracts live in
[`docs/mvp-product-spec.md`](docs/mvp-product-spec.md). Runtime/trust decisions
are in [`docs/architecture.md`](docs/architecture.md), Firebase/Spark setup in
[`docs/firebase-setup.md`](docs/firebase-setup.md), operation in
[`docs/admin-session-runbook.md`](docs/admin-session-runbook.md), and changes in
[`CHANGELOG.md`](CHANGELOG.md).
