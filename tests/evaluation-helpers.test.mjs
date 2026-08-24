import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_RUBRIC_CRITERIA,
  DEFAULT_SCORE,
  aggregateCampaignResults,
  aggregateScores,
  canVoterAnswerCampaign,
  createDefaultBallotAnswers,
  effectiveCampaignStatus,
  expectedScoreKeysForRubric,
  normalizeJoinCode,
  validateCampaignRubric,
  validateBallot,
  validateOnboarding,
  validateRubricCriteria,
} from "../lib/evaluation.ts";
import { stripLocationProperties } from "../lib/analytics-privacy.ts";

const targets = [
  { id: "president-1", displayName: "President", role: "president", order: 0, active: true },
  { id: "execom-1", displayName: "ExeCom Member", role: "execom", order: 1, active: true },
];

test("only voters captured by a modern roster freeze may answer", () => {
  assert.equal(canVoterAnswerCampaign({}, "late-user"), true, "legacy runs keep their original eligibility");
  assert.equal(canVoterAnswerCampaign({ frozenVoterIds: ["frozen-user"] }, "frozen-user"), true);
  assert.equal(canVoterAnswerCampaign({ frozenVoterIds: ["frozen-user"] }, "late-user"), false);
  assert.equal(canVoterAnswerCampaign({ frozenVoterIds: [] }, "any-user"), false);
});

test("the pinned rubric is the five criteria a group is actually scored on", () => {
  assert.equal(DEFAULT_RUBRIC_CRITERIA.length, 5);
  // The IDs are the ones the ten-criterion rubric used, so an evaluation
  // already running keeps the scores it has collected against them.
  assert.deepEqual(
    DEFAULT_RUBRIC_CRITERIA.map((criterion) => criterion.id),
    ["attendance", "participation", "respect", "deadlines", "leadership-initiative"],
  );
  assert.deepEqual(validateRubricCriteria(DEFAULT_RUBRIC_CRITERIA), { ok: true, errors: [] });
});

test("a rubric is validated against its own length, not a fixed count", () => {
  assert.equal(validateCampaignRubric(targets, DEFAULT_RUBRIC_CRITERIA).ok, true);
  assert.equal(expectedScoreKeysForRubric(targets, DEFAULT_RUBRIC_CRITERIA).length, 10);
  // A campaign opened under the ten-criterion rubric still validates, which
  // is what lets the old and the new run side by side.
  const ten = [...DEFAULT_RUBRIC_CRITERIA, ...DEFAULT_RUBRIC_CRITERIA.map((criterion, index) => ({
    ...criterion, id: `${criterion.id}-legacy`, order: DEFAULT_RUBRIC_CRITERIA.length + index, max: 10,
  }))];
  assert.equal(validateCampaignRubric(targets, ten).ok, true);
  assert.equal(expectedScoreKeysForRubric(targets, ten).length, 20);
  // The 1-10 scale is still pinned, and an empty rubric is still refused.
  // The scale is the rubric's to choose, so nine is as valid as five; what
  // is refused is a scale that does not start at 1 or runs past ten.
  const nine = structuredClone(DEFAULT_RUBRIC_CRITERIA);
  nine[0].max = 9;
  assert.equal(validateCampaignRubric(targets, nine).ok, true);
  const invalid = structuredClone(DEFAULT_RUBRIC_CRITERIA);
  invalid[0].max = 11;
  assert.equal(validateCampaignRubric(targets, invalid).ok, false);
  assert.equal(validateCampaignRubric(targets, []).ok, false);
});

test("group roster positions may target ordinary members and draft campaigns may await a frozen roster", () => {
  const memberTarget = [{ id: "member-1", displayName: "Member", role: "member", order: 0, active: true }];
  assert.equal(validateCampaignRubric(memberTarget, DEFAULT_RUBRIC_CRITERIA).ok, true);
  assert.equal(validateCampaignRubric([], DEFAULT_RUBRIC_CRITERIA, { allowEmptyTargets: true }).ok, true);
  assert.equal(validateCampaignRubric([], DEFAULT_RUBRIC_CRITERIA).ok, false);
});

test("new drafts explicitly persist the default score for every active target/criterion", () => {
  const answers = createDefaultBallotAnswers(targets, DEFAULT_RUBRIC_CRITERIA);
  assert.equal(Object.keys(answers).length, 2);
  assert.equal(Object.keys(answers["president-1"]).length, 5);
  // Mid-scale, so the picker has numbers on both sides of the starting value.
  // Five options, picked like an answer rather than swiped to.
  assert.equal(DEFAULT_SCORE, 5);
  assert.equal(DEFAULT_RUBRIC_CRITERIA[0].max, 5);
  assert.equal(answers["president-1"].attendance, DEFAULT_SCORE);
  assert.equal(answers["execom-1"]["leadership-initiative"], DEFAULT_SCORE);
  assert.throws(() => createDefaultBallotAnswers(targets, DEFAULT_RUBRIC_CRITERIA, 0), RangeError);
  assert.throws(() => createDefaultBallotAnswers(targets, DEFAULT_RUBRIC_CRITERIA, 11), RangeError);
});

test("ballot validation accepts all explicit 1–10 values and rejects missing/out-of-range values", () => {
  const complete = createDefaultBallotAnswers(targets, DEFAULT_RUBRIC_CRITERIA);
  assert.equal(validateBallot(targets, DEFAULT_RUBRIC_CRITERIA, complete).ok, true);

  const missing = structuredClone(complete);
  delete missing["president-1"].attendance;
  assert.equal(validateBallot(targets, DEFAULT_RUBRIC_CRITERIA, missing).ok, false);

  const invalid = structuredClone(complete);
  invalid["execom-1"].respect = 11;
  assert.equal(validateBallot(targets, DEFAULT_RUBRIC_CRITERIA, invalid).ok, false);
  assert.equal(validateBallot(targets, DEFAULT_RUBRIC_CRITERIA, invalid, { allowPartial: true }).ok, false);
});

test("onboarding normalises group codes for Google sign-in", () => {
  assert.equal(normalizeJoinCode("  icpep 2026 "), "ICPEP2026");
  const google = validateOnboarding({ fullName: "  Ada   Member ", email: "ADA@example.com", joinCode: " ICPEP 2026 " });
  assert.equal(google.ok, true);
  assert.deepEqual(google.value, {
    fullName: "Ada Member",
    email: "ada@example.com",
    joinCode: "ICPEP2026",
  });
  const incompleteName = validateOnboarding({ fullName: "Ada", email: "ada@example.com", joinCode: "ICPEP2026" });
  assert.equal(incompleteName.ok, false);
  assert.equal(incompleteName.errors.fullName, "Enter your first and last name.");
});

test("effective campaign state respects manual overrides and schedule boundaries", () => {
  const before = new Date("2026-01-01T00:00:00Z");
  const afterStart = new Date("2026-01-01T01:00:00Z");
  const afterEnd = new Date("2026-01-01T03:00:00Z");
  const scheduled = { status: "scheduled", startsAt: "2026-01-01T01:00:00Z", endsAt: "2026-01-01T02:00:00Z", manualOverride: null };
  assert.equal(effectiveCampaignStatus(scheduled, before), "scheduled");
  assert.equal(effectiveCampaignStatus(scheduled, afterStart), "open");
  assert.equal(effectiveCampaignStatus(scheduled, afterEnd), "closed");
  assert.equal(effectiveCampaignStatus({ ...scheduled, manualOverride: "paused" }, afterStart), "paused");
  assert.equal(effectiveCampaignStatus({ ...scheduled, manualOverride: "open" }, before), "open");
  assert.equal(effectiveCampaignStatus({ ...scheduled, manualOverride: "open" }, afterEnd), "closed");
  // A draft has never been opened, so a deadline that has passed says
  // nothing about it: it stays a draft the leader can still start.
  assert.equal(effectiveCampaignStatus({ ...scheduled, status: "draft" }, afterEnd), "draft");
  // Unless somebody actually closed it, which is a decision, not a clock.
  assert.equal(effectiveCampaignStatus({ ...scheduled, status: "draft", manualOverride: "closed" }, afterEnd), "closed");
  assert.equal(effectiveCampaignStatus({ ...scheduled, manualOverride: "paused" }, afterEnd), "closed");
  assert.equal(effectiveCampaignStatus({ ...scheduled, manualOverride: "closed" }, afterStart), "closed");
});

test("analytics strips every browser-location property before sending", () => {
  const event = stripLocationProperties({
    event: "group_joined",
    properties: {
      distinct_id: "opaque-uid",
      $current_url: "https://example.test/#join=SECRET",
      $pathname: "/",
      $referrer: "https://example.test/#join=SECRET",
      $host: "example.test",
    },
  });
  assert.deepEqual(event.properties, { distinct_id: "opaque-uid" });
});

test("score aggregates exclude missing/N/A values and suppress below k", () => {
  assert.deepEqual(aggregateScores([10, 8, null, undefined, 0, 11]), {
    n: 2,
    mean: 9,
    distribution: { "1": 0, "2": 0, "3": 0, "4": 0, "5": 0, "6": 0, "7": 0, "8": 1, "9": 0, "10": 1 },
  });

  const complete = createDefaultBallotAnswers(targets, DEFAULT_RUBRIC_CRITERIA);
  const ballots = [
    { committeeId: "c1", answers: complete },
    { committeeId: "c1", answers: complete },
    { committeeId: "c1", answers: complete },
    { committeeId: "c1", answers: complete },
    { committeeId: "c1", answers: complete },
  ];
  const metrics = aggregateCampaignResults(targets, DEFAULT_RUBRIC_CRITERIA, ballots, { minRespondents: 5, includeCommitteeBreakdown: true });
  assert.equal(metrics.aggregates[0].n, 5);
  assert.equal(metrics.aggregates[0].mean, DEFAULT_SCORE);
  assert.equal(metrics.submittedCount, 5);
  assert.equal(metrics.aggregates[0].suppressed, false);
  assert.equal(metrics.committeeAggregates[0].suppressed, false);

  const suppressed = aggregateCampaignResults(targets, DEFAULT_RUBRIC_CRITERIA, ballots.slice(0, 4), { minRespondents: 5, includeCommitteeBreakdown: true });
  assert.equal(suppressed.aggregates[0].n, null);
  assert.equal(suppressed.aggregates[0].mean, null);
  assert.equal(suppressed.aggregates[0].distribution, null);
  assert.equal(suppressed.aggregates[0].suppressed, true);
  assert.equal(suppressed.submittedCount, null);
  assert.equal(suppressed.committeeAggregates[0].suppressed, true);

  // A configured threshold above the privacy floor is honoured, while the
  // floor itself prevents one or two ballots becoming identifiable averages.
  const open = aggregateCampaignResults(targets, DEFAULT_RUBRIC_CRITERIA, ballots.slice(0, 4), { minRespondents: 1 });
  assert.equal(open.aggregates[0].suppressed, false);
  assert.equal(open.aggregates[0].n, 4);
  const single = aggregateCampaignResults(targets, DEFAULT_RUBRIC_CRITERIA, ballots.slice(0, 1), {});
  assert.equal(single.aggregates[0].suppressed, true);
  assert.equal(single.aggregates[0].n, null);
});

test("csv export quotes what needs quoting and defuses formulas", async () => {
  const { csvField, toCsv, csvFilename } = await import("../lib/csv.ts");

  assert.equal(csvField("Maria Santos"), "Maria Santos");
  assert.equal(csvField(9.42), "9.42");
  assert.equal(csvField(null), "");
  assert.equal(csvField(undefined), "");
  // A comma, a quote, or a newline in a display name must not shift columns.
  assert.equal(csvField("Santos, Maria"), '"Santos, Maria"');
  assert.equal(csvField('She said "hi"'), '"She said ""hi"""');
  assert.equal(csvField("two\nlines"), '"two\nlines"');
  // Excel executes a leading =, +, - or @, so those arrive as text.
  assert.equal(csvField("=SUM(A1:A9)"), "'=SUM(A1:A9)");
  assert.equal(csvField("-Ana"), "'-Ana");
  assert.equal(csvField("@here"), "'@here");

  assert.equal(
    toCsv([["Person", "Overall average"], ["Ana", 8.5], ["Jose, Jr", null]]),
    "Person,Overall average\r\nAna,8.5\r\n\"Jose, Jr\",",
  );

  assert.equal(csvFilename("R&D Committee", "General Assembly 2026", "results"),
    "R&D Committee - General Assembly 2026 - results.csv");
  assert.equal(csvFilename("A/B: group", ""), "A B group.csv");
  assert.equal(csvFilename(""), "results.csv");
});

test("a csv opens as UTF-8 in Excel and ends its rows the way Excel expects", async () => {
  const { csvBlob, toCsv } = await import("../lib/csv.ts");

  // Without the byte order mark Excel reads a .csv as the system codepage,
  // which turns any non-ASCII name into mojibake. Bytes, not text(): the
  // WHATWG UTF-8 decode behind blob.text() strips the very mark being checked.
  const blob = csvBlob(toCsv([["Peña"], ["Ana"]]));
  const bytes = new Uint8Array(await blob.arrayBuffer());
  assert.deepEqual([...bytes.slice(0, 3)], [0xEF, 0xBB, 0xBF]);
  assert.equal(new TextDecoder().decode(bytes.slice(3)), "Peña\r\nAna");
  assert.match(blob.type, /^text\/csv;charset=utf-8$/);
});
