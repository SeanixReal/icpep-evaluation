import { NextResponse } from "next/server";
import { getAdminDb } from "../../../../../lib/server/admin";
import { effectiveCampaignStatus, safeId, timestampMillis } from "../../../../../lib/server/domain";
import {
  badRequest,
  notFound,
  requireAdminClaim,
  sendError,
  verifyBearerToken,
} from "../../../../../lib/server/http";
import type { EventNonParticipant, EventOfficerResult, EventPersonResult, EventResults } from "../../../../../lib/types";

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
    const eventEndsAt = eventSnapshot.data()?.endsAt;
    const now = new Date();
    const minimumRespondents = Math.max(3, ...campaignSnapshot.docs.map((snapshot) => {
      const value = snapshot.data()?.minRespondents;
      return Number.isInteger(value) ? Number(value) : 3;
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
    });

    /**
     * The order an administrator arranged the officers in, not the alphabet.
     *
     * That order is a deliberate act -- president first, then the ExeCom as the
     * chapter lists them -- and it is the order every group scored them in. A
     * results table that re-sorts by name is reporting the same people in an
     * order nobody chose. Anything without a stored order sorts after the ones
     * that have one, by name.
     */
    const officerOrder = new Map<string, number>();
    const officerSnapshot = await db.collection("globalTargets").get();
    officerSnapshot.docs.forEach((snapshot) => {
      const order = snapshot.data()?.order;
      officerOrder.set(snapshot.id, Number.isFinite(order) ? Number(order) : Number.MAX_SAFE_INTEGER);
    });
    const byClubOrder = (left: { globalTargetId: string; displayName: string },
      right: { globalTargetId: string; displayName: string }) => {
      const leftOrder = officerOrder.get(left.globalTargetId) ?? Number.MAX_SAFE_INTEGER;
      const rightOrder = officerOrder.get(right.globalTargetId) ?? Number.MAX_SAFE_INTEGER;
      return leftOrder - rightOrder || left.displayName.localeCompare(right.displayName);
    };
    resultPeople.sort(byClubOrder);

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

    /**
     * One administrator-only chase list for the event, replacing the separate
     * download on every group roster. The frozen voter IDs define who owed an
     * answer; a person who joined later is therefore never mislabeled as
     * missing. Removed voters stay visible with an explicit status because
     * they were eligible when the run opened but can no longer submit.
     */
    const nonParticipants = (await Promise.all(campaignSnapshot.docs.map(async (campaign): Promise<EventNonParticipant[]> => {
      // Selecting an event creates its draft campaign, but that does not mean
      // the group ever started the evaluation. Only opening freezes a roster
      // and creates a real obligation to answer. Without this check, every
      // member of a group that merely selected Welcome Week appeared in the
      // Welcome Week chase list even though their leader never opened it.
      if (timestampMillis(campaign.data()?.rosterFrozenAt) == null) return [];
      const campaignData = campaign.data() ?? {};
      // The event document is authoritative. Campaigns copy its deadline so
      // Rules can enforce it without another read, but a partial fan-out must
      // never make this report claim somebody may answer past the event clock.
      const effectiveState = effectiveCampaignStatus({
        ...campaignData,
        endsAt: eventEndsAt,
      } as never, now);
      const campaignAcceptsAnswers = effectiveState === "open";
      const rosterId = campaign.data()?.rosterCommitteeId;
      if (!safeId(rosterId)) return [];
      const [memberSnapshot, draftSnapshot, ballotSnapshot] = await Promise.all([
        db.collection(`committees/${rosterId}/members`).get(),
        campaign.ref.collection("drafts").get(),
        campaign.ref.collection("ballots").get(),
      ]);
      const members = new Map(memberSnapshot.docs.map((member) => [member.id, member.data() ?? {}]));
      const rawFrozenIds: unknown = campaign.data()?.frozenVoterIds;
      const frozenIds: string[] = Array.isArray(rawFrozenIds)
        ? (rawFrozenIds as unknown[]).filter((uid): uid is string => safeId(uid))
        : memberSnapshot.docs
          .filter((member) => member.data()?.active !== false && member.data()?.placeholder !== true)
          .map((member) => member.id);
      const submitted = new Set(ballotSnapshot.docs
        .filter((ballot) => ballot.data()?.state === "submitted")
        .map((ballot) => ballot.id));
      const started = new Set(draftSnapshot.docs.map((draft) => draft.id));
      return [...new Set(frozenIds)].flatMap((uid) => {
        if (submitted.has(uid)) return [];
        const member = members.get(uid);
        const removed = member?.active === false || !member;
        const began = started.has(uid);
        return [{
          uid,
          displayName: typeof member?.displayName === "string" ? member.displayName : "Former member",
          groupId: rosterId,
          groupName: groupNames.get(rosterId) ?? "Group",
          status: removed
            ? "removed" as const
            : began ? "in-progress" as const
              : campaignAcceptsAnswers ? "not-started" as const : "did-not-answer" as const,
          canStillAnswer: campaignAcceptsAnswers && !removed,
        }];
      });
    }))).flat().sort((left, right) =>
      left.groupName.localeCompare(right.groupName) || left.displayName.localeCompare(right.displayName));

    const memberResults = (await Promise.all(campaignSnapshot.docs.map(async (campaign): Promise<EventPersonResult[]> => {
      const [targetSnapshot, ballotSnapshot, memberCriterionSnapshot] = await Promise.all([
        campaign.ref.collection("targets").get(),
        campaign.ref.collection("ballots").get(),
        campaign.ref.collection("criteria").get(),
      ]);
      // A member's rubric is their own group's, so the labels come from the
      // campaign they were scored in rather than from the officers' rubric.
      const memberCriteria = new Map(memberCriterionSnapshot.docs.map((criterion) => {
        const label = criterion.data()?.label;
        return [criterion.id, typeof label === "string" ? label : criterion.id];
      }));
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
        const perCriterion = new Map<string, number[]>();
        ballotSnapshot.docs.forEach((ballot) => {
          const answers = (ballot.data()?.answers ?? {}) as Record<string, Record<string, number>>;
          const cells = answers[target.id];
          if (!cells || typeof cells !== "object") return;
          let contributed = false;
          Object.entries(cells).forEach(([criterionId, score]) => {
            if (!Number.isInteger(score) || score < 1 || score > 10) return;
            scores.push(score);
            perCriterion.set(criterionId, [...(perCriterion.get(criterionId) ?? []), score]);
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
          // Suppressed by its own respondents, exactly as an officer's is: a
          // criterion answered by fewer people than the threshold must not be
          // readable because the person's total cleared it.
          criteria: [...perCriterion.entries()].map(([criterionId, values]) => {
            const criterionSuppressed = values.length < minimumRespondents;
            return {
              criterionId,
              label: memberCriteria.get(criterionId) ?? criterionId,
              respondentCount: criterionSuppressed ? null : values.length,
              mean: criterionSuppressed
                ? null
                : values.reduce((sum, score) => sum + score, 0) / values.length,
              suppressed: criterionSuppressed,
            };
          }).sort((left, right) => left.label.localeCompare(right.label)),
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
        criteria: officer.criteria,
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
      nonParticipants,
    };
    return NextResponse.json(payload);
  } catch (error) {
    return sendError(error, "event results route");
  }
}
