/** Firebase-independent domain contracts for ICpEP member peer voting. */

export type UserRole = "member" | "admin";

export type CampaignStatus =
  | "draft"
  | "scheduled"
  | "open"
  | "paused"
  | "closed"
  | "archived";

/** Kept as an alias for callers that used the original evaluation wording. */
export type EvaluationStatus = CampaignStatus;

export type ManualOverride = "open" | "paused" | "closed" | null;
export type TargetRole = "president" | "execom";

/** Values returned by Firestore Timestamp, Date, or serialised API payloads. */
export type TimestampLike =
  | Date
  | number
  | string
  | { toMillis: () => number }
  | { seconds: number; nanoseconds?: number }
  | null
  | undefined;

export interface CommitteeRecord {
  id: string;
  name: string;
  active: boolean;
  createdBy?: string;
  createdAt?: TimestampLike;
  updatedAt?: TimestampLike;
}

export interface JoinCodeRecord {
  /** The normalised code is also the Firestore document ID. */
  id: string;
  committeeId: string;
  label?: string;
  active: boolean;
  expiresAt?: TimestampLike;
  createdBy?: string;
  createdAt?: TimestampLike;
  updatedAt?: TimestampLike;
}

/** Alias retained for the pre-pivot class-code terminology. */
export type ClassCodeRecord = JoinCodeRecord;

export interface MemberProfile {
  displayName: string;
  email: string;
  role: "member";
  committeeId: string;
  joinCodeId: string;
  photoURL?: string | null;
  authProvider?: "password" | "google.com";
  createdAt?: TimestampLike;
  updatedAt?: TimestampLike;
}

export interface AdminProfile {
  displayName: string;
  email: string;
  role: "admin";
  createdAt?: TimestampLike;
  updatedAt?: TimestampLike;
}

export type Profile = MemberProfile | AdminProfile;
/** @deprecated The voter role is now explicitly named `member`. */
export type StudentProfile = MemberProfile;

export interface CampaignWindow {
  status: CampaignStatus;
  manualOverride?: ManualOverride;
  startsAt?: TimestampLike;
  endsAt?: TimestampLike;
}

export interface CampaignRecord extends CampaignWindow {
  id: string;
  title: string;
  description?: string;
  eligibleCommitteeIds: string[];
  /** @deprecated Use eligibleCommitteeIds; retained for migration tooling. */
  committeeIds?: string[];
  targetIds: string[];
  criterionIds: string[];
  /** Deterministic target__criterion cells required in every draft/ballot. */
  expectedScoreKeys: string[];
  rubricVersion: number;
  minRespondents: number;
  createdBy: string;
  createdAt?: TimestampLike;
  updatedAt?: TimestampLike;
}

/** Alias retained for callers that used evaluation sessions. */
export type EvaluationWindow = CampaignWindow;
export type EvaluationRecord = CampaignRecord;

export interface CampaignTarget {
  id: string;
  displayName: string;
  role: TargetRole;
  order: number;
  active: boolean;
  metadata?: Record<string, string>;
}

export interface RubricCriterion {
  id: string;
  label: string;
  prompt: string;
  order: number;
  active: boolean;
  min: 1;
  max: 10;
}

/** Every final ballot scores each active target against each active criterion. */
export type BallotAnswers = Record<string, Record<string, number>>;

export interface CampaignDraft {
  ownerUid: string;
  /** Committee eligibility snapshot; reassignment invalidates this draft. */
  committeeId: string;
  state: "draft" | "submitted";
  answers: Partial<BallotAnswers>;
  /** Exact active target__criterion cells expected by the campaign. */
  scoreKeys?: string[];
  /** Cells a voter interacted with, retained even when changed back to 10. */
  touchedScoreKeys?: string[];
  rubricVersion: number;
  startedAt?: TimestampLike;
  updatedAt?: TimestampLike;
  submittedAt?: TimestampLike;
}

export interface CampaignBallot {
  ownerUid: string;
  /** Internal grouping aid for trusted aggregation; never shown with answers. */
  committeeId?: string;
  state: "submitted";
  answers: BallotAnswers;
  scoreKeys: string[];
  touchedScoreKeys?: string[];
  rubricVersion: number;
  createdAt?: TimestampLike;
  submittedAt?: TimestampLike;
}

export interface CriterionAggregate {
  targetId: string;
  criterionId: string;
  /** Null when suppressed to avoid leaking a small cohort size. */
  n: number | null;
  mean: number | null;
  distribution: Record<string, number> | null;
  suppressed: boolean;
}

export interface CommitteeAggregate extends CriterionAggregate {
  committeeId: string;
}

export interface CampaignMetrics {
  eligibleCount: number | null;
  startedCount: number | null;
  submittedCount: number | null;
  completionRate: number | null;
  populationSuppressed?: boolean;
  aggregates: CriterionAggregate[];
  committeeAggregates: CommitteeAggregate[];
}

/** A ballot together with trusted membership context for server aggregation. */
export interface BallotWithCommittee extends Pick<CampaignBallot, "answers" | "committeeId"> {
  committeeId: string;
}

/** Compatibility aliases for old question/answer helper imports. */
export type QuestionType = "rating";
export interface EvaluationQuestion extends RubricCriterion {
  type: "rating";
  required: true;
  scale?: { min: 1; max: 10; allowNotApplicable?: boolean };
}
export type AnswerMap = Partial<BallotAnswers>;
export type EvaluationAnswer = number | { value?: number | null; na?: boolean } | null | undefined;
export type RawAnswer = EvaluationAnswer;
export type EvaluationDraft = CampaignDraft;
export type EvaluationSubmission = CampaignBallot;
export type QuestionAggregate = CriterionAggregate;
export type EvaluationMetrics = CampaignMetrics;
