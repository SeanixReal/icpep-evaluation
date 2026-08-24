# Metrics Dictionary

Metrics are produced by the trusted Vercel results route after a campaign
closes (or while policy permits a safe open view). Raw ballots and member
identity joins never cross the admin result boundary.

| Metric | Definition | Display rule |
| --- | --- | --- |
| `groupMemberCount` | Active PII-free members in the group roster at the freeze snapshot. | Metadata only; do not reveal small denominators in result views. |
| `eligibleVoterCount` | Distinct eligible Google-authenticated members at the frozen group snapshot. | Suppress below `k`. |
| `startedCount` | Members with a private draft for the campaign. | Suppress below `k`; never expose names/UIDs. |
| `submittedCount` | Immutable ballots accepted by `/api/ballots/submit`. | Suppress below `k`. |
| `completionRate` | `submittedCount / eligibleVoterCount × 100`. | Show only when both counts meet `k`; include snapshot time. |
| `criterionMean` | Arithmetic mean of integer 1–10 scores for one frozen target/criterion. | Show only when `n >= k`; one decimal. |
| `criterionDistribution` | Counts by integer score 1–10 for one target/criterion. | Show only when `n >= k`; no raw rows. |
| `groupCriterionMean` | Optional slice by group/committee and criterion. | Independently require `n >= k`. |

The enforced privacy floor is `k=3`; a stored campaign value may raise it but
cannot lower it. Never display exact “one short of threshold” hints. A
suppressed value uses `Hidden` and no near-threshold count.

## Provenance

Every aggregate is tied to campaign ID, rubric version, frozen roster version,
target/criterion IDs, threshold, and computed timestamp. Do not include display
names, email, UID, group member rows, raw score arrays, free text, or a reversible
voter-to-ballot mapping.

## QA checklist

- [ ] Route validates Firebase bearer token and admin claim before computing.
- [ ] Campaign state and frozen snapshot are checked server-side.
- [ ] Counts/means/distributions are suppressed independently for each slice.
- [ ] Results JSON contains no PII or raw ballot map.
- [ ] Dashboard copy says “privacy-safe aggregates” and does not imply
  identifying joins.
