import { NextResponse } from "next/server";
import type { BallotWithCommittee, CampaignTarget, RubricCriterion } from "../../../../../lib/types";
import { getAdminDb } from "../../../../../lib/server/admin";
import {
  activeCommittee,
  isActiveJoinCode,
  privacySafeMetrics,
  safeId,
  validateActiveRubric,
} from "../../../../../lib/server/domain";
import {
  ApiError,
  conflict,
  notFound,
  requireAdminClaim,
  sendError,
  verifyBearerToken,
} from "../../../../../lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ campaignId: string }> | { campaignId: string } };

/**
 * Admin-only privacy-safe campaign results. No raw ballot rows, UIDs, names,
 * emails, or committee membership details leave this route.
 */
export async function GET(_request: Request, context: RouteContext): Promise<NextResponse> {
  try {
    const token = await verifyBearerToken(_request);
    requireAdminClaim(token);
    const { campaignId } = await context.params;
    if (!safeId(campaignId)) throw new ApiError(400, "Invalid request.");

    const db = getAdminDb();
    const campaignSnapshot = await db.doc(`campaigns/${campaignId}`).get();
    if (!campaignSnapshot.exists) notFound();
    const campaign = campaignSnapshot.data() ?? {};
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

    const [committeeSnapshots, codeSnapshot] = await Promise.all([
      db.getAll(...eligibleCommitteeIds.map((id) => db.doc(`committees/${id}`))),
      db.collection("joinCodes").where("campaignId", "==", campaignId).get(),
    ]);
    const activeCommittees = new Set(committeeSnapshots
      .filter((snapshot) => snapshot.exists && activeCommittee(snapshot.data()))
      .map((snapshot) => snapshot.id));
    const codeIdsByCommittee = new Map<string, Set<string>>();
    for (const snapshot of codeSnapshot.docs) {
      const code = snapshot.data();
      if (code.active !== true || !isActiveJoinCode({ ...code, id: snapshot.id }) || !activeCommittees.has(code.committeeId)) continue;
      const set = codeIdsByCommittee.get(code.committeeId) ?? new Set<string>();
      set.add(snapshot.id);
      codeIdsByCommittee.set(code.committeeId, set);
    }

    const memberSnapshots = await Promise.all([...activeCommittees].map(async (committeeId) => ({
      committeeId,
      snapshot: await db.collection(`committees/${committeeId}/members`).where("active", "==", true).get(),
    })));
    const rosterCandidates = memberSnapshots.flatMap(({ committeeId, snapshot }) => {
      const codes = codeIdsByCommittee.get(committeeId) ?? new Set<string>();
      return snapshot.docs
        .filter((member) => codes.has(member.data()?.joinedByCodeId))
        .map((member) => ({ uid: member.id, committeeId, joinCodeId: member.data()?.joinedByCodeId }));
    });
    const profileSnapshots = rosterCandidates.length
      ? await db.getAll(...rosterCandidates.map(({ uid }) => db.doc(`users/${uid}`)))
      : [];
    const eligibleUidToCommittee = new Map<string, string>();
    rosterCandidates.forEach((candidate, index) => {
      const profileSnapshot = profileSnapshots[index];
      const profile = profileSnapshot?.data() ?? {};
      const validCode = codeIdsByCommittee.get(candidate.committeeId)?.has(candidate.joinCodeId);
      if (profileSnapshot?.exists && profile.role === "member" && profile.authProvider === "google.com" &&
          profile.committeeId === candidate.committeeId && profile.joinCodeId === candidate.joinCodeId && validCode) {
        eligibleUidToCommittee.set(candidate.uid, candidate.committeeId);
      }
    });

    const [draftSnapshot, ballotSnapshot] = await Promise.all([
      db.collection(`campaigns/${campaignId}/drafts`).get(),
      db.collection(`campaigns/${campaignId}/ballots`).get(),
    ]);
    const ballots: BallotWithCommittee[] = ballotSnapshot.docs
      .filter((snapshot) => eligibleUidToCommittee.has(snapshot.id) && snapshot.data()?.state === "submitted")
      .map((snapshot) => {
        const data = snapshot.data() ?? {};
        return {
          answers: data.answers,
          committeeId: typeof data.committeeId === "string"
            ? data.committeeId
            : eligibleUidToCommittee.get(snapshot.id) ?? "unknown",
        } as BallotWithCommittee;
      });
    const startedCount = draftSnapshot.docs.filter((snapshot) => eligibleUidToCommittee.has(snapshot.id)).length;
    const minRespondents = Number.isInteger(campaign.minRespondents) && campaign.minRespondents >= 5
      ? campaign.minRespondents
      : 5;
    const metrics = privacySafeMetrics(
      rubric.targets,
      rubric.criteria,
      ballots,
      { eligibleCount: eligibleUidToCommittee.size, startedCount },
      minRespondents,
    );
    return NextResponse.json({ campaignId, ...metrics });
  } catch (error) {
    return sendError(error, "campaign results route");
  }
}
