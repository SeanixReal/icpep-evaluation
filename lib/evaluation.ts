import type {
  BallotAnswers,
  BallotWithCommittee,
  CampaignBallot,
  CampaignMetrics,
  CampaignRecord,
  CampaignStatus,
  CampaignTarget,
  CampaignWindow,
  CommitteeAggregate,
  CriterionAggregate,
  EvaluationQuestion,
  EvaluationStatus,
  EvaluationWindow,
  JoinCodeRecord,
  RubricCriterion,
  TimestampLike,
} from "./types";

export type RegistrationField = "fullName" | "email" | "joinCode" | "classCode";

export interface NormalizedRegistrationInput {
  fullName: string;
  email: string;
  joinCode: string;
}

export interface RegistrationValidationResult {
  ok: boolean;
  errors: Partial<Record<RegistrationField, string>>;
  value?: NormalizedRegistrationInput;
}

export interface ValidationResult {
  ok: boolean;
  errors: string[];
}

/**
 * Whether an account belongs to the voter roster this run froze.
 *
 * Campaigns opened before `frozenVoterIds` existed carry no list and keep the
 * behaviour they opened under. An empty list is different: it deliberately
 * allows nobody to answer.
 */
export function canVoterAnswerCampaign(
  campaign: Pick<CampaignRecord, "frozenVoterIds">,
  uid: string,
): boolean {
  return !Array.isArray(campaign.frozenVoterIds) || campaign.frozenVoterIds.includes(uid);
}

export interface BallotValidationResult extends ValidationResult {
  normalizedAnswers?: BallotAnswers;
}

export interface RegistrationOnboardingInput {
  fullName: string;
  email: string;
  joinCode: string;
}

export function toMillis(value: TimestampLike): number | null {
  if (value == null) return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string") {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? value.getTime() : null;
  if (typeof value === "object" && "toMillis" in value) {
    const parsed = value.toMillis();
    return Number.isFinite(parsed) ? parsed : null;
  }
  if (typeof value === "object" && "seconds" in value) {
    const parsed = value.seconds * 1000 + (value.nanoseconds ?? 0) / 1_000_000;
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

/**
 * Capitalisation somebody typed in a hurry, tidied without being flattened.
 *
 * A name reaches every roster, score sheet and result, so "sean", "SEAN" and
 * "SeAn" should not each become a different person on the page. Each word is
 * title-cased -- unless it is a spelling only a person would have chosen.
 *
 * What survives untouched: Mc and Mac before a capital (McDonald, MacArthur),
 * O' and D' (O'Brien), anything hyphenated (Anne-Marie), and roman-numeral
 * suffixes (III). Everything else is one capital and the rest lower, which is
 * what fixes SeAn without inventing rules for names it cannot know.
 *
 * Particles are deliberately left alone rather than lowercased: "Dela Cruz"
 * is how it is written here, and "dela Cruz" would be a correction nobody
 * asked for.
 */
const PRESERVED_NAME_WORD = /^(?:Ma?c[A-Z]|[OD]'[A-Z]|[IVX]+$)|[-'’]/u;

export function normaliseNameCasing(value: string): string {
  return value
    .split(" ")
    .map((word) => {
      if (!word) return word;
      if (PRESERVED_NAME_WORD.test(word)) return word;
      return word[0].toLocaleUpperCase() + word.slice(1).toLocaleLowerCase();
    })
    .join(" ");
}

export function normalizeFullName(value: string): string {
  return normaliseNameCasing(value.trim().replace(/\s+/g, " "));
}

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

/** Join-code matching is case-insensitive and ignores accidental spaces. */
export function normalizeJoinCode(value: string): string {
  return value.trim().toUpperCase().replace(/\s+/g, "");
}

/** Compatibility alias for the original class-code terminology. */
export const normalizeClassCode = normalizeJoinCode;

export function validateOnboarding(input: RegistrationOnboardingInput): RegistrationValidationResult {
  const fullName = normalizeFullName(input.fullName);
  const email = normalizeEmail(input.email);
  const joinCode = normalizeJoinCode(input.joinCode);
  const errors: Partial<Record<RegistrationField, string>> = {};
  const nameParts = fullName.split(" ").filter(Boolean);

  if (fullName.length < 3 || nameParts.length < 2 || nameParts.some((part) => !/\p{L}/u.test(part))) {
    errors.fullName = "Enter your first and last name.";
  }
  else if (fullName.length > 120) errors.fullName = "Full name must be 120 characters or fewer.";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    errors.email = "Enter a valid email address.";
  }
  if (joinCode.length < 3 || joinCode.length > 64) errors.joinCode = "Enter a valid join code.";
  return Object.keys(errors).length > 0
    ? { ok: false, errors }
    : { ok: true, errors, value: { fullName, email, joinCode } };
}

export function isJoinCodeUsable(
  record: Pick<JoinCodeRecord, "active" | "expiresAt">,
  now: TimestampLike = new Date(),
): boolean {
  if (record.active !== true) return false;
  const expiry = toMillis(record.expiresAt);
  const current = toMillis(now);
  return expiry == null || (current != null && current < expiry);
}

/** Compatibility alias for old class-code helper imports. */
export const isClassCodeUsable = isJoinCodeUsable;

export function validateCampaignWindow(window: CampaignWindow): ValidationResult {
  const errors: string[] = [];
  const statuses: CampaignStatus[] = ["draft", "scheduled", "open", "paused", "closed", "archived"];
  if (!statuses.includes(window.status)) errors.push("status must be a supported campaign status.");

  const start = toMillis(window.startsAt);
  const end = toMillis(window.endsAt);
  if (window.startsAt != null && start == null) errors.push("startsAt must be a valid timestamp.");
  if (window.endsAt != null && end == null) errors.push("endsAt must be a valid timestamp.");
  if (start != null && end != null && end <= start) errors.push("endsAt must be later than startsAt.");

  if (window.manualOverride !== undefined && ![null, "open", "paused", "closed"].includes(window.manualOverride)) {
    errors.push("manualOverride must be open, paused, closed, or null.");
  }
  if (window.status === "archived" && window.manualOverride != null) {
    errors.push("archived campaigns cannot have a manual override.");
  }
  return { ok: errors.length === 0, errors };
}

/** Compatibility alias for existing evaluation window callers. */
export const validateEvaluationWindow = validateCampaignWindow;

/**
 * Derive effective state with manual controls taking precedence over schedule.
 * Security Rules perform the authoritative equivalent against request.time;
 * browser callers use this only for display/early validation.
 */
export function effectiveCampaignStatus(
  window: CampaignWindow,
  now: TimestampLike = new Date(),
): CampaignStatus {
  if (window.status === "archived") return "archived";
  if (window.manualOverride === "closed") return "closed";
  const current = toMillis(now);
  const start = toMillis(window.startsAt);
  const end = toMillis(window.endsAt);
  // A draft has never been opened, so a deadline that has passed says nothing
  // about it. Reading it as closed told a group its evaluation was over
  // before the leader had started it, and hid the controls to do so.
  if (window.status === "draft" && window.manualOverride == null) return "draft";
  // Every other non-archived state obeys the response deadline. This also
  // repairs legacy paused records that were left behind after closing.
  if (current != null && end != null && current >= end) return "closed";
  if (window.manualOverride === "paused") return "paused";
  if (window.manualOverride === "open") return "open";
  if (window.status === "draft") return "draft";
  if (window.status === "paused") return "paused";
  if (window.status === "closed") return "closed";

  if (current != null && start != null && current < start) return "scheduled";
  if (window.status === "scheduled") {
    return start == null || current == null || current >= start ? "open" : "scheduled";
  }
  return "open";
}

export const effectiveEvaluationStatus = (
  window: EvaluationWindow,
  now: TimestampLike = new Date(),
): EvaluationStatus => effectiveCampaignStatus(window, now);

export function isCampaignOpen(window: CampaignWindow, now: TimestampLike = new Date()): boolean {
  return effectiveCampaignStatus(window, now) === "open";
}

export const isEvaluationOpen = isCampaignOpen;

export function validateCampaignTarget(target: Partial<CampaignTarget>): ValidationResult {
  const errors: string[] = [];
  if (typeof target.id !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(target.id)) errors.push("target id is invalid.");
  if (typeof target.displayName !== "string" || target.displayName.trim().length < 2) errors.push("target name is required.");
  if (target.role !== "member" && target.role !== "president" && target.role !== "execom") {
    errors.push("target role must be member, president, or execom.");
  }
  if (!Number.isInteger(target.order) || (target.order as number) < 0) errors.push("target order must be non-negative.");
  if (typeof target.active !== "boolean") errors.push("target active must be boolean.");
  return { ok: errors.length === 0, errors };
}

/** Validate the active campaign target roster used by the final ballot. */
export function validateCampaignTargets(
  targets: readonly Partial<CampaignTarget>[],
  options: { allowEmptyTargets?: boolean } = {},
): ValidationResult {
  const errors: string[] = [];
  const ids = new Set<string>();
  const orders = new Set<number>();
  const activeTargets = targets.filter((target) => target.active === true);
  if (activeTargets.length === 0 && !options.allowEmptyTargets) errors.push("A campaign must contain at least one active target.");
  for (const [index, target] of targets.entries()) {
    if (target.active !== true) continue;
    const result = validateCampaignTarget(target);
    errors.push(...result.errors.map((error) => `target ${index + 1}: ${error}`));
    if (typeof target.id === "string") {
      if (ids.has(target.id)) errors.push(`target ${target.id} is duplicated.`);
      ids.add(target.id);
    }
    if (Number.isInteger(target.order)) {
      if (orders.has(target.order as number)) errors.push(`target ${target.id ?? index + 1} has a duplicate order.`);
      orders.add(target.order as number);
    }
  }
  return { ok: errors.length === 0, errors };
}

export function validateRubricCriteria(criteria: readonly Partial<RubricCriterion>[]): ValidationResult {
  const errors: string[] = [];
  if (criteria.length < MIN_RUBRIC_CRITERIA || criteria.length > MAX_RUBRIC_CRITERIA) {
    errors.push(`A campaign must contain between ${MIN_RUBRIC_CRITERIA} and ${MAX_RUBRIC_CRITERIA} rubric criteria.`);
  }
  const ids = new Set<string>();
  const orders = new Set<number>();
  criteria.forEach((criterion, index) => {
    if (typeof criterion.id !== "string" || criterion.id.trim().length === 0) errors.push(`criterion ${index + 1} has no id.`);
    else if (ids.has(criterion.id)) errors.push(`criterion ${criterion.id} is duplicated.`);
    else ids.add(criterion.id);
    if (typeof criterion.label !== "string" || criterion.label.trim().length === 0) errors.push(`criterion ${index + 1} has no label.`);
    if (typeof criterion.prompt !== "string" || criterion.prompt.trim().length === 0) errors.push(`criterion ${index + 1} has no prompt.`);
    if (!Number.isInteger(criterion.order) || (criterion.order as number) < 0 || orders.has(criterion.order as number)) {
      errors.push(`criterion ${criterion.id ?? index + 1} has an invalid/duplicate order.`);
    } else orders.add(criterion.order as number);
    if (criterion.active !== true) errors.push(`criterion ${criterion.id ?? index + 1} must be active in the MVP rubric.`);
    if (criterion.min !== 1 || !Number.isInteger(criterion.max) ||
        (criterion.max as number) < MIN_SCALE_TOP || (criterion.max as number) > MAX_SCALE_TOP) {
      errors.push(`criterion ${criterion.id ?? index + 1} must start at 1 and end between ${MIN_SCALE_TOP} and ${MAX_SCALE_TOP}.`);
    }
  });
  return { ok: errors.length === 0, errors };
}

/** Return active targets in the deterministic order used by drafts and ballots. */
export function activeCampaignTargets(targets: readonly CampaignTarget[]): CampaignTarget[] {
  return targets.filter((target) => target.active === true).sort((left, right) => left.order - right.order);
}

/** Return active criteria in the deterministic order used by drafts and ballots. */
export function activeRubricCriteria(criteria: readonly RubricCriterion[]): RubricCriterion[] {
  return criteria.filter((criterion) => criterion.active === true).sort((left, right) => left.order - right.order);
}

/** Build the exact persisted score-key list for a target/criterion rubric. */
export function expectedScoreKeysForRubric(
  targets: readonly CampaignTarget[],
  criteria: readonly RubricCriterion[],
): string[] {
  return activeCampaignTargets(targets).flatMap((target) =>
    activeRubricCriteria(criteria).map((criterion) => `${target.id}__${criterion.id}`),
  );
}

/** Validate the pinned rubric and target roster before constructing a workspace. */
export function validateCampaignRubric(
  targets: readonly Partial<CampaignTarget>[],
  criteria: readonly Partial<RubricCriterion>[],
  options: { allowEmptyTargets?: boolean } = {},
): ValidationResult {
  const targetResult = validateCampaignTargets(targets, options);
  const criterionResult = validateRubricCriteria(criteria);
  return {
    ok: targetResult.ok && criterionResult.ok,
    errors: [...targetResult.errors, ...criterionResult.errors],
  };
}

/**
 * The pinned ICpEP peer-voting rubric. The IDs are stable keys; labels/prompts
 * are editable campaign copy only before a campaign opens.
 */
/** The ten supplied ICpEP criteria. This is the only copy in the codebase. */
/** A rubric may hold this many criteria. */
export const MIN_RUBRIC_CRITERIA = 1;
export const MAX_RUBRIC_CRITERIA = 20;

/**
 * Every scale starts at 1. Where it ends is the rubric's to say, so a
 * campaign frozen on 1-10 keeps answering on 1-10 while a new one is scored
 * out of five. Five options can be read at a glance and picked without
 * aiming, which ten never could on a phone.
 */
export const MIN_SCALE_TOP = 2;
export const MAX_SCALE_TOP = 10;
export const DEFAULT_SCALE_TOP = 5;

/**
 * Five criteria, and the IDs are the ones the ten-criterion rubric used, so
 * an evaluation already running keeps every score it has collected. Nothing
 * reads a fixed count any more: a campaign's own criterionIds are what it is
 * validated against, which is what lets the old and the new coexist.
 */
export const DEFAULT_RUBRIC_CRITERIA: RubricCriterion[] = [
  ["attendance", "Attendance at meetings", "Shows up to meetings."],
  ["participation", "Participation in discussions", "Speaks up and adds something useful."],
  ["respect", "Respect for others' opinions", "Disagrees without dismissing people."],
  ["deadlines", "Meeting deadlines", "Delivers on time, or says early when they can't."],
  ["leadership-initiative", "Leadership and initiative", "Takes ownership without being asked."],
].map(([id, label, prompt], order) => ({ id, label, prompt, order, active: true, min: 1 as const, max: DEFAULT_SCALE_TOP }));


/**
 * The score a pre-filled cell would start on.
 *
 * Nothing is pre-filled any more: a cell has no value until someone picks one,
 * which is why `NO_DEFAULT_SCORE_POLICY` is what new drafts record. This
 * survives for the drafts written before that changed, whose stored policy
 * names the value they were seeded with, and for the wrap-around swipe picker
 * this comment used to describe -- both gone from the UI, neither gone from
 * the data.
 */
export const DEFAULT_SCORE = DEFAULT_SCALE_TOP;

/** The score a cell holds before anyone touches it: the top of its scale. */
export function defaultScoreFor(criterion: Pick<RubricCriterion, "max">): number {
  return Number.isInteger(criterion.max) ? criterion.max : DEFAULT_SCORE;
}

/**
 * Written onto a draft so a stored answer map can always be read back against
 * the baseline it was created with. Drafts started under the old top-of-scale
 * default carry `explicit-score-10` and stay valid.
 */
export const DEFAULT_SCORE_POLICY = `explicit-score-${DEFAULT_SCORE}` as const;

/**
 * What a draft records now: nothing was filled in for anybody. Every score on
 * it was chosen. The older policies say which default a draft was seeded with
 * back when there was one, and those drafts stay valid.
 */
export const NO_DEFAULT_SCORE_POLICY = "no-default" as const;
export const LEGACY_DEFAULT_SCORE_POLICIES = ["explicit-score-7", "explicit-score-8", "explicit-score-10"] as const;

/** Every policy a draft may legitimately carry, current or historical. */
export const ACCEPTED_DEFAULT_SCORE_POLICIES: readonly string[] = [
  NO_DEFAULT_SCORE_POLICY,
  DEFAULT_SCORE_POLICY,
  ...LEGACY_DEFAULT_SCORE_POLICIES,
];

/**
 * Explicitly initialise every active target/criterion cell for a new draft.
 * The value is persisted by the client; server rules still require every
 * submitted cell to be an integer 1–10 and never infer a missing value.
 */
export function createDefaultBallotAnswers(
  targets: readonly CampaignTarget[],
  criteria: readonly RubricCriterion[],
  defaultScore?: number,
): BallotAnswers {
  if (defaultScore !== undefined &&
      (!Number.isInteger(defaultScore) || defaultScore < 1 || defaultScore > MAX_SCALE_TOP)) {
    throw new RangeError(`defaultScore must be an integer from 1 to ${MAX_SCALE_TOP}.`);
  }
  const answers: BallotAnswers = {};
  const activeCriteria = criteria.filter((criterion) => criterion.active);
  for (const target of targets.filter((item) => item.active)) {
    answers[target.id] = {};
    for (const criterion of activeCriteria) {
      // Each criterion fills to the top of its own scale, so a campaign still
      // running on 1-10 is not silently pre-filled with a five.
      answers[target.id][criterion.id] = defaultScore ?? defaultScoreFor(criterion);
    }
  }
  return answers;
}

function isScore(value: unknown, max: number = MAX_SCALE_TOP): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= max;
}

export function validateBallot(
  targets: readonly CampaignTarget[],
  criteria: readonly RubricCriterion[],
  answers: Partial<BallotAnswers>,
  options: { allowPartial?: boolean } = {},
): BallotValidationResult {
  const errors: string[] = [];
  const activeTargets = targets.filter((target) => target.active).sort((a, b) => a.order - b.order);
  const activeCriteria = criteria.filter((criterion) => criterion.active).sort((a, b) => a.order - b.order);
  const targetIds = new Set(activeTargets.map((target) => target.id));
  const criterionIds = new Set(activeCriteria.map((criterion) => criterion.id));
  const normalizedAnswers: BallotAnswers = {};

  for (const [targetId, criterionAnswers] of Object.entries(answers)) {
    if (!targetIds.has(targetId)) {
      errors.push(`Unknown target: ${targetId}.`);
      continue;
    }
    if (!criterionAnswers || typeof criterionAnswers !== "object" || Array.isArray(criterionAnswers)) {
      errors.push(`${targetId} must contain criterion scores.`);
      continue;
    }
    normalizedAnswers[targetId] = {};
    for (const [criterionId, value] of Object.entries(criterionAnswers)) {
      if (!criterionIds.has(criterionId)) {
        errors.push(`Unknown criterion: ${criterionId}.`);
        continue;
      }
      const scaleTop = activeCriteria.find((criterion) => criterion.id === criterionId)?.max ?? MAX_SCALE_TOP;
      if (!isScore(value, scaleTop)) {
        errors.push(`${targetId}/${criterionId} must be an integer from 1 to ${scaleTop}.`);
        continue;
      }
      normalizedAnswers[targetId][criterionId] = value;
    }
  }

  if (!options.allowPartial) {
    for (const target of activeTargets) {
      for (const criterion of activeCriteria) {
        if (!isScore(answers[target.id]?.[criterion.id])) {
          errors.push(`${target.id}/${criterion.id} is required.`);
        }
      }
    }
  }

  return errors.length === 0
    ? { ok: true, errors, normalizedAnswers }
    : { ok: false, errors, normalizedAnswers };
}

function distributionForScale(): Record<string, number> {
  const distribution: Record<string, number> = {};
  for (let score = 1; score <= 10; score += 1) distribution[String(score)] = 0;
  return distribution;
}

export function aggregateScores(scores: readonly (number | null | undefined)[]): {
  n: number;
  mean: number | null;
  distribution: Record<string, number>;
} {
  let total = 0;
  let n = 0;
  const distribution = distributionForScale();
  for (const score of scores) {
    // N/A is represented as null/undefined and deliberately excluded.
    if (!isScore(score)) continue;
    n += 1;
    total += score;
    distribution[String(score)] += 1;
  }
  return { n, mean: n === 0 ? null : total / n, distribution };
}

export interface AggregateOptions {
  minRespondents?: number;
  includeCommitteeBreakdown?: boolean;
}

/** The smallest cohort whose averages may be disclosed without attribution. */
export const MIN_RESULT_RESPONDENTS = 3;

export function aggregateCampaignResults(
  targets: readonly CampaignTarget[],
  criteria: readonly RubricCriterion[],
  ballots: readonly BallotWithCommittee[],
  options: AggregateOptions = {},
): CampaignMetrics {
  const configured = Number.isInteger(options.minRespondents) ? Number(options.minRespondents) : 0;
  const threshold = Math.max(MIN_RESULT_RESPONDENTS, configured);
  const activeTargets = targets.filter((target) => target.active).sort((a, b) => a.order - b.order);
  const activeCriteria = criteria.filter((criterion) => criterion.active).sort((a, b) => a.order - b.order);
  const aggregates: CriterionAggregate[] = [];
  const committeeAggregates: CommitteeAggregate[] = [];

  for (const target of activeTargets) {
    for (const criterion of activeCriteria) {
      const scores = ballots.map((ballot) => ballot.answers[target.id]?.[criterion.id]);
      const aggregate = aggregateScores(scores);
      const suppressed = aggregate.n < threshold;
      aggregates.push({
        targetId: target.id,
        criterionId: criterion.id,
        n: suppressed ? null : aggregate.n,
        mean: suppressed ? null : aggregate.mean,
        distribution: suppressed ? null : aggregate.distribution,
        suppressed,
      });

      if (options.includeCommitteeBreakdown) {
        const committees = new Set(ballots.map((ballot) => ballot.committeeId).filter(Boolean));
        for (const committeeId of committees) {
          const committeeScores = ballots
            .filter((ballot) => ballot.committeeId === committeeId)
            .map((ballot) => ballot.answers[target.id]?.[criterion.id]);
          const committeeAggregate = aggregateScores(committeeScores);
          const committeeSuppressed = committeeAggregate.n < threshold;
          committeeAggregates.push({
            committeeId,
            targetId: target.id,
            criterionId: criterion.id,
            n: committeeSuppressed ? null : committeeAggregate.n,
            mean: committeeSuppressed ? null : committeeAggregate.mean,
            distribution: committeeSuppressed ? null : committeeAggregate.distribution,
            suppressed: committeeSuppressed,
          });
        }
      }
    }
  }

  return {
    eligibleCount: null,
    startedCount: null,
    submittedCount: ballots.length >= threshold ? ballots.length : null,
    completionRate: null,
    aggregates,
    committeeAggregates,
  };
}

export function withCampaignPopulation(
  metrics: CampaignMetrics,
  population: { eligibleCount?: number | null; startedCount?: number | null },
): CampaignMetrics {
  const eligibleCount = population.eligibleCount ?? null;
  return {
    ...metrics,
    eligibleCount,
    startedCount: population.startedCount ?? null,
    completionRate: eligibleCount != null && eligibleCount > 0 && metrics.submittedCount != null
      ? metrics.submittedCount / eligibleCount
      : null,
  };
}

/** Compatibility wrapper used by older tests/components. */
export const aggregateEvaluationResults = (
  questions: readonly EvaluationQuestion[],
  submissions: readonly Pick<CampaignBallot, "answers">[],
  minRespondents = MIN_RESULT_RESPONDENTS,
): CampaignMetrics => {
  const targets: CampaignTarget[] = [{ id: "target", displayName: "Target", role: "execom", order: 0, active: true }];
  const criteria: RubricCriterion[] = questions.map((question) => ({
    id: question.id,
    label: question.label,
    prompt: question.prompt,
    order: question.order,
    active: question.active,
    min: 1,
    max: 10,
  }));
  const ballots = submissions.map((submission) => ({ answers: submission.answers as BallotAnswers, committeeId: "unknown" }));
  return aggregateCampaignResults(targets, criteria, ballots, { minRespondents });
};

export const withPopulationMetrics = withCampaignPopulation;

/** Firestore subcollection IDs are deterministic by Auth UID. */
export function deterministicBallotId(uid: string): string {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(uid)) throw new Error("Invalid Firebase Auth UID for a ballot document.");
  return uid;
}

export const deterministicResponseId = deterministicBallotId;
