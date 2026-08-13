import { getApps, initializeApp } from "firebase-admin/app";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { HttpsError, onCall } from "firebase-functions/v2/https";

if (getApps().length === 0) initializeApp();
const db = getFirestore();
const functionRegion = "asia-southeast1";

const validStatuses = new Set(["draft", "scheduled", "open", "paused", "closed", "archived"]);

function fail(code, message) {
  throw new HttpsError(code, message);
}

function isScore(value) {
  return Number.isInteger(value) && value >= 1 && value <= 10;
}

function sameList(left, right) {
  return Array.isArray(left) && left.length === right.length && left.every((value, index) => value === right[index]);
}

function timestampMillis(value) {
  if (!value) return null;
  if (typeof value.toMillis === "function") return value.toMillis();
  if (value instanceof Date) return value.getTime();
  return null;
}

function campaignStatusAt(campaign, nowMillis) {
  if (campaign.status === "archived") return "archived";
  const override = campaign.manualOverride ?? null;
  if (override === "closed") return "closed";
  if (override === "paused") return "paused";
  if (override === "open") return "open";
  if (campaign.status === "draft") return "draft";
  if (campaign.status === "paused") return "paused";
  if (campaign.status === "closed") return "closed";
  const start = timestampMillis(campaign.startsAt);
  const end = timestampMillis(campaign.endsAt);
  if (start !== null && nowMillis < start) return "scheduled";
  if (end !== null && nowMillis >= end) return "closed";
  if (campaign.status === "scheduled") return start === null || nowMillis >= start ? "open" : "scheduled";
  return "open";
}

function activeSnapshotRecords(snapshots) {
  return snapshots
    .map((snapshot) => ({ id: snapshot.id, ...snapshot.data() }))
    .filter((item) => item.active === true)
    .sort((left, right) => (left.order ?? left.displayOrder ?? 0) - (right.order ?? right.displayOrder ?? 0));
}

function expectedScoreKeys(targetIds, criterionIds) {
  return targetIds.flatMap((targetId) => criterionIds.map((criterionId) => `${targetId}__${criterionId}`));
}

function validateAnswers({ answers, targetIds, criterionIds }) {
  if (!answers || typeof answers !== "object" || Array.isArray(answers)) {
    fail("invalid-argument", "A ballot must contain explicit score answers.");
  }
  const targetSet = new Set(targetIds);
  const criterionSet = new Set(criterionIds);
  const expected = targetIds.length * criterionIds.length;
  const normalized = {};
  let count = 0;

  const answerTargets = Object.keys(answers);
  if (answerTargets.length !== targetIds.length || answerTargets.some((id) => !targetSet.has(id))) {
    fail("invalid-argument", "A ballot must score every active target exactly once.");
  }

  for (const targetId of targetIds) {
    const targetAnswers = answers[targetId];
    if (!targetAnswers || typeof targetAnswers !== "object" || Array.isArray(targetAnswers)) {
      fail("invalid-argument", "A ballot target is missing criterion scores.");
    }
    const targetCriteria = Object.keys(targetAnswers);
    if (targetCriteria.length !== criterionIds.length || targetCriteria.some((id) => !criterionSet.has(id))) {
      fail("invalid-argument", "A ballot must score every active criterion exactly once for each target.");
    }
    normalized[targetId] = {};
    for (const criterionId of criterionIds) {
      const score = targetAnswers[criterionId];
      if (!isScore(score)) {
        fail("invalid-argument", "Scores must be explicit integers from 1 to 10.");
      }
      normalized[targetId][criterionId] = score;
      count += 1;
    }
  }
  if (count !== expected) fail("invalid-argument", "A ballot score count does not match the campaign rubric.");
  return { normalized, count };
}

function requireAppCheck(request) {
  if (process.env.ENFORCE_APPCHECK === "true" && !request.app) {
    fail("failed-precondition", "App Check is required for ballot submission.");
  }
}

/**
 * Trusted finalisation boundary. Clients can save drafts through Firestore,
 * but only this callable can create an immutable confidential ballot. It uses
 * server time, fresh eligibility/campaign reads, exact 1–10 validation, and a
 * deterministic campaign/uid key to make retries idempotent.
 */
export const submitBallot = onCall(
  { region: functionRegion, enforceAppCheck: process.env.ENFORCE_APPCHECK === "true" },
  async (request) => {
    requireAppCheck(request);
    if (!request.auth) fail("unauthenticated", "Sign-in is required to submit a ballot.");
    const campaignId = typeof request.data?.campaignId === "string" ? request.data.campaignId : "";
    const committeeId = typeof request.data?.committeeId === "string" ? request.data.committeeId : "";
    const rubricVersion = request.data?.rubricVersion;
    if (!campaignId || !committeeId || !Number.isInteger(rubricVersion) || request.data?.reviewAcknowledged !== true) {
      fail("invalid-argument", "campaignId, committeeId, rubricVersion, and review acknowledgement are required.");
    }

    const uid = request.auth.uid;
    const campaignRef = db.doc(`campaigns/${campaignId}`);
    const profileRef = db.doc(`users/${uid}`);
    const committeeRef = db.doc(`committees/${committeeId}`);
    const ballotRef = db.doc(`campaigns/${campaignId}/ballots/${uid}`);
    const draftRef = db.doc(`campaigns/${campaignId}/drafts/${uid}`);
    return db.runTransaction(async (transaction) => {
      const campaignSnapshot = await transaction.get(campaignRef);
      const profileSnapshot = await transaction.get(profileRef);
      const committeeSnapshot = await transaction.get(committeeRef);
      const ballotSnapshot = await transaction.get(ballotRef);
      const draftSnapshot = await transaction.get(draftRef);
      if (!campaignSnapshot.exists) fail("not-found", "Campaign not found.");
      if (ballotSnapshot.exists) return { alreadySubmitted: true };
      if (!profileSnapshot.exists || profileSnapshot.data()?.role !== "member") {
        fail("permission-denied", "Only eligible members can submit.");
      }
      const profile = profileSnapshot.data();
      const campaign = campaignSnapshot.data();
      if (!committeeSnapshot.exists || committeeSnapshot.data()?.active !== true) {
        fail("permission-denied", "Your committee is not active for this campaign.");
      }
      if (typeof request.auth.token?.email !== "string" || profile.email !== request.auth.token.email.toLowerCase()) {
        fail("permission-denied", "Member profile email must match the signed-in Auth identity.");
      }
      if (!validStatuses.has(campaign.status)) fail("failed-precondition", "Campaign state is invalid.");
      if (campaign.rubricVersion !== rubricVersion) fail("failed-precondition", "This ballot uses an outdated rubric.");
      if (profile.committeeId !== committeeId || !campaign.eligibleCommitteeIds?.includes(profile.committeeId)) {
        fail("permission-denied", "You are not eligible for this campaign.");
      }
      const joinCodeSnapshot = await transaction.get(db.doc(`joinCodes/${profile.joinCodeId}`));
      const joinCode = joinCodeSnapshot.data();
      const nowMillis = Date.now();
      if (!joinCodeSnapshot.exists || joinCode?.active !== true || joinCode?.committeeId !== profile.committeeId ||
          (timestampMillis(joinCode?.expiresAt) !== null && nowMillis >= timestampMillis(joinCode.expiresAt))) {
        fail("permission-denied", "Your member enrollment is no longer active.");
      }
      if (campaignStatusAt(campaign, nowMillis) !== "open") fail("failed-precondition", "This campaign is not open.");
      if (!draftSnapshot.exists || draftSnapshot.data()?.ownerUid !== uid || draftSnapshot.data()?.state === "submitted") {
        fail("failed-precondition", "Save a draft before submitting.");
      }

      const targetRefs = (campaign.targetIds ?? []).map((id) => db.doc(`campaigns/${campaignId}/targets/${id}`));
      const criterionRefs = (campaign.criterionIds ?? []).map((id) => db.doc(`campaigns/${campaignId}/criteria/${id}`));
      const rubricSnapshots = await transaction.getAll(...targetRefs, ...criterionRefs);
      const targetSnapshots = rubricSnapshots.slice(0, targetRefs.length);
      const criterionSnapshots = rubricSnapshots.slice(targetRefs.length);
      if (targetSnapshots.length === 0 || criterionSnapshots.length === 0 || targetSnapshots.some((snapshot) => !snapshot.exists) || criterionSnapshots.some((snapshot) => !snapshot.exists)) {
        fail("failed-precondition", "Campaign targets and rubric criteria are incomplete.");
      }
      const targets = activeSnapshotRecords(targetSnapshots);
      const criteria = activeSnapshotRecords(criterionSnapshots);
      if (targets.length === 0 || targets.some((target) => !["president", "execom"].includes(target.role))) {
        fail("failed-precondition", "Campaign targets must be active President or ExeCom members.");
      }
      if (criteria.length !== 10 || criteria.some((criterion) => criterion.min !== 1 || criterion.max !== 10)) {
        fail("failed-precondition", "The active rubric must contain exactly ten 1–10 criteria.");
      }
      const targetIds = targets.map((target) => target.id);
      const criterionIds = criteria.map((criterion) => criterion.id);
      const expectedKeys = expectedScoreKeys(targetIds, criterionIds);
      if (!sameList(campaign.targetIds, targetIds) || !sameList(campaign.criterionIds, criterionIds) ||
          !sameList(campaign.expectedScoreKeys, expectedKeys)) {
        fail("failed-precondition", "Campaign rubric metadata does not match its active targets and criteria.");
      }
      const draft = draftSnapshot.data();
      if (!draft.answers || typeof draft.answers !== "object" || Array.isArray(draft.answers) ||
          draft.committeeId !== profile.committeeId ||
          draft.rubricVersion !== rubricVersion ||
          draft.defaultInitializationPolicy !== "explicit-score-10" ||
          draft.defaultInitializationVersion !== "1" || !draft.defaultInitializedAt ||
          !sameList(draft.scoreKeys, expectedKeys) || !Array.isArray(draft.touchedScoreKeys) ||
          draft.touchedScoreKeys.length > expectedKeys.length ||
          draft.touchedScoreKeys.some((key) => !expectedKeys.includes(key))) {
        fail("failed-precondition", "Draft score provenance does not match the campaign rubric.");
      }
      const { normalized, count } = validateAnswers({ answers: draft.answers, targetIds, criterionIds });

      transaction.create(ballotRef, {
        ownerUid: uid,
        committeeId: profile.committeeId,
        state: "submitted",
        answers: normalized,
        rubricVersion,
        scoreCount: count,
        scoreKeys: expectedKeys,
        touchedScoreKeys: [...new Set(draft.touchedScoreKeys)],
        reviewAcknowledgedAt: FieldValue.serverTimestamp(),
        createdAt: FieldValue.serverTimestamp(),
        submittedAt: FieldValue.serverTimestamp(),
      });
      transaction.update(draftRef, {
        state: "submitted",
        submittedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
      return { submitted: true, scoreCount: count };
    });
  },
);

function requireAdmin(request) {
  if (!request.auth) fail("unauthenticated", "Sign-in is required.");
  const token = request.auth.token ?? {};
  if (token.role !== "admin" && token.admin !== true) {
    fail("permission-denied", "Administrator access is required.");
  }
}

function aggregateForScores(scores, minRespondents) {
  const numeric = scores.filter((score) => isScore(score));
  const n = numeric.length;
  const suppressed = n < minRespondents;
  return {
    // Do not reveal exact small-cohort sizes. The suppression flag and null
    // values communicate that k was not met without disclosing near-threshold
    // participation.
    n: suppressed ? null : n,
    mean: suppressed || n === 0 ? null : numeric.reduce((sum, score) => sum + score, 0) / n,
    distribution: suppressed ? null : Object.fromEntries(
      Array.from({ length: 10 }, (_, index) => [String(index + 1), numeric.filter((score) => score === index + 1).length]),
    ),
    suppressed,
  };
}

/**
 * Return privacy-safe campaign counts and target×criterion aggregates. This
 * callable intentionally never returns ballot rows, member UIDs, or emails.
 */
export const getCampaignResults = onCall({ region: functionRegion }, async (request) => {
  requireAdmin(request);
  const campaignId = typeof request.data?.campaignId === "string" ? request.data.campaignId : "";
  if (!campaignId) fail("invalid-argument", "campaignId is required.");

  const campaignSnapshot = await db.doc(`campaigns/${campaignId}`).get();
  if (!campaignSnapshot.exists) fail("not-found", "Campaign not found.");
  const campaign = campaignSnapshot.data();
  const minRespondents = Number.isInteger(campaign.minRespondents) && campaign.minRespondents >= 5
    ? campaign.minRespondents
    : 5;
  const targetIds = Array.isArray(campaign.targetIds) ? campaign.targetIds : [];
  const criterionIds = Array.isArray(campaign.criterionIds) ? campaign.criterionIds : [];
  if (criterionIds.length !== 10 || targetIds.length === 0) {
    fail("failed-precondition", "Campaign rubric is incomplete.");
  }

  const [targetSnapshots, criterionSnapshots, usersSnapshot, committeeSnapshots, draftsSnapshot, ballotsSnapshot] = await Promise.all([
    Promise.all(targetIds.map((id) => db.doc(`campaigns/${campaignId}/targets/${id}`).get())),
    Promise.all(criterionIds.map((id) => db.doc(`campaigns/${campaignId}/criteria/${id}`).get())),
    db.collection("users").where("role", "==", "member").get(),
    Promise.all((campaign.eligibleCommitteeIds ?? []).map((id) => db.doc(`committees/${id}`).get())),
    db.collection(`campaigns/${campaignId}/drafts`).get(),
    db.collection(`campaigns/${campaignId}/ballots`).get(),
  ]);
  const targets = activeSnapshotRecords(targetSnapshots);
  const criteria = activeSnapshotRecords(criterionSnapshots);
  const resolvedTargetIds = targets.map((target) => target.id);
  const resolvedCriterionIds = criteria.map((criterion) => criterion.id);
  const resolvedScoreKeys = expectedScoreKeys(resolvedTargetIds, resolvedCriterionIds);
  if (targets.length === 0 || criteria.length !== 10 ||
      targets.some((target) => !["president", "execom"].includes(target.role)) ||
      criteria.some((criterion) => criterion.min !== 1 || criterion.max !== 10) ||
      new Set(resolvedTargetIds).size !== resolvedTargetIds.length ||
      new Set(resolvedCriterionIds).size !== resolvedCriterionIds.length ||
      !sameList(targetIds, resolvedTargetIds) || !sameList(criterionIds, resolvedCriterionIds) ||
      !sameList(campaign.expectedScoreKeys, resolvedScoreKeys)) {
    fail("failed-precondition", "Campaign rubric is incomplete or invalid.");
  }
  const eligibleCommitteeIds = new Set(committeeSnapshots.filter((snapshot) => snapshot.exists && snapshot.data()?.active === true).map((snapshot) => snapshot.id));
  const candidateProfiles = usersSnapshot.docs.map((snapshot) => snapshot.data()).filter((profile) =>
    eligibleCommitteeIds.has(profile?.committeeId) && typeof profile?.joinCodeId === "string",
  );
  const joinCodeIds = [...new Set(candidateProfiles.map((profile) => profile.joinCodeId))];
  const joinCodeSnapshots = await Promise.all(joinCodeIds.map((id) => db.doc(`joinCodes/${id}`).get()));
  const activeJoinCodes = new Map(joinCodeSnapshots.filter((snapshot) => {
    const expiresAt = timestampMillis(snapshot.data()?.expiresAt);
    return snapshot.exists && snapshot.data()?.active === true && (expiresAt === null || Date.now() < expiresAt);
  }).map((snapshot) => [snapshot.id, snapshot.data()]));
  const eligibleCount = candidateProfiles.filter((profile) =>
    activeJoinCodes.get(profile.joinCodeId)?.committeeId === profile.committeeId,
  ).length;
  // Draft IDs are deterministic by UID, so the collection count is already a
  // unique started-voter count. Do not return any draft content.
  const startedCount = draftsSnapshot.size;
  const rawSubmittedCount = ballotsSnapshot.size;
  const populationSuppressed = rawSubmittedCount < minRespondents;
  const eligibleSuppressed = eligibleCount < minRespondents;
  const startedSuppressed = startedCount < minRespondents;
  const aggregates = [];
  for (const target of targets) {
    for (const criterion of criteria) {
      const scores = ballotsSnapshot.docs.map((snapshot) => snapshot.data()?.answers?.[target.id]?.[criterion.id]);
      aggregates.push({ targetId: target.id, criterionId: criterion.id, ...aggregateForScores(scores, minRespondents) });
    }
  }
  return {
    campaignId,
    eligibleCount: eligibleSuppressed ? null : eligibleCount,
    startedCount: startedSuppressed ? null : startedCount,
    submittedCount: populationSuppressed ? null : rawSubmittedCount,
    completionRate: populationSuppressed || eligibleSuppressed || eligibleCount === 0 ? null : rawSubmittedCount / eligibleCount,
    populationSuppressed: populationSuppressed || eligibleSuppressed || startedSuppressed,
    aggregates,
    committeeAggregates: [],
  };
});
