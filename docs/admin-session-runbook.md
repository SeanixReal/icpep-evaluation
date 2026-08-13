# Admin Campaign Runbook

Use this runbook for a committee facilitator or administrator operating one
ICpEP member peer-evaluation campaign. It assumes live Firebase mode and a
deployed ruleset. Demo and emulator runs must be labelled and must not contain
real member PII.

## Roles and escalation

- **Facilitator:** confirms committee/target roster and class code, opens/
  pauses/closes the campaign, and watches non-identifying counts.
- **Admin:** verifies criteria/codes/schedules and member targets seeded by the
  trusted operator, operates open/pause/close, and reviews aggregate output.
- **Trusted operator:** provisions/revokes admin claims or allowlist entries and
  handles rules/deployment incidents. Facilitators must not self-promote.

Record every state change with actor UID, UTC timestamp, campaign ID, new state,
and a short reason. Never put passwords, service-account keys, or raw member
scores/ballots in an operational note.

## Before opening (T-30 to T-5 minutes)

1. Confirm Firebase project `icpep-evaluation-2026`, Vercel project/domain
   `icpep-evaluation` / `icpep-evaluation.vercel.app`, and that the UI says
   **Live** (or explicitly **Emulator/Demo** for a rehearsal).
2. Confirm the registered Firebase Web app values are present in the active
   Vercel environment, Email/Password is enabled, Google is disabled unless
   `NEXT_PUBLIC_FIREBASE_GOOGLE_AUTH_ENABLED=true` was explicitly approved,
   Firestore Standard `asia-southeast1` has delete protection enabled, and
   callable Functions are deployed to `asia-southeast1` after the required
   Blaze-plan upgrade. Keep campaigns in draft until this passes.
3. Confirm the campaign title/context, class-code assignment, eligible
   committees, target roster/roles, ten criterion labels/order/version, integer
   scale 1–10, and approved anonymity threshold (`k=5` default).
4. Confirm class code is active, not expired, and shared through the approved
   private channel. A code is eligibility, not an admin secret.
5. Check schedule timestamps in UTC and local display timezone. Resolve daylight
   saving/timezone ambiguity before opening.
6. Verify the admin account still has its trusted claim/allowlist access. Refresh
   the Auth token after any role change.
7. Run a non-PII smoke test using a fixture account or emulator. Verify:
   registration -> sign-in -> committee enrollment -> all-target member strip ->
   member sheet with ten criteria -> explicit default-10 initialization ->
   score picker 1–10 -> target progress save -> client helper
   `submitCampaignBallot` invoking callable v2 `submitBallot` -> server
   validation -> close rejection.
8. Confirm no raw-ballot export or identifying dashboard is enabled.

## Open a campaign

1. Re-check that the class code, eligible committees, target members/roles, and
   ten criteria are final; target/criteria edits after first ballot should be
   blocked or versioned.
2. Set the schedule or choose **Open now**. Record the reason and expected end
   time. Manual close must take precedence over a stale schedule.
3. Confirm the UI shows **Open** and that a fixture voter can see every target
   in the horizontal member strip, open one sheet with ten rows, see all scores
   initialized explicitly to 10, choose a 1–10 value, navigate Next/Previous,
   and save a draft. Do not use a real member account for smoke tests.
4. Announce the voter URL, class code, expected duration, support contact,
   and sign-out guidance for shared devices. Do not send passwords.
5. Watch only aggregate operational counts; do not inspect individual ballot
   drafts or default-score provenance by voter.

## During an open campaign

- Check submission/draft counts and error-rate alerts at an agreed interval.
- If members report a write/picker/navigation error, capture timestamp,
  campaign ID, target/criterion ID, and non-identifying error code; do not
  request screenshots containing PII.
- If a criterion/target is wrong, pause the campaign before changing it. Prefer
  a new criterion/target version; document impact on already-started drafts.
- If abuse or unexpected access appears, pause/close, preserve audit IDs, and
  escalate to the trusted operator. Never “fix” access by broadening rules in
  the console without review.
- Remind voters that a draft is not a submission and that final review will show
  all target/criterion values, including the statement that every value started
  at 10, before the one-time confidential submit.

## Pause or close

### Pause

1. Select **Pause**, enter a reason, and verify new draft/submit writes are
   denied while existing voter screens show a clear paused message.
2. Communicate the pause and expected next update without sharing individual
   status.
3. Reopen only after verifying rules/state and recording a new reason.

### Close

1. Select **Close now** (or allow the approved end schedule) and record UTC
   time/reason. Manual close takes precedence over a voter's stale tab.
2. Verify a fixture draft write is rejected and the voter UI transitions to
   Closed. Also verify callable v2 `submitBallot` (invoked by
   `submitCampaignBallot`) rejects a final-submit attempt after close,
   regardless of stale client state.
3. Export nothing raw. Wait for the trusted aggregation path to compute
   threshold-suppressed summaries.
4. Announce close and support/contact information. Do not identify which member,
   committee, or target did or did not submit.

## After closing

1. Confirm `submittedCount` and target/criterion aggregate documents are
   updated, with `suppressed: true` for cohorts below `k`; optional committee
   slices must independently pass the threshold.
2. Review result cards for absence of names, emails, UIDs, committee roster,
   raw scores, and free-text. Check that zero, suppressed, and unavailable
   states differ.
3. Record final state, counts (only if policy permits), aggregate job ID, and
   unresolved incidents in the audit log.
4. Disable/expire the class code if it should not be reused. Do not delete data
   as an ad hoc cleanup; follow the retention/deletion policy.
5. Revoke temporary admin access through the trusted operator process if used.

## Incident playbooks

### Member cannot register

- Confirm the code is active/not expired and the member is using the intended
  Firebase project and Vercel domain.
- Check generic Auth/rules error telemetry without logging the password/email.
- If Auth account exists but profile/committee write failed, use the approved
  repair path; never ask the member to create a second account.

### Member reports another member's data

- Ask them to stop and not screenshot/share it.
- Pause/close the campaign if exposure is ongoing; capture path/campaign ID and
  UTC timestamp, not the ballot contents.
- Escalate immediately to the trusted operator for rules review and incident
  handling.

### Campaign state or picker behavior is wrong

- Confirm server timestamps, timezone, manual override, and stale browser tab.
- For state errors, use explicit pause/close control, record reason, and test
  with a fixture. For picker errors, verify wheel/select/+/- all yield integer
  values 1–10 and that default-10 metadata remains reviewable.
- Do not rely on browser clock or a visual button state as the authority.

### Aggregate appears identifying

- Hide the affected result, preserve the aggregate job/audit ID, and do not
  export it.
- Verify `respondentCount >= k`, target/criterion/committee scoping, and no
  identifying joins. Default-score telemetry must not identify a voter.
- Escalate for privacy review before reopening the result.

## End-of-run checklist

- [ ] Campaign is Closed or Archived with audit reason and UTC timestamp.
- [ ] Voter writes are denied after close; stale tabs show a safe message.
- [ ] Class code lifecycle is correct (active/disabled/expired).
- [ ] Every target/criterion aggregate is threshold-suppressed and contains no
  PII; optional committee slices pass `k` independently.
- [ ] Mobile strip/sheet flow shows all targets and ten criteria rows; defaults
      initialized explicitly to 10; picker/select/+/- stays in integer 1–10.
- [ ] Final review states that values started at 10 and records acknowledgement.
- [ ] Production final submit uses callable v2 `submitBallot` in `functions`
      (invoked by `submitCampaignBallot`; Auth required, App Check recommended),
      validates every target×criterion integer 1–10, re-checks eligibility/open
      state with server time, and transactionally writes deterministic
      `campaigns/{campaignId}/ballots/{uid}`.
- [ ] Incidents and corrections are recorded without raw answers/secrets.
- [ ] Temporary admin access is revoked or its expiry is recorded.
- [ ] Product/incident changes are added to `CHANGELOG.md`.
