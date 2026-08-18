import { NextResponse } from "next/server";
import { getAdminDb } from "../../../../../lib/server/admin";
import { safeId, timestampMillis } from "../../../../../lib/server/domain";
import {
  badRequest,
  notFound,
  requireAdminClaim,
  sendError,
  verifyBearerToken,
} from "../../../../../lib/server/http";
import type { EventOfficerResult, EventPersonResult, EventResults } from "../../../../../lib/types";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ eventId: string }> | { eventId: string } };
type Candidate = {
  uid: string;
  campaignId: string;
  submittedAt: number;
  answers: Record<string, Record<string, number>>;
  officers: Map<string, { globalTargetId: string; displayName: string; title: string }>;
  criteria: Map<string, string>;
};

/** Privacy-safe, event-wide officer grading with one ballot per Google UID. */
export async function GET(request: Request, context: RouteContext): Promise<NextResponse> {
  try {
    const token = await verifyBearerToken(request);
    requireAdminClaim(token);
    const { eventId } = await context.params;
    if (!safeId(eventId)) badRequest();

    const db = getAdminDb();
    const [eventSnapshot, allCampaignSnapshot] = await Promise.all([
      db.doc(`events/${eventId}`).get(),
      db.collection("campaigns").where("eventId", "==", eventId).get(),
    ]);
    if (!eventSnapshot.exists) notFound();
    /**
     * Only the run each group is actually on.
     *
     * A superseded run keeps every ballot it was given, which is the point of
     * redoing rather than resetting — but those answers were about a roster
     * that turned out to be wrong. Counting them would deduplicate an
     * officer's score in favour of the ballot that was withdrawn, and would
     * list a redone group's own members twice.
     */
    const campaignSnapshot = {
      docs: allCampaignSnapshot.docs.filter((snapshot) => !safeId(snapshot.data()?.supersededBy)),
      get size() { return this.docs.length; },
    };
    const eventTitle = typeof eventSnapshot.data()?.title === "string" ? eventSnapshot.data()!.title : "Event";
    const minimumRespondents = Math.max(1, ...campaignSnapshot.docs.map((snapshot) => {
      const value = snapshot.data()?.minRespondents;
      return Number.isInteger(value) ? Number(value) : 1;
    }));

    const candidates = (await Promise.all(campaignSnapshot.docs.map(async (campaign): Promise<Candidate[]> => {
      const [targetSnapshot, criterionSnapshot, ballotSnapshot] = await Promise.all([
        campaign.ref.collection("targets").get(),
        campaign.ref.collection("criteria").get(),
        campaign.ref.collection("ballots").get(),
      ]);
      const officers = new Map<string, { globalTargetId: string; displayName: string; title: string }>();
      targetSnapshot.docs.forEach((target) => {
        const data = target.data() ?? {};
        const metadata = data.metadata && typeof data.metadata === "object" ? data.metadata as Record<string, unknown> : {};
        if (metadata.source !== "global" || typeof metadata.globalTargetId !== "string" || !safeId(metadata.globalTargetId)) return;
        officers.set(target.id, {
          globalTargetId: metadata.globalTargetId,
          displayName: typeof data.displayName === "string" ? data.displayName : "Officer",
          title: typeof metadata.positionTitle === "string" ? metadata.positionTitle : "Officer",
        });
      });
      const criteria = new Map(criterionSnapshot.docs.map((criterion) => {
        const label = criterion.data()?.label;
        return [criterion.id, typeof label === "string" ? label : criterion.id];
      }));

      if (officers.size === 0) return [];

      return ballotSnapshot.docs.flatMap((ballot) => {
        const data = ballot.data() ?? {};
        if (data.state !== "submitted" || !data.answers || typeof data.answers !== "object") return [];
        return [{
          uid: ballot.id,
          campaignId: campaign.id,
          submittedAt: timestampMillis(data.submittedAt) ?? Number.MAX_SAFE_INTEGER,
          answers: data.answers as Record<string, Record<string, number>>,
          officers,
          criteria,
        }];
      });
    }))).flat();

    // A member may belong to several groups. Only their earliest submitted
    // ballot contributes to club-wide officer results for this one event.
    candidates.sort((left, right) => left.submittedAt - right.submittedAt || left.campaignId.localeCompare(right.campaignId));
    const unique = new Map<string, Candidate>();
    candidates.forEach((candidate) => {
      if (!unique.has(candidate.uid)) unique.set(candidate.uid, candidate);
    });

    const people = new Map<string, {
      displayName: string;
      title: string;
      voters: Set<string>;
      criterionLabels: Map<string, string>;
      criterionScores: Map<string, number[]>;
      allScores: number[];
    }>();
    unique.forEach((candidate) => {
      candidate.officers.forEach((officer, targetId) => {
        const person = people.get(officer.globalTargetId) ?? {
          displayName: officer.displayName,
          title: officer.title,
          voters: new Set<string>(),
          criterionLabels: new Map<string, string>(),
          criterionScores: new Map<string, number[]>(),
          allScores: [],
        };
        const targetAnswers = candidate.answers[targetId];
        if (!targetAnswers || typeof targetAnswers !== "object") return;
        let contributed = false;
        candidate.criteria.forEach((label, criterionId) => {
          const score = targetAnswers[criterionId];
          if (!Number.isInteger(score) || score < 1 || score > 10) return;
          const scores = person.criterionScores.get(criterionId) ?? [];
          scores.push(score);
          person.criterionScores.set(criterionId, scores);
          person.criterionLabels.set(criterionId, label);
          person.allScores.push(score);
          contributed = true;
        });
        if (contributed) person.voters.add(candidate.uid);
        people.set(officer.globalTargetId, person);
      });
    });

    const resultPeople: EventOfficerResult[] = [...people.entries()].map(([globalTargetId, person]) => {
      const suppressed = person.voters.size < minimumRespondents;
      return {
        globalTargetId,
        displayName: person.displayName,
        title: person.title,
        respondentCount: suppressed ? null : person.voters.size,
        overallMean: suppressed || person.allScores.length === 0
          ? null
          : person.allScores.reduce((sum, score) => sum + score, 0) / person.allScores.length,
        suppressed,
        criteria: [...person.criterionScores.entries()].map(([criterionId, scores]) => {
          // Different groups may use different criterion IDs. Suppress each
          // criterion by its own respondents, not the person's pooled voter
          // count, so a group-specific row can never expose a small slice.
          const criterionSuppressed = scores.length < minimumRespondents;
          return {
            criterionId,
            label: person.criterionLabels.get(criterionId) ?? criterionId,
            respondentCount: criterionSuppressed ? null : scores.length,
            mean: criterionSuppressed
              ? null
              : scores.reduce((sum, score) => sum + score, 0) / scores.length,
            suppressed: criterionSuppressed,
          };
        }).sort((left, right) => left.label.localeCompare(right.label)),
      };
    }).sort((left, right) => left.displayName.localeCompare(right.displayName));

    /**
     * Everyone the event scored, not only the club-wide officers.
     *
     * A group member is a target in exactly one campaign, so their average
     * comes from that group's ballots alone and needs no cross-campaign
     * deduplication -- which is the opposite of an officer, scored by every
     * group at once. The group name travels with the row to say which cohort
     * the number came from.
     */
    const groupNames = new Map<string, string>();
    const rosterIds = [...new Set(campaignSnapshot.docs
      .map((campaign) => campaign.data()?.rosterCommitteeId)
      .filter((id): id is string => safeId(id)))];
    if (rosterIds.length > 0) {
      const groups = await db.getAll(...rosterIds.map((id) => db.doc(`committees/${id}`)));
      groups.forEach((group) => {
        const name = group.data()?.name;
        if (group.exists && typeof name === "string") groupNames.set(group.id, name);
      });
    }

    const memberResults = (await Promise.all(campaignSnapshot.docs.map(async (campaign): Promise<EventPersonResult[]> => {
      const [targetSnapshot, ballotSnapshot] = await Promise.all([
        campaign.ref.collection("targets").get(),
        campaign.ref.collection("ballots").get(),
      ]);
      const ballots = ballotSnapshot.docs
        .map((ballot) => ballot.data() ?? {})
        .filter((data) => data.state === "submitted" && data.answers && typeof data.answers === "object");
      const rosterId = campaign.data()?.rosterCommitteeId;
      const groupName = safeId(rosterId) ? groupNames.get(rosterId) ?? null : null;

      return targetSnapshot.docs.flatMap((target) => {
        const data = target.data() ?? {};
        const metadata = data.metadata && typeof data.metadata === "object" ? data.metadata as Record<string, unknown> : {};
        // Officers are reported above, pooled across every group.
        if (metadata.source === "global") return [];
        const scores: number[] = [];
        const voters = new Set<string>();
        ballotSnapshot.docs.forEach((ballot) => {
          const answers = (ballot.data()?.answers ?? {}) as Record<string, Record<string, number>>;
          const cells = answers[target.id];
          if (!cells || typeof cells !== "object") return;
          let contributed = false;
          Object.values(cells).forEach((score) => {
            if (!Number.isInteger(score) || score < 1 || score > 10) return;
            scores.push(score);
            contributed = true;
          });
          if (contributed) voters.add(ballot.id);
        });
        const suppressed = voters.size < minimumRespondents;
        return [{
          id: `${campaign.id}:${target.id}`,
          displayName: typeof data.displayName === "string" ? data.displayName : "Member",
          title: typeof metadata.positionTitle === "string" ? metadata.positionTitle : "Member",
          groupName,
          kind: "member" as const,
          respondentCount: suppressed ? null : voters.size,
          overallMean: suppressed || scores.length === 0
            ? null
            : scores.reduce((sum, score) => sum + score, 0) / scores.length,
          suppressed,
        }];
      }).filter(() => ballots.length > 0);
    }))).flat();

    const everyone: EventPersonResult[] = [
      ...resultPeople.map((officer) => ({
        id: officer.globalTargetId,
        displayName: officer.displayName,
        title: officer.title,
        groupName: null,
        kind: "officer" as const,
        respondentCount: officer.respondentCount,
        overallMean: officer.overallMean,
        suppressed: officer.suppressed,
      })),
      ...memberResults.sort((left, right) =>
        (left.groupName ?? "").localeCompare(right.groupName ?? "") ||
        left.displayName.localeCompare(right.displayName)),
    ];

    const payload: EventResults = {
      eventId,
      eventTitle,
      minimumRespondents,
      uniqueRespondentCount: unique.size < minimumRespondents ? null : unique.size,
      suppressed: unique.size < minimumRespondents,
      people: resultPeople,
      everyone,
    };
    return NextResponse.json(payload);
  } catch (error) {
    return sendError(error, "event results route");
  }
}
