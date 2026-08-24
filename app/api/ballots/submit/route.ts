import { FieldValue } from "firebase-admin/firestore";
import { NextResponse } from "next/server";
import type { BallotAnswers, CampaignTarget, RubricCriterion } from "../../../../lib/types";
import { getAdminDb } from "../../../../lib/server/admin";
import {
  ACCEPTED_DEFAULT_SCORE_POLICIES,
  activeCampaignTargets,
  activeRubricCriteria,
  effectiveCampaignStatus,
  expectedKeys,
  profileAnswers,
  sameList,
  safeId,
  timestampMillis,
  validateBallot,
  validPosition,
} from "../../../../lib/server/domain";
import {
  ApiError,
  badRequest,
  conflict,
  notFound,
  readJsonObject,
  requireGoogleIdentity,
  sendError,
  verifyBearerToken,
} from "../../../../lib/server/http";

export const runtime = "nodejs";

function isInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value);
}

function sameAnswersShape(value: unknown, targets: readonly CampaignTarget[], criteria: readonly RubricCriterion[]): value is BallotAnswers {
  if (!profileAnswers(value)) return false;
  const result = validateBallot(targets, criteria, value as Partial<BallotAnswers>);
  return result.ok && Boolean(result.normalizedAnswers);
}

/**
 * Trusted finalization boundary for one immutable campaign ballot. The
 * campaign/eligibility/rubric reads and deterministic ballot create happen in
 * one Firestore transaction, so retries are safe and cannot duplicate votes.
 */
export async function POST(request: Request): Promise<NextResponse> {
  try {
    const token = await verifyBearerToken(request);
    const email = requireGoogleIdentity(token);
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(token.uid)) throw new ApiError(401, "Authentication required.");
    const body = await readJsonObject(request);
    const campaignId = typeof body.campaignId === "string" ? body.campaignId.trim() : "";
    const committeeId = typeof body.committeeId === "string" ? body.committeeId.trim() : "";
    const rubricVersion = body.rubricVersion;
    if (!safeId(campaignId) || !safeId(committeeId) || !isInteger(rubricVersion) || body.reviewAcknowledged !== true) {
      badRequest();
    }

    const db = getAdminDb();
    const campaignRef = db.doc(`campaigns/${campaignId}`);
    const profileRef = db.doc(`users/${token.uid}`);
    const committeeRef = db.doc(`committees/${committeeId}`);
    const ballotRef = db.doc(`campaigns/${campaignId}/ballots/${token.uid}`);
    const draftRef = db.doc(`campaigns/${campaignId}/drafts/${token.uid}`);
    const now = new Date();

    const result = await db.runTransaction(async (transaction) => {
      const campaignSnapshot = await transaction.get(campaignRef);
      const profileSnapshot = await transaction.get(profileRef);
      const committeeSnapshot = await transaction.get(committeeRef);
      const ballotSnapshot = await transaction.get(ballotRef);
      const draftSnapshot = await transaction.get(draftRef);
      if (!campaignSnapshot.exists) notFound();
      // Deterministic idempotence is intentionally checked before eligibility
      // so a retried response remains successful after a transient token state.
      if (ballotSnapshot.exists) return { alreadySubmitted: true as const };
      if (!profileSnapshot.exists || profileSnapshot.data()?.role !== "member") {
        throw new ApiError(403, "Only eligible members can submit.");
      }
      const profile = profileSnapshot.data() ?? {};
      if (!committeeSnapshot.exists || committeeSnapshot.data()?.active !== true) {
        throw new ApiError(403, "Only eligible members can submit.");
      }
      if (profile.authProvider !== "google.com" || profile.email !== email) {
        throw new ApiError(403, "Only eligible members can submit.");
      }
      const campaign = campaignSnapshot.data() ?? {};
      if (!(["draft", "scheduled", "open", "paused", "closed", "archived"] as unknown[]).includes(campaign.status)) {
        conflict();
      }
      if (!Array.isArray(campaign.eligibleCommitteeIds) || !campaign.eligibleCommitteeIds.includes(committeeId)) {
        throw new ApiError(403, "Only eligible members can submit.");
      }
      if (campaign.rubricVersion !== rubricVersion) {
        conflict();
      }
      let authoritativeEndsAt = campaign.endsAt;
      if (safeId(campaign.eventId)) {
        const eventSnapshot = await transaction.get(db.doc(`events/${campaign.eventId}`));
        authoritativeEndsAt = eventSnapshot.data()?.endsAt;
        const eventEndsAt = timestampMillis(authoritativeEndsAt);
        if (!eventSnapshot.exists || (eventEndsAt != null && now.getTime() >= eventEndsAt)) {
          throw new ApiError(409, "This event's closing date has passed. Your saved draft was not submitted.");
        }
      }
      if (effectiveCampaignStatus({ ...campaign, endsAt: authoritativeEndsAt } as never, now) !== "open") {
        conflict();
      }

      // Eligibility comes from active enrollment in the campaign's group.
      // membership.campaignId is only a dashboard hint: changing the group's
      // current event must not invalidate a still-open or historical campaign.
      const rosterRef = db.doc(`committees/${committeeId}/members/${token.uid}`);
      const membershipRef = db.doc(`users/${token.uid}/memberships/${committeeId}`);
      const [rosterSnapshot, membershipSnapshot] = await transaction.getAll(rosterRef, membershipRef);
      const roster = rosterSnapshot.data() ?? {};
      const membership = membershipSnapshot.data() ?? {};
      if (!rosterSnapshot.exists || roster.active !== true ||
          !membershipSnapshot.exists || membership.active !== true ||
          membership.groupId !== committeeId) {
        throw new ApiError(403, "Only eligible members can submit.");
      }
      // And on the roster this run actually froze. Being a member today is not
      // the same as having been one when the evaluation opened: somebody who
      // joined afterwards is scored by nobody, so a ballot from them is a
      // voice in a room they are not in. Campaigns frozen before this field
      // existed carry no list and keep their old behaviour.
      const frozenVoterIds = Array.isArray(campaign.frozenVoterIds)
        ? campaign.frozenVoterIds.filter((uid: unknown): uid is string => typeof uid === "string")
        : null;
      if (frozenVoterIds && !frozenVoterIds.includes(token.uid)) {
        throw new ApiError(403, "This evaluation opened before you joined, so it is not yours to answer. You will be included in the next one.");
      }

      if (!draftSnapshot.exists) conflict();
      const draft = draftSnapshot.data() ?? {};
      if (draft.ownerUid !== token.uid || draft.committeeId !== committeeId || draft.state === "submitted" ||
          draft.state !== "draft" || draft.rubricVersion !== rubricVersion || !profileAnswers(draft.answers) ||
          // A draft started before the default moved down the scale still
          // carries the old policy. Rejecting it here would discard work that
          // is otherwise complete and valid.
          !ACCEPTED_DEFAULT_SCORE_POLICIES.includes(draft.defaultInitializationPolicy) ||
          draft.defaultInitializationVersion !== "1" ||
          !draft.defaultInitializedAt || !Array.isArray(draft.touchedScoreKeys)) {
        conflict();
      }

      const targetIds = Array.isArray(campaign.targetIds) ? campaign.targetIds : [];
      const criterionIds = Array.isArray(campaign.criterionIds) ? campaign.criterionIds : [];
      if (targetIds.length === 0 || criterionIds.length === 0 ||
          targetIds.some((id: unknown) => !safeId(id)) || criterionIds.some((id: unknown) => !safeId(id))) {
        conflict();
      }
      const targetRefs = targetIds.map((id: string) => db.doc(`campaigns/${campaignId}/targets/${id}`));
      const criterionRefs = criterionIds.map((id: string) => db.doc(`campaigns/${campaignId}/criteria/${id}`));
      const rubricSnapshots = await transaction.getAll(...targetRefs, ...criterionRefs);
      const targetSnapshots = rubricSnapshots.slice(0, targetRefs.length);
      const criterionSnapshots = rubricSnapshots.slice(targetRefs.length);
      if (targetSnapshots.some((snapshot) => !snapshot.exists) || criterionSnapshots.some((snapshot) => !snapshot.exists)) {
        conflict();
      }
      const targets = targetSnapshots.map((snapshot) => ({ id: snapshot.id, ...snapshot.data() }) as CampaignTarget);
      const criteria = criterionSnapshots.map((snapshot) => ({ id: snapshot.id, ...snapshot.data() }) as RubricCriterion);
      const activeTargets = activeCampaignTargets(targets);
      const activeCriteria = activeRubricCriteria(criteria);
      if (activeTargets.length === 0 || activeCriteria.length !== criterionIds.length ||
          activeTargets.some((target) => !validPosition(target.role)) ||
          activeCriteria.some((criterion) => criterion.min !== 1 || !Number.isInteger(criterion.max))) {
        conflict();
      }
      const resolvedTargetIds = activeTargets.map((target) => target.id);
      const resolvedCriterionIds = activeCriteria.map((criterion) => criterion.id);
      const scoreKeys = expectedKeys(activeTargets, activeCriteria);
      if (!sameList(targetIds, resolvedTargetIds) || !sameList(criterionIds, resolvedCriterionIds) ||
          !sameList(campaign.expectedScoreKeys, scoreKeys) || !sameList(draft.scoreKeys, scoreKeys) ||
          draft.touchedScoreKeys.length > scoreKeys.length ||
          draft.touchedScoreKeys.some((key: unknown) => typeof key !== "string" || !scoreKeys.includes(key))) {
        conflict();
      }
      if (!sameAnswersShape(draft.answers, activeTargets, activeCriteria)) conflict();
      const normalizedAnswers = validateBallot(activeTargets, activeCriteria, draft.answers as Partial<BallotAnswers>).normalizedAnswers;
      if (!normalizedAnswers) conflict();

      transaction.create(ballotRef, {
        ownerUid: token.uid,
        committeeId,
        state: "submitted",
        answers: normalizedAnswers,
        rubricVersion,
        scoreCount: scoreKeys.length,
        scoreKeys,
        touchedScoreKeys: [...new Set(draft.touchedScoreKeys as string[])],
        reviewAcknowledgedAt: FieldValue.serverTimestamp(),
        createdAt: FieldValue.serverTimestamp(),
        submittedAt: FieldValue.serverTimestamp(),
      });
      transaction.update(draftRef, {
        state: "submitted",
        submittedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
      return { submitted: true as const, scoreCount: scoreKeys.length };
    });

    /**
     * Close it once everybody has answered.
     *
     * Otherwise an evaluation stays open until somebody remembers to end it,
     * and the group waits on a leader who has no reason to check. The
     * decision is unambiguous: when there is nobody left who could submit,
     * the evaluation is over.
     *
     * Counted from the roster rather than the frozen figure alone, because a
     * placeholder claimed after the freeze adds a voter the freeze never knew
     * about, and closing while they still owe an answer would lock them out.
     * Best-effort and outside the transaction: a ballot that is safely stored
     * must not fail because the closing write did.
     */
    let autoClosed = false;
    if (result.submitted) {
      try {
        const [ballotSnapshot, rosterSnapshot, freshCampaign] = await Promise.all([
          db.collection(`campaigns/${campaignId}/ballots`).get(),
          db.collection(`committees/${committeeId}/members`).where("active", "==", true).get(),
          campaignRef.get(),
        ]);
        const voters = rosterSnapshot.docs.filter((member) => member.data()?.placeholder !== true).length;
        const frozen = Number.isInteger(freshCampaign.data()?.eligibleVoterCount)
          ? Number(freshCampaign.data()?.eligibleVoterCount)
          : 0;
        const expected = Math.max(voters, frozen);
        const stillOpen = effectiveCampaignStatus(freshCampaign.data() as never, new Date()) === "open";
        if (stillOpen && expected > 0 && ballotSnapshot.size >= expected) {
          await campaignRef.update({
            status: "closed",
            manualOverride: "closed",
            updatedAt: FieldValue.serverTimestamp(),
          });
          autoClosed = true;
        }
      } catch {
        // The ballot is in. A leader can still close it by hand.
      }
    }

    return NextResponse.json({ ...result, autoClosed }, { status: 200 });
  } catch (error) {
    return sendError(error, "ballot submit route");
  }
}
