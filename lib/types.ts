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
/** Committee positions are copied into the campaign target snapshot. */
export type MemberPosition = "member" | "president" | "execom";
export type TargetRole = MemberPosition;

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
  /**
   * "public" lists the group to everybody signed in and lets them join from
   * that list; "code" (the default, and what an absent value means) keeps the
   * invite code as the only way in.
   */
  visibility?: "public" | "code";
  /**
   * An administrator has confirmed this is a real committee.
   *
   * Anybody signed in may create a group, so the collection contains whatever
   * anybody made. Verification is what lets one run a chapter event: an event
   * pools the results of every group attached to it, so an unverified group
   * joining one would put its own cohort into the chapter's results. Absent
   * means not verified, which is the safe reading for every group made before
   * this existed.
   */
  verified?: boolean;
  /** The currently selected event campaign for this reusable group. */
  campaignId?: string;
  currentEventId?: string;
  /**
   * The group's leader. They share the code, watch the roster fill up, and
   * open/pause/close this group's evaluation without an administrator.
   */
  ownerUid?: string;
  createdBy?: string;
  createdAt?: TimestampLike;
  updatedAt?: TimestampLike;
}

/** Alias used by group-facing surfaces; the collection is still `committees`. */
export type GroupRecord = CommitteeRecord;

export interface EventRecord {
  id: string;
  title: string;
  active: boolean;
  /**
   * The club-wide deadline, set by an administrator. Every group running this
   * event stops at the same moment; absent, each group runs until its leader
   * closes it.
   */
  endsAt?: TimestampLike;
  createdBy?: string;
  createdAt?: TimestampLike;
  updatedAt?: TimestampLike;
}

export interface EventOfficerCriterionResult {
  criterionId: string;
  label: string;
  respondentCount: number | null;
  mean: number | null;
  suppressed: boolean;
}

export interface EventOfficerResult {
  globalTargetId: string;
  displayName: string;
  title: string;
  respondentCount: number | null;
  overallMean: number | null;
  suppressed: boolean;
  criteria: EventOfficerCriterionResult[];
}

/**
 * One person scored in an event, with the single number that summarises it.
 *
 * Officers are pooled across every group that scored them; a group member is
 * scored only inside their own group, so their row carries the group name to
 * say which cohort the average comes from.
 */
export interface EventPersonResult {
  id: string;
  displayName: string;
  /** Officer title, or the position a group member holds. */
  title: string;
  groupName: string | null;
  kind: "officer" | "member";
  respondentCount: number | null;
  overallMean: number | null;
  suppressed: boolean;
  /** The same breakdown the officer table opens, for everybody on the list. */
  criteria: EventOfficerCriterionResult[];
}

export interface EventResults {
  eventId: string;
  eventTitle: string;
  minimumRespondents: number;
  uniqueRespondentCount: number | null;
  suppressed: boolean;
  people: EventOfficerResult[];
  /** Everyone the event scored, officers and group members alike. */
  everyone: EventPersonResult[];
  /** Admin-only event-wide chase list. Contains participation, never scores. */
  nonParticipants: EventNonParticipant[];
}

export interface EventNonParticipant {
  uid: string;
  displayName: string;
  groupId: string;
  groupName: string;
  status: "not-started" | "in-progress" | "did-not-answer" | "removed";
  /** Effective now, after both the campaign state and event deadline. */
  canStillAnswer: boolean;
}

/**
 * One event a group has run, paired with what the signed-in member did about
 * it. Never says anything about anybody else's participation.
 */
export interface MemberEvaluationHistoryEntry {
  campaignId: string;
  eventId: string | null;
  /** The event title this campaign was created from. */
  title: string;
  status: CampaignStatus;
  /** `joined-late` is used only for the current run, where the explanation is actionable. */
  participation: "submitted" | "in-progress" | "not-started" | "joined-late";
  /** ISO string; set only once this member's own ballot is in. */
  submittedAt: string | null;
  /** ISO string of the roster freeze, which is when the event opened. */
  openedAt: string | null;
  /** True for the event the group is pointed at right now. */
  current: boolean;
}

export interface MemberEvaluationHistory {
  groupId: string;
  entries: MemberEvaluationHistoryEntry[];
}

/**
 * One person on a group's roster and whether they have answered yet.
 *
 * Participation only. There is no score here and no draft content: this
 * answers "who still has to do it", which is what a leader chases, and
 * nothing about what anybody said.
 */
export interface CampaignParticipant {
  uid: string;
  displayName: string;
  /** A name added before its person signed in. */
  placeholder: boolean;
  /** True once somebody claimed that placeholder row as themselves. */
  claimed: boolean;
  /**
   * Two of these are not lateness and must not be chased as if they were.
   * `cannot-vote` is a placeholder -- a ballot is keyed by an Auth UID and
   * that row has none. `joined-late` arrived after the roster froze, so this
   * run is not theirs to answer and nobody is scoring them in it either.
   */
  participation: "submitted" | "in-progress" | "not-started" | "cannot-vote" | "joined-late";
}

export interface CampaignParticipation {
  campaignId: string;
  /** False before the evaluation opens, when nobody can have submitted. */
  frozen: boolean;
  people: CampaignParticipant[];
}

export interface JoinCodeRecord {
  /** The normalised code is also the Firestore document ID. */
  id: string;
  committeeId: string;
  /** A Teams-style code is scoped to exactly one campaign as well as one group. */
  campaignId: string;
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
  photoURL?: string | null;
  /** Google is the only supported client sign-in provider. */
  authProvider?: "google.com";
  /**
   * Most recently joined group and code. Convenience only: a member can hold
   * several groups, and `users/{uid}/memberships` is the authoritative list.
   */
  committeeId?: string;
  joinCodeId?: string;
  createdAt?: TimestampLike;
  updatedAt?: TimestampLike;
}

/**
 * A member's own private record of one group they belong to, stored at
 * `users/{uid}/memberships/{groupId}`. This is the list the dashboard reads;
 * the PII-free roster copy lives under the group itself.
 */
export interface GroupMembershipRecord {
  groupId: string;
  groupName: string;
  campaignId: string;
  position: MemberPosition;
  /** UI hint only; `committees/{groupId}.ownerUid` is the server's authority. */
  role?: "leader" | "member";
  joinedByCodeId: string;
  active: boolean;
  joinedAt?: TimestampLike;
  updatedAt?: TimestampLike;
}

/** Client convenience shape; `groupId` is also the document ID. */
export type GroupMembershipWithId = GroupMembershipRecord & { groupId: string };

/**
 * A club-wide person who is evaluated in every group, such as the chapter
 * president or an ExeCom officer. Stored at `globalTargets/{targetId}` and
 * appended to each campaign roster when a facilitator opens it.
 */
export interface GlobalTargetRecord {
  displayName: string;
  /** Free-form officer title shown in rosters and event results. */
  title?: string;
  /** Club-wide people are officers; `member` is reserved for group rosters. */
  position: Exclude<MemberPosition, "member">;
  active: boolean;
  order: number;
  /** Admin-only identity link; never copied into campaign targets/results. */
  linkedEmail?: string;
  linkedUid?: string;
  createdBy?: string;
  createdAt?: TimestampLike;
  updatedAt?: TimestampLike;
}

/** Client convenience shape; `id` is the Firestore document ID. */
export type GlobalTargetWithId = GlobalTargetRecord & { id: string };

/** One group an account belongs to, as shown in the admin people directory. */
export interface AdminUserGroup {
  groupId: string;
  groupName: string;
  position: MemberPosition;
  role: "leader" | "member";
  active: boolean;
}

/**
 * One account in the admin people directory.
 *
 * There is deliberately no ballot state here — not whether they submitted, not
 * whether a draft exists. Participation is reported per campaign as a count,
 * never per person, so that no admin surface can attribute an evaluation.
 */
export interface AdminUserRecord {
  uid: string;
  displayName: string;
  email: string;
  /** Holds the Firebase custom claim that unlocks the admin console. */
  admin: boolean;
  /** False when the Firestore profile has no matching Auth account. */
  signedInEver: boolean;
  /**
   * False when the account exists in Auth but has no profile document: they
   * signed in and stopped, so they cannot join, score, or be scored yet.
   */
  onboarded: boolean;
  lastSignInAt: string | null;
  groups: AdminUserGroup[];
  /** Set when this account backs a club-wide officer record. */
  globalTargetId: string | null;
  globalTargetTitle: string | null;
}

export interface AdminUserList {
  users: AdminUserRecord[];
  /** True when more accounts exist than the directory returned. */
  truncated: boolean;
  /**
   * True when Auth could not be read, so `admin` and `signedInEver` are
   * placeholders. The directory itself still comes back.
   */
  accessUnavailable: boolean;
  /** Firebase error code explaining why Auth could not be read. */
  accessErrorCode?: string;
}

/**
 * A leader asking to run an event again.
 *
 * A redo supersedes a run that has already been scored, so it is not a
 * leader's alone to make: the request is recorded and an administrator
 * decides. An administrator redoing a group needs no request, and none is
 * written for them.
 */
export interface RedoRequestRecord {
  id: string;
  groupId: string;
  groupName: string;
  /** The run being replaced, so a stale request cannot supersede a newer one. */
  campaignId: string;
  eventId: string;
  eventTitle: string;
  requestedByUid: string;
  requestedByName: string;
  reason: string;
  status: "pending" | "approved" | "declined";
  /** ISO strings; decided fields are set once an administrator answers. */
  createdAt: string | null;
  decidedAt: string | null;
  decidedByUid: string | null;
  /** The run the approval produced. */
  replacementCampaignId: string | null;
}

/**
 * A run that another run replaced. Its ballots and results are untouched and
 * still readable by an administrator, which is the point of superseding
 * rather than deleting.
 */
export interface SupersededRun {
  campaignId: string;
  groupId: string;
  groupName: string;
  eventId: string | null;
  title: string;
  runVersion: number;
  supersededBy: string;
  /** ISO strings. */
  supersededAt: string | null;
  openedAt: string | null;
  reason: string;
}

export interface RedoOverview {
  requests: RedoRequestRecord[];
  superseded: SupersededRun[];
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

/**
 * PII-free group roster entry. The document lives at
 * `committees/{committeeId}/members/{uid}`; email remains private in
 * `users/{uid}` and is intentionally absent from this interface.
 */
export interface CommitteeMemberRecord {
  displayName: string;
  position: MemberPosition;
  active: boolean;
  joinedAt: TimestampLike;
  joinedByCodeId: string;
  /**
   * Somebody a leader added before they had signed in. They are scored like
   * anybody else and can never submit, because a ballot is keyed by Auth UID
   * and this row has none. Claiming it creates the claimant's own membership;
   * the row itself is retired rather than handed a vote.
   */
  placeholder?: boolean;
  claimedByUid?: string | null;
  claimedAt?: TimestampLike;
  /** Set on the claimant's own row, naming the placeholder they took over. */
  claimedPlaceholderId?: string;
}

/** Client convenience shape; `uid` is the subcollection document ID. */
export type CommitteeMemberWithId = CommitteeMemberRecord & { uid: string };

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
  /** Event identity keeps ratings separate across reusable-group evaluations. */
  eventId?: string;
  createdBy: string;
  /** Set by the trusted open transition after copying active group members. */
  rosterCommitteeId?: string;
  rosterFrozenAt?: TimestampLike;
  rosterVersion?: number;
  /** Number of eligible group voters captured at the roster freeze. */
  eligibleVoterCount?: number;
  /**
   * Auth accounts allowed to answer this run. Absent on legacy campaigns,
   * which retain the eligibility behaviour they opened under.
   */
  frozenVoterIds?: string[];
  /** Privacy-safe audit record for the first roster-freezing open action. */
  rosterConfirmedByRole?: "leader" | "admin";
  rosterConfirmedAt?: TimestampLike;
  /**
   * Which run of this event for this group. Absent means the first, because
   * every campaign that predates redos is one.
   */
  runVersion?: number;
  /** The run this one replaces, and the run that replaced this one. */
  supersedes?: string;
  supersededBy?: string;
  supersededAt?: TimestampLike;
  /** Why the redo was asked for, kept with the run it produced. */
  redoReason?: string;
  /** Who set it going. A leader's redo was approved by an administrator. */
  redoStartedByRole?: "leader" | "admin";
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
  /** Every scale starts at 1; where it ends is this rubric's own decision. */
  min: 1;
  max: number;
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
  scale?: { min: 1; max: number; allowNotApplicable?: boolean };
}
export type AnswerMap = Partial<BallotAnswers>;
export type EvaluationAnswer = number | { value?: number | null; na?: boolean } | null | undefined;
export type RawAnswer = EvaluationAnswer;
export type EvaluationDraft = CampaignDraft;
export type EvaluationSubmission = CampaignBallot;
export type QuestionAggregate = CriterionAggregate;
export type EvaluationMetrics = CampaignMetrics;
