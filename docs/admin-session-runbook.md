# Group Evaluation Admin Runbook

This runbook operates reusable groups across admin-created event evaluations.
The facilitator owns the human communication; trusted Vercel routes own state,
authorization, and roster freezing.

## Before sharing the code

1. Confirm the Firebase project, Vercel project/domain, Google-only Auth, and
   Spark billing guardrail. Email/Password and anonymous auth must be disabled.
2. Confirm the server-only `FIREBASE_ADMIN_CREDENTIALS` secret and Vercel Hobby
   quota owner. Never paste it into a browser or ticket.
3. Create the event in Admin Console, verify the reusable group's ten rubric
   rows and active code, then have its leader select the event. Do not put the
   real code in docs or screenshots.
4. Open the member-facing preview and verify the empty/live roster state. The
   group code is a free Teams-like join key, not a password or admin credential.
   Prefer the leader/admin **Copy invite link** action; manual code entry is the
   fallback. The `#join=` fragment is not sent with page requests.

## Roster check before open

1. Share the code through the approved private channel.
2. Watch the live roster as members complete Google onboarding. Confirm display
   names and positions (`member`, `president`, `execom`) are correct and there
   are no unexpected people.
3. Keep the campaign in draft/scheduled while correcting membership. The UI
   must tell members that opening freezes this list.
4. The leader/admin must check the explicit roster-complete confirmation. The
   client sends the exact displayed member IDs; the route records confirmation
   role and timestamp without storing the confirmer UID. If the roster changed,
   the request fails and the refreshed list must be reviewed again.

## Open and freeze

1. Call `POST /api/campaigns/<campaignId>/state` with
   `{ "state": "open", "rosterConfirmed": true, "rosterMemberIds": ["<uid>"] }`
   using a trusted bearer token. Include every active member UID exactly once;
   the app UI constructs this list from the roster being confirmed.
2. Verify the response and campaign document include `rosterFrozenAt`,
   `rosterCommitteeId`, `rosterVersion`, frozen `targetIds`, and expected score
   keys, `eligibleVoterCount`, and `eventId`. The target snapshot is now
   immutable for this event.
3. Announce the open window and expected completion time. Members should see
   the frozen roster and the same people in their horizontal rail.

## During the window

- Monitor only privacy-safe progress. Never read drafts, ballots, emails, UIDs,
  or a member-to-score mapping.
- `open` accepts draft writes and one final submission. `paused` blocks new
  writes while preserving drafts. Use `POST .../state` for both transitions.
- A scheduled tab may display a roster but cannot write until the server says
  open. A stale tab for an event the group has switched away from must receive
  a recoverable reload message and cannot reopen that superseded campaign.

## Close and results

1. Call the state route with `{ "state": "closed" }` after the announced end.
2. Fetch group results from `GET /api/campaigns/<campaignId>/results`. For club-
   wide officers, select the event in Admin Console or fetch
   `GET /api/events/<eventId>/results`.
3. Confirm aggregates are target/criterion only, groups/slices below `k=3` submitted ballots are
   suppressed. Event officer results count one ballot per Firebase UID across
   groups, suppress every criterion independently by its own respondent count,
   and return no email, UID, roster row, or raw score array.
   A reusable group switching to another event must not remove this campaign's
   history; participation comes from its frozen eligible count, drafts, and
   ballots rather than the group's current campaign pointer.
4. Store only approved aggregate exports and the admin-only event participation
   chase export under the retention policy. Do not export or screenshot a live
   group roster.
5. In the event participation chase export, “Not started” means the response
   window is still open. After the event deadline, an untouched eligible voter
   becomes “Didn't answer” and “Can still answer?” is No. If an export disagrees
   with that event deadline, stop using it and treat the discrepancy as an
   enforcement incident.

## Incident recovery

- **Unexpected member before open:** disable/expire the code, remove the active
  membership through the trusted operator path, document the audit event, and
  recheck the roster.
- **Unexpected member after open:** do not mutate the frozen campaign. Pause,
  preserve the snapshot, and create a new campaign/version after policy review.
- **Route failure:** keep the campaign closed/paused, inspect Vercel route logs
  without tokens/PII, and retry idempotently. Do not fall back to a direct ballot
  write or Firebase Functions.
- **Quota warning:** stop collection and request an explicit paid-plan decision;
  billing remains disabled by default.
