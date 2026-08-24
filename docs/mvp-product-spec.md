# MVP Product Specification

**Date:** 2026-08-13
**Runtime:** Next.js/Vercel + Google-only Firebase Auth + Firestore Spark +
trusted Vercel API routes

## 1. Scope

The MVP is a phone-first ICpEP peer-evaluation workbook. Members join reusable
groups, while admins create events and group leaders select the event they are
evaluating. Opening freezes a confirmed roster into the unique event+group
campaign. Global officers use free-form titles; legacy internal role values are
not a title dropdown.

Billing, multi-tenant administration, free text, identifying joins, offline
submission, and multiple ballots per campaign are out of scope. Firebase Spark
and Vercel Hobby are the zero-cost baseline; no Functions/Blaze dependency is
accepted.

## 2. Functional requirements

| ID | Requirement | Acceptance signal |
| --- | --- | --- |
| FR-01 | Google-only access | Access page has one **Continue with Google** action; no email/password or anonymous UI. |
| FR-02 | Invite-link/group-code onboarding | A leader shares `/#join=CODE`; after Google auth the client consumes that fragment and pre-fills the join action, while manual code entry remains available. A user without a profile supplies a blank-by-default full name; shared validation requires first and last name parts, and `/api/groups/join` creates the private profile, the member's own membership, and the PII-free group member. A member may hold several groups. |
| FR-03 | Shared roster | People using one code appear together; member and admin surfaces show live roster or a useful empty state before open. |
| FR-04 | Freeze on open | State route opening a campaign snapshots active group members and eligible voter UIDs, stores freeze metadata, and prevents target edits for that campaign. A later joiner sees an explanation instead of a score sheet and cannot save or submit that run. |
| FR-05 | Position context | Each frozen person shows `member`, `president`, or `execom`; all frozen people are evaluated. |
| FR-06 | Campaign states | Draft/scheduled explain freeze-on-open; open accepts drafts; paused/closed reject writes with recovery copy. |
| FR-07 | Ten-row rubric | Every person has the supplied ten criteria, integer 1–10, explicit default 10. |
| FR-08 | Mobile workbook | Horizontal member rail + explicit Previous/Next; one sheet/table with all criteria rows and fixed score column. |
| FR-09 | Draft progress | Target-by-target draft saves while open and preserves touched/default provenance. |
| FR-10 | One confidential ballot | `/api/ballots/submit` validates complete map + acknowledgement and enforces `campaignId + uid` idempotency. |
| FR-11 | Aggregate privacy | Admin results routes suppress every score slice below `k=3` submitted ballots. The threshold counts distinct respondents, not evaluation targets; responses are never linked to names. |
| FR-12 | Cost boundary | No billing account, Blaze upgrade, or Functions runtime; server-only route credentials and Vercel Hobby quota note are documented. |
| FR-13 | Visual direction | Explicit Inter, Here-reference soft elevated surfaces, ICpEP navy/electric-blue hero, responsive safe-area shell, and logo-only identity treatment. |
| FR-14 | Reusable event evaluations | Admin creates events; leader selects one; deterministic group+event campaign keeps ballots and ratings separate while reusing roster, criteria, and invite code. |
| FR-15 | Roster confirmation | First open requires an explicit leader/admin confirmation recorded by role and timestamp without UID. |
| FR-16 | Global officer grading | Admin sees criterion and overall averages per event; the same Firebase UID contributes at most once across groups and results remain suppressed below `k=3`. |
| FR-17 | Rename | Leader/admin can rename a group; each signed-in member can rename their own full name for future frozen snapshots. |
| FR-18 | Privacy-limited analytics | PostHog receives fixed lifecycle event names and opaque UID only; no URLs, replay, UI text, identity text, codes, criteria, or score data. |
| FR-19 | Admin state and mobile operations | The live People directory lists active memberships only; removed memberships and restore actions live in Archive. Club-wide people reflow into a readable mobile hierarchy and can be reordered by pointer drag, touch, keyboard, or explicit up/down controls. |
| FR-20 | Event participation export | Admin can export one event-wide list of frozen voters who have not submitted, grouped by committee and marked not started, in progress, or removed. Group leaders have no export button; scores are never included. |

## 3. Default rubric

1. Attendance of meetings
2. Quality of presentation for meetings
3. Active participation during discussions
4. Respect for team members' opinions
5. Ability to meet deadlines for work in progress & submissions
6. Contribution to project execution & achievement
7. Contribution to report writing
8. Leadership / initiative
9. Creative approach
10. Knowledge and understanding of project

Each criterion uses an inline horizontal snapping number scroller with an
inclusive integer scale 1 (lowest) through 10 (highest). Only neighboring
numbers surround the centered value, while the current number remains visible.
Campaigns store rubric version and expected score keys.

## 4. Actors and permissions

| Capability | Anonymous | Member | Admin |
| --- | ---: | ---: | ---: |
| View access page | Yes | Yes | Yes |
| Continue with Google | Yes | Existing identity | Existing identity |
| Read own profile/group roster | No | Own active group | Approved groups |
| Onboard with group code | No | Own UID via route | No impersonation |
| Read frozen campaign targets | No | Eligible group/open campaign | Yes |
| Save own draft | No | Own UID while open and present in the frozen voter list | No voter impersonation or late-join ballot |
| Submit final ballot | No | Once via trusted route | No direct voter submit |
| Open/pause/close/freeze | No | No | Trusted admin route |
| Read aggregates | No | No | Threshold-approved only |

## 5. Campaign lifecycle

| State | Member behavior | Admin behavior |
| --- | --- | --- |
| Draft | See live group roster; no scoring | Confirm group, rubric, and code |
| Scheduled | Read-only waiting view; freeze explanation | Adjust schedule or open early |
| Open | Eligible frozen voters score every frozen person, save, and submit once; late joiners see why this run is unavailable | Monitor safe counts; pause/close |
| Paused | No new writes; drafts remain private | Reopen or close |
| Closed | No writes; results if threshold met | Inspect aggregates |
| Archived | No voter access | Retain per policy |

## 6. Route and data contract

See [`architecture.md`](architecture.md) for exact routes. Campaign fields include
`rosterCommitteeId`, `rosterFrozenAt`, and `rosterVersion`; group member records
include display name, position, active flag, join timestamp, and code ID but no
email. Server validates every score and never trusts browser state or clock.

## 7. Acceptance and test notes

- Rendered HTML contains Google-only access and omits Email/Password, register,
  and password copy.
- Source contains group-code labels, live/frozen roster states, open/pause/close
  controls, ten rubric labels, default-10 review, and API route documentation.
- Narrow viewport has no page-level horizontal overflow; rail/table remain
  keyboard and touch usable.
- Demo submission is visibly non-persistent. Live route errors name recovery.
