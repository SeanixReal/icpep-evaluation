import { NextResponse } from "next/server";
import type { BallotWithCommittee, CampaignTarget, RubricCriterion } from "../../../../../lib/types";
import { getAdminDb } from "../../../../../lib/server/admin";
import {
  privacySafeMetrics,
  safeId,
  validateActiveRubric,
} from "../../../../../lib/server/domain";
import {
  ApiError,
  conflict,
  notFound,
  requireAdminOrGroupOwner,
  sendError,
  verifyBearerToken,
} from "../../../../../lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ campaignId: string }> | { campaignId: string } };

/**
 * Privacy-safe campaign results for the group's leader or an administrator. No
 * raw ballot rows, UIDs, names, emails, or membership details leave this route.
 *
 * Scores stay suppressed below the campaign threshold. Participation counts
 * (`progress`) are returned unsuppressed because a leader has to know whether
 * the group has finished before closing, and a count of submissions reveals no
 * score. Who submitted is never returned.
 */
export async function GET(_request: Request, context: RouteContext): Promise<NextResponse> {
  try {
    const token = await verifyBearerToken(_request);
    const { campaignId } = await context.params;
    if (!safeId(campaignId)) throw new ApiError(400, "Invalid request.");

    const db = getAdminDb();
    const campaignSnapshot = await db.doc(`campaigns/${campaignId}`).get();
    if (!campaignSnapshot.exists) notFound();
    const campaign = campaignSnapshot.data() ?? {};

    const ownerGroupId = safeId(campaign.rosterCommitteeId)
      ? campaign.rosterCommitteeId
      : Array.isArray(campaign.eligibleCommitteeIds) && campaign.eligibleCommitteeIds.length === 1 &&
        safeId(campaign.eligibleCommitteeIds[0])
        ? campaign.eligibleCommitteeIds[0]
        : null;
    if (!ownerGroupId) conflict();
    const ownerGroupSnapshot = await db.doc(`committees/${ownerGroupId}`).get();
    if (!ownerGroupSnapshot.exists) notFound();
    requireAdminOrGroupOwner(token, ownerGroupSnapshot.data()?.ownerUid);

    const targetIds = Array.isArray(campaign.targetIds) ? campaign.targetIds : [];
    const criterionIds = Array.isArray(campaign.criterionIds) ? campaign.criterionIds : [];
    if (targetIds.length === 0 || criterionIds.length !== 10 ||
        targetIds.some((id: unknown) => !safeId(id)) || criterionIds.some((id: unknown) => !safeId(id))) {
      conflict();
    }

    const [targetSnapshots, criterionSnapshots] = await Promise.all([
      db.getAll(...targetIds.map((id: string) => db.doc(`campaigns/${campaignId}/targets/${id}`))),
      db.getAll(...criterionIds.map((id: string) => db.doc(`campaigns/${campaignId}/criteria/${id}`))),
    ]);
    if (targetSnapshots.some((snapshot) => !snapshot.exists) || criterionSnapshots.some((snapshot) => !snapshot.exists)) {
      conflict();
    }
    const targets = targetSnapshots.map((snapshot) => ({ id: snapshot.id, ...snapshot.data() }) as CampaignTarget);
    const criteria = criterionSnapshots.map((snapshot) => ({ id: snapshot.id, ...snapshot.data() }) as RubricCriterion);
    const rubric = validateActiveRubric(targets, criteria, campaign);
    if (!rubric) conflict();

    const eligibleCommitteeIds = Array.isArray(campaign.eligibleCommitteeIds)
      ? campaign.eligibleCommitteeIds.filter((id: unknown): id is string => safeId(id))
      : [];
    if (eligibleCommitteeIds.length === 0) conflict();

    // Frozen campaign activity is historical authority. Current membership
    // campaign pointers change when the reusable group selects its next event
    // and must never erase valid drafts or ballots from this result.
    const memberSnapshots = await Promise.all(eligibleCommitteeIds.map(async (committeeId) => ({
      committeeId,
      snapshot: await db.collection(`committees/${committeeId}/members`).where("active", "==", true).get(),
    })));
    const currentRosterUids = new Set(memberSnapshots.flatMap(({ snapshot }) =>
      snapshot.docs.map((member) => member.id)));

    const [draftSnapshot, ballotSnapshot] = await Promise.all([
      db.collection(`campaigns/${campaignId}/drafts`).get(),
      db.collection(`campaigns/${campaignId}/ballots`).get(),
    ]);
    const submittedBallotSnapshots = ballotSnapshot.docs.filter((snapshot) => {
      const data = snapshot.data() ?? {};
      return data.state === "submitted" &&
        (typeof data.committeeId !== "string" || eligibleCommitteeIds.includes(data.committeeId));
    });
    const ballots: BallotWithCommittee[] = submittedBallotSnapshots
      .map((snapshot) => {
        const data = snapshot.data() ?? {};
        return {
          answers: data.answers,
          committeeId: typeof data.committeeId === "string"
            ? data.committeeId
            : eligibleCommitteeIds[0],
        } as BallotWithCommittee;
      });
    const startedUids = new Set(draftSnapshot.docs.filter((snapshot) => {
      const committeeId = snapshot.data()?.committeeId;
      return typeof committeeId !== "string" || eligibleCommitteeIds.includes(committeeId);
    }).map((snapshot) => snapshot.id));
    const observedVoterUids = new Set([
      ...startedUids,
      ...submittedBallotSnapshots.map((snapshot) => snapshot.id),
    ]);
    const frozenEligibleCount = Number.isInteger(campaign.eligibleVoterCount) && campaign.eligibleVoterCount > 0
      ? Number(campaign.eligibleVoterCount)
      : null;
    const eligibleCount = frozenEligibleCount == null
      ? Math.max(currentRosterUids.size, observedVoterUids.size)
      : Math.max(frozenEligibleCount, observedVoterUids.size);
    const startedCount = startedUids.size;
    const minRespondents = Number.isInteger(campaign.minRespondents) && campaign.minRespondents >= 5
      ? campaign.minRespondents
      : 5;
    const metrics = privacySafeMetrics(
      rubric.targets,
      rubric.criteria,
      ballots,
      { eligibleCount, startedCount },
      minRespondents,
    );
    return NextResponse.json({
      campaignId,
      ...metrics,
      // Participation only, so a leader can tell whether the group has
      // finished. Carries no score and never names a respondent.
      progress: {
        eligible: eligibleCount,
        started: startedCount,
        submitted: ballots.length,
      },
    });
  } catch (error) {
    return sendError(error, "campaign results route");
  }
}
