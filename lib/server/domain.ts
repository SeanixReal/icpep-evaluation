import { createHash, randomInt } from "node:crypto";
import {
  ACCEPTED_DEFAULT_SCORE_POLICIES,
  activeCampaignTargets,
  activeRubricCriteria,
  aggregateCampaignResults,
  effectiveCampaignStatus,
  expectedScoreKeysForRubric,
  isJoinCodeUsable,
  normaliseNameCasing,
  normalizeJoinCode,
  validateBallot,
  validateOnboarding,
} from "../evaluation";
import type {
  BallotAnswers,
  BallotWithCommittee,
  CampaignRecord,
  CampaignTarget,
  CampaignMetrics,
  CommitteeMemberRecord,
  CommitteeRecord,
  JoinCodeRecord,
  RubricCriterion,
} from "../types";

export { ACCEPTED_DEFAULT_SCORE_POLICIES, aggregateCampaignResults, activeCampaignTargets, activeRubricCriteria,
  effectiveCampaignStatus, expectedScoreKeysForRubric, isJoinCodeUsable, normaliseNameCasing, normalizeJoinCode,
  validateBallot, validateOnboarding };

export const ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
export const CODE_PATTERN = /^[A-Z0-9_-]{3,64}$/;
export const VALID_POSITIONS = new Set(["member", "president", "execom"] as const);

export function sameList(left: unknown, right: readonly string[]): boolean {
  return Array.isArray(left) && left.length === right.length && left.every((item, index) => item === right[index]);
}

export function safeId(value: unknown): value is string {
  return typeof value === "string" && ID_PATTERN.test(value);
}

export function normaliseDisplayName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  // Casing is tidied here so every route that accepts a name -- sign-up,
  // rename, and a placeholder a leader typed -- writes the same spelling.
  const displayName = normaliseNameCasing(value.trim().replace(/\s+/g, " "));
  return displayName.length >= 2 && displayName.length <= 120 ? displayName : null;
}

export function normaliseCode(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const code = normalizeJoinCode(value);
  return CODE_PATTERN.test(code) ? code : null;
}

export function normaliseGroupName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const name = value.trim().replace(/\s+/g, " ");
  return name.length >= 2 && name.length <= 120 ? name : null;
}

/** Slug plus random suffix so two groups can share a name without colliding. */
export function groupIdFromName(name: string): string {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
  return `${slug || "group"}-${randomBase32(6).toLowerCase()}`;
}

/** Letters and digits that survive being read aloud or copied by hand. */
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function randomBase32(length: number): string {
  let value = "";
  for (let index = 0; index < length; index += 1) {
    value += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  }
  return value;
}

/** A shareable group code. Not a secret, but not guessable either. */
export function generateJoinCode(): string {
  return `${randomBase32(4)}-${randomBase32(4)}`;
}

export function timestampMillis(value: unknown): number | null {
  if (value == null) return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string") {
    const result = Date.parse(value);
    return Number.isFinite(result) ? result : null;
  }
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? value.getTime() : null;
  if (typeof value === "object" && "toMillis" in value && typeof value.toMillis === "function") {
    const result = value.toMillis();
    return Number.isFinite(result) ? result : null;
  }
  if (typeof value === "object" && "seconds" in value && typeof value.seconds === "number") {
    const timestamp = value as { seconds: number; nanoseconds?: number };
    const result = timestamp.seconds * 1000 + (typeof timestamp.nanoseconds === "number" ? timestamp.nanoseconds / 1_000_000 : 0);
    return Number.isFinite(result) ? result : null;
  }
  return null;
}

export function isActiveJoinCode(record: Partial<JoinCodeRecord>, now = Date.now()): boolean {
  if (record.active !== true) return false;
  const expiresAt = timestampMillis(record.expiresAt);
  return expiresAt == null || now < expiresAt;
}

export function activeCommittee(record: Partial<CommitteeRecord> | undefined): boolean {
  return record?.active === true;
}

export function expectedKeys(targets: readonly CampaignTarget[], criteria: readonly RubricCriterion[]): string[] {
  return expectedScoreKeysForRubric(targets, criteria);
}

export function opaqueTargetId(campaignId: string, uid: string): string {
  return createHash("sha256").update(`${campaignId}:${uid}`, "utf8").digest("hex").slice(0, 32);
}

/** Exactly one stable campaign per event + group pair. */
/**
 * The campaign a group runs for an event, by run number.
 *
 * Run 1 hashes the pair alone, which is the ID every campaign created before
 * redos existed already has; a redo is a new run and hashes its number in as
 * well. So the first run of an event keeps its identity for ever and later
 * runs get their own, which is what lets a superseded run go on being read.
 */
export function eventCampaignId(eventId: string, groupId: string, run = 1): string {
  const seed = run <= 1 ? `${eventId}:${groupId}` : `${eventId}:${groupId}:r${run}`;
  return `evt-${createHash("sha256").update(seed, "utf8").digest("hex").slice(0, 28)}`;
}

export function validPosition(value: unknown): value is CommitteeMemberRecord["position"] {
  return typeof value === "string" && VALID_POSITIONS.has(value as CommitteeMemberRecord["position"]);
}

/**
 * The order a group's people are read in.
 *
 * A leader may arrange their roster, and where they have, that arrangement is
 * the order. Anybody without one sorts after by name, so a roster that has
 * never been touched reads alphabetically exactly as it always did, and one
 * that has been partly arranged puts the arranged people first rather than
 * scattering them.
 */
export function sortRoster<T extends { displayName: string; uid: string; order?: unknown }>(
  items: readonly T[],
): T[] {
  const rank = (item: T) =>
    Number.isFinite(item.order) ? Number(item.order) : Number.MAX_SAFE_INTEGER;
  return [...items].sort((left, right) => {
    const byOrder = rank(left) - rank(right);
    if (byOrder !== 0) return byOrder;
    const byName = left.displayName.localeCompare(right.displayName, undefined, { sensitivity: "base" });
    return byName || left.uid.localeCompare(right.uid);
  });
}

export function validateActiveRubric(
  targetDocs: readonly CampaignTarget[],
  criterionDocs: readonly RubricCriterion[],
  campaign: Partial<CampaignRecord>,
): { targets: CampaignTarget[]; criteria: RubricCriterion[]; scoreKeys: string[] } | null {
  const targets = activeCampaignTargets(targetDocs);
  const criteria = activeRubricCriteria(criterionDocs);
  if (targets.length === 0 || criteria.length === 0) return null;
  if (criteria.some((criterion) => criterion.min !== 1 || !Number.isInteger(criterion.max)) ||
      targets.some((target) => !validPosition(target.role))) return null;
  const targetIds = targets.map((target) => target.id);
  const criterionIds = criteria.map((criterion) => criterion.id);
  const scoreKeys = expectedKeys(targets, criteria);
  if (!sameList(campaign.targetIds, targetIds) || !sameList(campaign.criterionIds, criterionIds) ||
      !sameList(campaign.expectedScoreKeys, scoreKeys)) return null;
  return { targets, criteria, scoreKeys };
}

export function privacySafeMetrics(
  targets: readonly CampaignTarget[],
  criteria: readonly RubricCriterion[],
  ballots: readonly BallotWithCommittee[],
  population: { eligibleCount: number; startedCount: number },
  minRespondents: number,
): CampaignMetrics {
  // The floor used to be five, which hid a small group's results outright.
  // Suppression is still available by configuring minRespondents upward; it is
  // simply no longer imposed. Note the trade: at one respondent the average is
  // that person's score, so a small group's results are effectively attributable.
  const threshold = Number.isInteger(minRespondents) && minRespondents >= 1 ? minRespondents : 1;
  const metrics = aggregateCampaignResults(targets, criteria, ballots, { minRespondents: threshold });
  const eligibleSuppressed = population.eligibleCount < threshold;
  const startedSuppressed = population.startedCount < threshold;
  const submittedSuppressed = ballots.length < threshold;
  const populationSuppressed = eligibleSuppressed || startedSuppressed || submittedSuppressed;
  return {
    ...metrics,
    eligibleCount: eligibleSuppressed ? null : population.eligibleCount,
    startedCount: startedSuppressed ? null : population.startedCount,
    submittedCount: submittedSuppressed ? null : ballots.length,
    completionRate: populationSuppressed || population.eligibleCount === 0
      ? null
      : ballots.length / population.eligibleCount,
    populationSuppressed,
  };
}

export function profileAnswers(value: unknown): value is BallotAnswers {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}
