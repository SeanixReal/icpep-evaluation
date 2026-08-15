# Group Evaluation Admin Runbook

This runbook operates one campaign-scoped group invite link/code and its shared roster.
The facilitator owns the human communication; trusted Vercel routes own state,
authorization, and roster freezing.

## Before sharing the code

1. Confirm the Firebase project, Vercel project/domain, Google-only Auth, and
   Spark billing guardrail. Email/Password and anonymous auth must be disabled.
2. Confirm the server-only `FIREBASE_ADMIN_CREDENTIALS` secret and Vercel Hobby
   quota owner. Never paste it into a browser or ticket.
3. Seed/verify the campaign, ten rubric rows, eligible group, active code,
   schedule, timezone, and privacy threshold (`k=5`). Do not put the real code
   in docs or screenshots.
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
4. Record a roster review timestamp and operator ID without exporting email or
   raw profile data.

## Open and freeze

1. Call `POST /api/campaigns/<campaignId>/state` with
   `{ "state": "open" }` using a trusted admin bearer token.
2. Verify the response and campaign document include `rosterFrozenAt`,
   `rosterCommitteeId`, `rosterVersion`, frozen `targetIds`, and expected score
   keys. The target snapshot is now immutable for this campaign.
3. Announce the open window and expected completion time. Members should see
   the frozen roster and the same people in their horizontal rail.

## During the window

- Monitor only privacy-safe progress. Never read drafts, ballots, emails, UIDs,
  or a member-to-score mapping.
- `open` accepts draft writes and one final submission. `paused` blocks new
  writes while preserving drafts. Use `POST .../state` for both transitions.
- A scheduled tab may display a roster but cannot write until the server says
  open. A stale tab must receive a recoverable state message.

## Close and results

1. Call the state route with `{ "state": "closed" }` after the announced end.
2. Fetch `GET /api/campaigns/<campaignId>/results` with an admin bearer token.
3. Confirm aggregates are target/criterion only, groups/slices below `k=5` submitted ballots are
   suppressed, and no names, emails, UIDs, roster rows, or raw score arrays are
   present.
4. Store only approved aggregate exports under the retention policy. Do not
   export or screenshot the live roster.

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
