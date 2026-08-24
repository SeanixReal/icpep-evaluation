# Architecture and Runtime Boundaries

**Status:** Current Google-only, Spark-plan contract. **Date:** 2026-08-15

## 1. Deployment topology

| Component | Responsibility | Trust boundary |
| --- | --- | --- |
| Next.js 16 App Router on Vercel | Render mobile workbook and expose trusted route handlers. | Public client plus server route boundary |
| Firebase Web SDK | Google Auth, token acquisition, Rules-guarded reads, and draft writes. | Authenticated client; untrusted input |
| Firebase Authentication | Google-only identity. Email/Password and anonymous providers are disabled. | Identity authority |
| Cloud Firestore Standard (Singapore) | Private profiles, reusable groups, events, PII-free group members, event campaigns, frozen targets, drafts, ballots, and approved aggregates. | Data authority; Rules guard client access |
| Next/Vercel API routes | Verify Firebase ID tokens; onboard members; submit ballots; transition campaign state/freeze roster; return admin aggregates. | Privileged server boundary |
| Vercel Hobby + Firebase Spark | Zero-cost operational baseline. No billing account, Blaze upgrade, or Functions deploy. | Quotas/limits, not authorization |

The server-only `FIREBASE_ADMIN_CREDENTIALS` JSON string is available only to
route handlers. It is never a `NEXT_PUBLIC_*` value or browser bundle secret.
This Firebase service account is why the Firebase project shows a Vercel-facing
server identity with database access. Admin SDK calls bypass client Security
Rules, but still consume the same Firestore storage/read/write/transfer quotas;
Vercel Function usage is metered separately.

## 2. Route contracts

- `POST /api/groups/join` — bearer Firebase ID token; body `{joinCode, displayName?}`.
- `POST /api/groups` — bearer token; creates a group, its evaluation, and code.
  The creator becomes the group's leader (`committees/{groupId}.ownerUid`).
  Validates the Google user, active campaign-scoped code, and writes private
  profile + PII-free `committees/{groupId}/members/{uid}` entry.
- `POST /api/events` — admin-only; creates an active event.
- `POST /api/groups/[groupId]/events/[eventId]` — leader/admin; creates or
  selects the deterministic event+group campaign and points reusable codes and
  memberships at it. A live event must close before switching, and an archived
  campaign cannot be selected. The fixed-size campaign/group mutation commits
  transactionally; retryable BulkWriter fan-out then refreshes current-view
  hints for any roster size without consuming the transaction write ceiling.
  A valid source-campaign `endsAt` is inherited by a newly created event
  campaign only while it is still in the future; an expired deadline is not
  allowed to make the next event impossible to open.
- `POST /api/groups/[groupId]` — leader/admin rename; updates membership and
  code labels without rewriting frozen targets. The authoritative group name
  commits first, followed by idempotent BulkWriter label fan-out.
- `GET /api/groups/[groupId]/invite` — leader/admin; returns only the currently
  active, unexpired code so historical membership metadata is never reshared.
- `POST /api/profile` — self rename; updates the private profile and reusable
  roster copies, not already-frozen targets. The profile commits in a fixed-size
  transaction; bounded reads and BulkWriter update only existing roster copies.
- `POST /api/global-targets` — admin; adds an officer with a free-form title and
  optional verified Google identity link that stays admin-only.
- `POST /api/ballots/submit` — bearer token; body `{campaignId, committeeId,
  rubricVersion, reviewAcknowledged:true, answers, touchedScoreKeys}`. Rechecks
  group eligibility, frozen target/criterion snapshot, open state, integer 1–10
  values, the authoritative event closing date, and deterministic
  `campaignId + uid` idempotency.
- `POST /api/campaigns/[campaignId]/state` — that group's leader or an admin;
  body `{state: open|paused|closed, rosterConfirmed?, rosterMemberIds?}`. First
  opening requires a selected event and the exact member UID set displayed in
  the confirmation UI. The server re-reads and compares that set before it
  confirms the group still points to this campaign, then
  copies group members into campaign targets, records `rosterFrozenAt`,
  `rosterCommitteeId`, `rosterVersion`, and `eligibleVoterCount`, and locks the
  snapshot. Opening or resuming also rechecks the event document's closing date,
  so a stale copied campaign deadline cannot extend the response window.
- `GET /api/campaigns/[campaignId]/results` — that group's leader or an admin;
  returns threshold-suppressed target/criterion aggregates and anonymous
  submission progress only.
- `GET /api/events/[eventId]/results` — admin-only; pools global-officer rows,
  accepts only the earliest submitted ballot per Firebase UID for that event,
  and returns suppressed criterion and overall averages. Every criterion applies
  the threshold to its own respondent count even when group rubrics differ.

## 3. Domain model

- **Group code:** normalized, campaign-scoped join key; never a password or role.
- **Invite link:** `/#join=CODE`; the fragment is consumed client-side after
  Google authentication and is not included in HTTP requests or referrers.
  Manual code entry calls the same authenticated join route.
- **Ownership tally:** server-only `groupOwners/{uid}` counter used to enforce
  the per-leader group cap inside the same transaction that creates a group.
  The migration backfills it from authoritative `committees.ownerUid` values.
- **Group member:** PII-free display name + position (`member`, `president`, or
  `execom`) under a group subcollection. Email remains in private user profile.
- **Event:** admin-created evaluation context. Each group/event pair has one
  deterministic campaign; a closed event remains historical and immutable.
- **Campaign:** event identity, manual state, group eligibility, frozen target IDs,
  rubric version, expected score keys, frozen eligible-voter count and UID list,
  and privacy threshold. A member outside that list sees why the current run is
  unavailable before the client offers a score sheet. Its drafts and ballots remain the historical authority after the
  reusable group points at a later event.
  `eventId` is immutable from campaign creation so historical ballots cannot be
  reclassified into a different event aggregate.
- **Frozen target:** campaign snapshot of a group member. Edits after open create
  a new campaign/version; they do not reinterpret ballots.
- **Global officer identity:** a private linked UID is authoritative. Legacy
  name fallback deduplicates only one exact roster match; zero or multiple
  matches keep an independent officer target so attribution is deterministic.
- **Draft:** one private resumable score map per member/campaign.
- **Ballot:** one immutable confidential record keyed by campaign + Firebase UID.
- **Aggregate:** target/criterion mean/distribution with `k=3` suppression; no
  names, emails, UIDs, raw rows, or reversible roster join.
- **Event participation export:** administrators may download outstanding
  frozen voters across an event, with group and state only. It contains no
  scores; late joiners are excluded and removed voters are labeled. Before the
  event closes, an untouched eligible voter is “Not started”; afterwards the
  same event-scoped state is “Didn't answer,” with “Can still answer?” set to No.

## 4. Request/data flow

1. Browser initializes Firebase Web SDK from public config and shows Demo when
   config is incomplete.
2. A member may arrive through a leader's `/#join=CODE` link or select
   **Continue with Google** and enter a code manually. After authentication the
   browser submits the fragment-provided or typed code to `/api/groups/join`
   with the verified token. A new profile also requires a manually entered full
   name; the name is not copied from Google.
3. The member reads their PII-free group roster. Before open, the UI shows the
   live list or an actionable empty state and explains that open freezes it.
4. The group leader or an admin confirms the roster and opens via the state
   route. The request carries the exact displayed member IDs; the server
   re-reads the active list and rejects a stale confirmation. It then copies
   active group members to event campaign targets and sets the freeze metadata
   and eligible count atomically with the open state. Explicit open clears the open override and
   any future start while retaining `endsAt`; the state route rejects opening
   at/after that deadline, all non-archived lifecycle states resolve to closed.
   The state route, ballot route, event report, and Firestore Rules also consult
   the authoritative event deadline, so a failed campaign-copy fan-out cannot
   keep one group open or misreport its eligibility.
5. Eligible members load the frozen roster snapshot, score ten criteria per person,
   and save drafts through Rules-guarded writes while open.
6. Final review acknowledgement and complete scores go to `/api/ballots/submit`.
   The route validates server time and snapshot/version and writes once.
7. A group leader or admin calls the results route. The frozen eligible count
   and that campaign's drafts/ballots determine historical participation, not
   a membership's current campaign pointer; suppression is applied before score
   data crosses the trust boundary.
8. Event officer results deduplicate Firebase UID across groups and never return
   the private officer identity link.

## 5. Security and privacy

Rules require authenticated ownership, active group membership, campaign
eligibility, open state, rubric/snapshot shape, and no client-controlled admin
fields. Route handlers verify bearer tokens with Firebase Admin and validate all
body fields before writes. A group code never assigns an arbitrary group or
position. Join-code documents are not client-readable; only the authenticated
onboarding route resolves a submitted code. Do not log names, emails, UIDs,
tokens, raw scores, or group rosters.

## 6. Product analytics boundary

PostHog uses its US ingestion host through `instrumentation-client.ts`.
Autocapture, page URLs, page leave, exceptions, session recording, text, and
attributes are disabled. A global pre-send filter also removes browser URL,
path, host, referrer, and hash properties that the SDK normally adds to explicit
events. Explicit app events carry no custom properties. Firebase's opaque
UID is the only analytics identity; names, emails, group/event titles, invite
codes, criteria, scores, answers, and officer links are excluded.

## 7. Operating modes and cost guardrails

Local fixtures are deterministic and never write. Production uses Firebase
Spark and Vercel Hobby only and exposes no environment-status labels. Billing
remains disabled/no account; no `firebase deploy
--only functions` step exists. Monitor Firestore reads/writes and Vercel route
quotas before a real run. If quotas are insufficient, stop and obtain an
explicit billing/hosting decision rather than silently upgrading.

The Here reference visual system is documented in [`../DESIGN.md`](../DESIGN.md)
and is independent of the trust boundary.
