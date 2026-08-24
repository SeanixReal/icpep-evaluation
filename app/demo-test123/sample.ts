/**
 * Invented people and scores for the walkthrough at /demo-test123.
 *
 * Nothing here is read from or written to Firebase. Every name is made up; no
 * real member, officer, group, or score appears in this file, and the page
 * that renders it never imports the Firebase client.
 */

import { DEFAULT_RUBRIC_CRITERIA } from "../../lib/evaluation";
import type {
  CampaignParticipant,
  AdminUserRecord,
  BallotAnswers,
  CampaignRecord,
  CampaignTarget,
  CommitteeMemberWithId,
  CommitteeRecord,
  EventRecord,
  EventResults,
  GlobalTargetWithId,
  GroupMembershipWithId,
  JoinCodeRecord,
  MemberEvaluationHistoryEntry,
  RubricCriterion,
} from "../../lib/types";

export const SAMPLE_UID = "demo-you";
export const SAMPLE_GROUP_ID = "demo-rnd";
export const SAMPLE_CAMPAIGN_ID = "demo-campaign";

export const sampleCriteria: RubricCriterion[] = DEFAULT_RUBRIC_CRITERIA.map((criterion) => ({ ...criterion }));

export const sampleMembers: CommitteeMemberWithId[] = [
  { uid: SAMPLE_UID, displayName: "Alex Rivera", position: "member", active: true, joinedAt: null, joinedByCodeId: "DEMO-CODE" },
  { uid: "demo-2", displayName: "Bea Ocampo", position: "member", active: true, joinedAt: null, joinedByCodeId: "DEMO-CODE" },
  { uid: "demo-3", displayName: "Carlo Mendoza", position: "member", active: true, joinedAt: null, joinedByCodeId: "DEMO-CODE" },
  { uid: "demo-4", displayName: "Divina Lim", position: "member", active: true, joinedAt: null, joinedByCodeId: "DEMO-CODE" },
];

/**
 * One of each state, so the walkthrough shows what a leader chasing their
 * group actually sees -- including the row nobody can chase, because it has
 * no account behind it to answer with.
 */
export const sampleParticipation: CampaignParticipant[] = [
  { uid: SAMPLE_UID, displayName: "Alex Rivera", placeholder: false, claimed: false, participation: "submitted" },
  { uid: "demo-2", displayName: "Bea Ocampo", placeholder: false, claimed: false, participation: "submitted" },
  { uid: "demo-3", displayName: "Carlo Mendoza", placeholder: false, claimed: false, participation: "in-progress" },
  { uid: "demo-4", displayName: "Divina Lim", placeholder: false, claimed: false, participation: "not-started" },
];

/**
 * Enough waiting names to outgrow a phone, which is the point: a claim dialog
 * this long is where a centred modal used to push its own buttons off-screen.
 */
export const samplePlaceholders: CommitteeMemberWithId[] = [
  "Bea Ocampo", "Carlo Mendoza", "Divina Lim", "Elias Navarro", "Fatima Reyes",
  "Gabriel Uy", "Hannah Villanueva", "Ignacio del Rosario", "Josefina Aquino",
  "Kevin Tolentino", "Liza Marquez", "Manuel Fernandez",
].map((displayName, index) => ({
  uid: `placeholder-${index}`,
  displayName,
  position: "member" as const,
  active: true,
  joinedAt: null,
  joinedByCodeId: "DEMO-CODE",
  placeholder: true,
}));

export const sampleTargets: CampaignTarget[] = [
  { id: "t-pres", displayName: "Maya Santos", role: "president", order: 0, active: true, metadata: { positionTitle: "Chapter President" } },
  { id: "t-exec", displayName: "Noel Bautista", role: "execom", order: 1, active: true, metadata: { positionTitle: "Vice President" } },
  { id: "t-m2", displayName: "Bea Ocampo", role: "member", order: 2, active: true },
  { id: "t-m3", displayName: "Carlo Mendoza", role: "member", order: 3, active: true },
  { id: "t-m4", displayName: "Divina Lim", role: "member", order: 4, active: true },
];

export const sampleCampaign: CampaignRecord = {
  id: SAMPLE_CAMPAIGN_ID,
  title: "General Assembly 2026",
  description: "Confidential event peer evaluation.",
  eligibleCommitteeIds: [SAMPLE_GROUP_ID],
  rosterCommitteeId: SAMPLE_GROUP_ID,
  targetIds: sampleTargets.map((target) => target.id),
  criterionIds: sampleCriteria.map((criterion) => criterion.id),
  expectedScoreKeys: sampleTargets.flatMap((target) =>
    sampleCriteria.map((criterion) => `${target.id}__${criterion.id}`)),
  rubricVersion: 1,
  minRespondents: 3,
  eventId: "evt-ga-2026",
  status: "open",
  manualOverride: "open",
  rosterFrozenAt: new Date("2026-08-01T02:00:00Z"),
  rosterVersion: 1,
  eligibleVoterCount: 4,
  endsAt: new Date("2026-12-31T15:59:00Z"),
  createdBy: SAMPLE_UID,
};

export const sampleMembership: GroupMembershipWithId = {
  groupId: SAMPLE_GROUP_ID,
  groupName: "Research and Development Committee",
  campaignId: SAMPLE_CAMPAIGN_ID,
  position: "member",
  role: "leader",
  joinedByCodeId: "DEMO-CODE",
  active: true,
};

export const sampleMemberships: GroupMembershipWithId[] = [
  sampleMembership,
  {
    groupId: "demo-publicity",
    groupName: "Publicity Committee",
    campaignId: "demo-campaign-2",
    position: "member",
    role: "member",
    joinedByCodeId: "DEMO-CODE-2",
    active: true,
  },
];

export const sampleEvents: EventRecord[] = [
  // One event carries the club-wide deadline and one does not, so the events
  // panel shows both states it can be in.
  { id: "evt-ga-2026", title: "General Assembly 2026", active: true, endsAt: new Date("2026-12-31T15:59:00Z") },
  { id: "evt-midyear", title: "Midyear Planning Session", active: true },
  { id: "evt-anniversary", title: "Founding Anniversary 2025", active: true },
];

export const sampleHistory: MemberEvaluationHistoryEntry[] = [
  {
    campaignId: SAMPLE_CAMPAIGN_ID,
    eventId: "evt-ga-2026",
    title: "General Assembly 2026",
    status: "open",
    participation: "not-started",
    submittedAt: null,
    openedAt: "2026-08-01T02:00:00.000Z",
    current: true,
  },
  {
    campaignId: "demo-past-1",
    eventId: "evt-midyear",
    title: "Midyear Planning Session",
    status: "closed",
    participation: "submitted",
    submittedAt: "2026-03-14T07:22:00.000Z",
    openedAt: "2026-03-10T01:00:00.000Z",
    current: false,
  },
  {
    campaignId: "demo-past-2",
    eventId: "evt-anniversary",
    title: "Founding Anniversary 2025",
    status: "closed",
    participation: "not-started",
    submittedAt: null,
    openedAt: "2025-11-05T01:00:00.000Z",
    current: false,
  },
];

export const sampleGroups: CommitteeRecord[] = [
  { id: SAMPLE_GROUP_ID, name: "Research and Development Committee", active: true, campaignId: SAMPLE_CAMPAIGN_ID, currentEventId: "evt-ga-2026", ownerUid: SAMPLE_UID },
  { id: "demo-publicity", name: "Publicity Committee", active: true, campaignId: "demo-campaign-2", currentEventId: "evt-ga-2026", ownerUid: "demo-2" },
];

export const sampleJoinCodes: JoinCodeRecord[] = [
  { id: "DEMO-CODE", committeeId: SAMPLE_GROUP_ID, campaignId: SAMPLE_CAMPAIGN_ID, label: "Research and Development Committee join code", active: true },
];

export const sampleGlobalTargets: GlobalTargetWithId[] = [
  { id: "g-pres", displayName: "Maya Santos", title: "Chapter President", position: "president", active: true, order: 0 },
  { id: "g-vp", displayName: "Noel Bautista", title: "Vice President", position: "execom", active: true, order: 1 },
];

export const sampleUsers: AdminUserRecord[] = sampleMembers.map((member, index) => ({
  uid: member.uid,
  displayName: member.displayName,
  email: `${member.displayName.split(" ")[0]?.toLowerCase()}@example.test`,
  admin: index === 0,
  signedInEver: true,
  onboarded: true,
  lastSignInAt: "2026-08-14T09:00:00.000Z",
  groups: [{ groupId: SAMPLE_GROUP_ID, groupName: "Research and Development Committee", position: "member", role: index === 0 ? "leader" : "member", active: true }],
  globalTargetId: null,
  globalTargetTitle: null,
}));

/** Averages that vary per person and per criterion, so the tables read true. */
export const sampleAggregates = sampleTargets.flatMap((target, targetIndex) =>
  sampleCriteria.map((criterion, criterionIndex) => ({
    targetId: target.id,
    criterionId: criterion.id,
    n: 4,
    mean: Number((7.4 + ((targetIndex * 3 + criterionIndex * 5) % 11) / 5).toFixed(2)),
    distribution: null,
    suppressed: false,
  })));

export const sampleResults = {
  eligibleCount: 4,
  startedCount: 4,
  submittedCount: 3,
  completionRate: 0.75,
  aggregates: sampleAggregates,
  // What a leader reads to decide whether closing is safe yet.
  progress: { eligible: 4, started: 4, submitted: 3 },
};

export const sampleEventResults: EventResults = {
  eventId: "evt-ga-2026",
  eventTitle: "General Assembly 2026",
  minimumRespondents: 3,
  uniqueRespondentCount: 26,
  suppressed: false,
  nonParticipants: [],
  everyone: [
    ...sampleGlobalTargets.map((officer, index) => ({
      id: officer.id,
      displayName: officer.displayName,
      title: officer.title ?? "",
      groupName: null,
      kind: "officer" as const,
      respondentCount: 26 - index * 3,
      overallMean: Number((9.1 - index * 0.45).toFixed(2)),
      suppressed: false,
      criteria: sampleCriteria.map((criterion, cell) => ({
        criterionId: criterion.id,
        label: criterion.label,
        respondentCount: 26 - index * 3,
        mean: Number((9.3 - index * 0.4 - cell * 0.15).toFixed(2)),
        suppressed: false,
      })),
    })),
    ...sampleMembers.slice(1).map((member, index) => ({
      id: `demo:${member.uid}`,
      displayName: member.displayName,
      title: "Member",
      groupName: "Research and Development Committee",
      kind: "member" as const,
      respondentCount: 4,
      overallMean: Number((8.9 - index * 0.6).toFixed(2)),
      suppressed: false,
      criteria: sampleCriteria.map((criterion, cell) => ({
        criterionId: criterion.id,
        label: criterion.label,
        respondentCount: 4,
        mean: Number((9 - index * 0.55 - cell * 0.2).toFixed(2)),
        suppressed: false,
      })),
    })),
  ],
  people: sampleGlobalTargets.map((officer, index) => ({
    globalTargetId: officer.id,
    displayName: officer.displayName,
    title: officer.title ?? "",
    respondentCount: 26 - index * 3,
    overallMean: Number((9.1 - index * 0.45).toFixed(2)),
    suppressed: false,
    criteria: sampleCriteria.map((criterion, criterionIndex) => ({
      criterionId: criterion.id,
      label: criterion.label,
      respondentCount: 26 - index * 3,
      mean: Number((8.6 + ((criterionIndex + index) % 7) / 5).toFixed(2)),
      suppressed: false,
    })),
  })),
};

/** Empty, like the real sheet: nothing is filled in until somebody picks. */
export function sampleAnswers(): BallotAnswers {
  return Object.fromEntries(sampleTargets.map((target) => [target.id, {}]));
}
