/**
 * A member's draft is written straight to Firestore from the browser, so a
 * tampered client can put anything in it. These tests pin the boundary that
 * actually protects the result: the trusted submit route re-reads the draft and
 * runs validateBallot on it before a final ballot exists. Anything that fails
 * here is rejected server-side and never reaches the aggregates.
 */
import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_RUBRIC_CRITERIA,
  createDefaultBallotAnswers,
  validateBallot,
} from "../lib/evaluation.ts";

const targets = [
  { id: "target-a", displayName: "Alex Rivera", role: "president", order: 0, active: true },
  { id: "target-b", displayName: "Maya Santos", role: "execom", order: 1, active: true },
];

function completeAnswers() {
  return createDefaultBallotAnswers(targets, DEFAULT_RUBRIC_CRITERIA);
}

test("a score above the scale is rejected, not clamped", () => {
  const answers = completeAnswers();
  answers["target-a"].attendance = 20;
  const result = validateBallot(targets, DEFAULT_RUBRIC_CRITERIA, answers);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((error) => error.includes("target-a/attendance")));
  assert.equal(result.normalizedAnswers["target-a"].attendance, undefined);
});

test("scores below the scale, fractions, and numeric strings are rejected", () => {
  for (const value of [0, -5, 10.5, "10", null, true, Number.NaN, Number.MAX_SAFE_INTEGER]) {
    const answers = completeAnswers();
    answers["target-b"].respect = value;
    assert.equal(
      validateBallot(targets, DEFAULT_RUBRIC_CRITERIA, answers).ok,
      false,
      `expected ${String(value)} to be rejected`,
    );
  }
});

test("scoring somebody who is not on the frozen roster is rejected", () => {
  const answers = completeAnswers();
  answers["not-on-roster"] = { attendance: 10 };
  const result = validateBallot(targets, DEFAULT_RUBRIC_CRITERIA, answers);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((error) => error.includes("Unknown target")));
  assert.equal(result.normalizedAnswers["not-on-roster"], undefined);
});

test("inventing a criterion outside the pinned rubric is rejected", () => {
  const answers = completeAnswers();
  answers["target-a"]["bonus-points"] = 10;
  const result = validateBallot(targets, DEFAULT_RUBRIC_CRITERIA, answers);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((error) => error.includes("Unknown criterion")));
  assert.equal(result.normalizedAnswers["target-a"]["bonus-points"], undefined);
});

test("a final ballot must carry every cell; a partial one is rejected", () => {
  const answers = completeAnswers();
  delete answers["target-b"].deadlines;
  assert.equal(validateBallot(targets, DEFAULT_RUBRIC_CRITERIA, answers).ok, false);
  // The same map is fine while it is still a draft in progress.
  assert.equal(validateBallot(targets, DEFAULT_RUBRIC_CRITERIA, answers, { allowPartial: true }).ok, true);
});

test("a clean ballot normalises to exactly the pinned cells", () => {
  const result = validateBallot(targets, DEFAULT_RUBRIC_CRITERIA, completeAnswers());
  assert.equal(result.ok, true);
  assert.deepEqual(Object.keys(result.normalizedAnswers).sort(), ["target-a", "target-b"]);
  for (const targetId of ["target-a", "target-b"]) {
    assert.equal(Object.keys(result.normalizedAnswers[targetId]).length, DEFAULT_RUBRIC_CRITERIA.length);
    for (const score of Object.values(result.normalizedAnswers[targetId])) {
      assert.ok(Number.isInteger(score) && score >= 1 && score <= 10);
    }
  }
});
