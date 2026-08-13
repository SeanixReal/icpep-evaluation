# Metrics Dictionary

Metrics are for authorized admins and operational health checks. They are not
grades or a ranking of ICpEP members. A metric must never be used to reconstruct
an individual voter, committee membership, or ballot.

## General conventions

- **Population:** final confidential ballots only unless a metric explicitly
  says drafts/enrollment/operations.
- **Grain:** campaign + target + criterion by default; optional committee slices
  are separate aggregates and must independently pass the privacy threshold.
- **Scale:** every rubric score is an integer in `1..10`. A default-10 score is
  a valid numeric value, not missing data.
- **Time:** store/calculate timestamps in UTC; display the admin's selected local
  timezone with the timezone label.
- **Identity:** use Firebase Auth UID internally. Never expose UID, email, full
  name, voter committee, or raw ballot values in result views.
- **Anonymity:** default `k = 5`. If the contributing voter count is less than
  `k`, return `suppressed: true` and omit aggregate values. Never show a “4 of
  5” near-threshold hint.
- **Default provenance:** distinguish a score that remained at initialized 10
  from a score the voter changed back to 10. The distinction is operational/audit
  metadata, never a result-view identity signal.

## Metric table

| Name / field | Definition and formula | Source / grain | Visibility and notes |
| --- | --- | --- | --- |
| `registeredCount` | Number of Auth/member profiles linked to an active class code and committee for a campaign. | `users`, enrollment; campaign/committee | Admin operations only; not a ballot count. |
| `eligibleVoterCount` | Distinct enrolled voters whose committee is eligible for the campaign at the roster snapshot. | `users`, campaign; campaign/committee | Denominator metadata only; suppress small cohorts. |
| `draftCount` | Distinct eligible voter UIDs with a draft and no final submission. | `campaigns/{id}/drafts`; campaign/committee | Admin operations only; do not expose voter list or exact small count. |
| `submittedCount` / `respondentCount` | Distinct final ballot UIDs for the campaign (or target/criterion aggregate). | Final ballots; campaign/target/criterion[/committee] | Show only when `>= k`; never expose UID list. |
| `completionRate` | `submittedCount / eligibleVoterCount * 100`. | Enrollment + final ballots; campaign[/committee] | Show only when denominator `>= k`; include roster snapshot time. |
| `targetCompletionRate` | `targetScoreCount / (respondentCount * activeCriteriaCount) * 100`. | Ballot progress; campaign/target | Suppress when respondent count `< k`; all target sheets should have ten criteria. |
| `criterionMean` | `sum(integerScore) / count(integerScore)` for one target/criterion. | Final ballots; campaign/target/criterion[/committee] | Suppress when contributing voters `< k`; range remains 1–10. |
| `criterionDistribution` | Count per score value 1 through 10. | Final ballots; campaign/target/criterion[/committee] | Suppress whole distribution when `n < k`; no raw score rows. |
| `criterionResponseRate` | `scoreCount / respondentCount * 100` for target/criterion. | Final ballots; campaign/target/criterion | Suppress when denominator `< k`; score count must be integer-valid. |
| `defaultScoreCount` | Number of target/criterion scores still marked untouched from explicit initialization at 10. | Ballot metadata; campaign/target/criterion | Admin QA only; never expose which voter/target supplied a default. |
| `defaultScoreRate` | `defaultScoreCount / scoreCount * 100`. | Ballot metadata; campaign/target/criterion | Suppress when `n < k`; this is interaction telemetry, not member quality. |
| `editedBackToTenCount` | Scores equal to 10 but removed from untouched-default IDs because the voter changed them. | Ballot metadata; campaign/target/criterion | Admin QA only; keep separate from `defaultScoreCount`. |
| `reviewAcknowledgementRate` | `ballotsWithReviewAcknowledgedAt / submittedCount * 100`. | Ballot metadata; campaign | Admin QA; suppress small cohorts and never identify missing acknowledgements. |
| `targetNavigationProgress` | Distinct target sheets opened/saved per draft, with current/completed/remaining state. | Draft target children; campaign/voter | Operational only; never expose per-voter trail. |
| `medianCompletionLatency` | Median of `submittedAt - startedAt`, in minutes. | Ballot timestamps; campaign[/committee] | Suppress if `n < k`; no individual durations. |
| `openAt` / `closeAt` | Effective campaign transition timestamps, including manual override actor/time. | Campaign state + audit; campaign | Admin operations; show UTC and local timezone. |
| `activeWindowMinutes` | `max(0, closeAt - openAt)` minus paused intervals. | Campaign state/audit; campaign | Distinguish schedule from manual transitions. |
| `invalidCodeAttempts` | Rejected class-code validations by time bucket. | Security events; time bucket | Admin/security only; no raw code, email, or IP in product metrics. |
| `authErrorRate` | `failedAuthAttempts / totalAuthAttempts * 100` by provider/time bucket. | Auth telemetry; provider/time bucket | Do not log passwords or identifying provider error details. |

## Aggregate result contract

The admin-only `getCampaignResults` callable returns records scoped to campaign,
target, criterion, and optionally committee. It does not expose raw ballot rows.
Materializing the same approved shape in Firestore is optional future work.

```text
campaignId: string
targetId: string
criterionId: string
committeeId: string | null
respondentCount: number | null  # null when suppressed
scoreCount: number
mean: number | null
distribution: map<string, number> | null   # keys "1" through "10"
suppressed: boolean
computedAt: timestamp
```

The document must not contain `uid`, email, display name, raw score arrays,
committee roster, free text, or a reversible per-voter mapping. A trusted
aggregation job may read raw ballots using Admin SDK/IAM and write only this
approved shape. If clients run Firestore `count`, `sum`, or `average` queries,
Rules must still guarantee the query cannot bypass `k`.

## Data-quality rules

- Count a final ballot once using idempotent `(campaignId, voterUid)`.
- Validate every score as an integer from 1 through 10; reject decimals,
  blanks, out-of-range values, inactive criteria, or inactive targets.
- Record explicit default-10 initialization policy/version/time. Do not infer
  default provenance from a rendered empty value.
- A value changed back to 10 is valid but counts as edited, not untouched.
- Require final review acknowledgement before a submitted ballot; review must
  state that values started at 10.
- Use target/criteria versions so reordered/edited labels do not change the
  meaning of historical scores.
- Recompute aggregates after a trusted correction with an audit event; preserve
  previous values only where retention policy allows.
- Distinguish zero (`0`), suppressed (`null` + `suppressed: true`), and missing
  telemetry (`unknown`). A mean of 10 is not automatically suspicious; inspect
  default provenance metrics without identifying voters.

## Privacy review checklist

- [ ] Denominator, committee/target scope, and roster snapshot are documented.
- [ ] Every result visible to an admin satisfies `n >= k` independently.
- [ ] No result joins to names, emails, UIDs, committee rosters, or raw scores.
- [ ] Default/edited-back-to-10 telemetry cannot identify a voter or target.
- [ ] Export/API payloads apply the same suppression as the dashboard.
- [ ] Final review acknowledgement and default initialization are auditable.
- [ ] Retention and deletion behavior is approved before production metrics.
