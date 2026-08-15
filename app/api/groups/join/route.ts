import { FieldValue } from "firebase-admin/firestore";
import { NextResponse } from "next/server";
import type { MemberPosition } from "../../../../lib/types";
import { getAdminDb } from "../../../../lib/server/admin";
import {
  activeCommittee,
  isActiveJoinCode,
  normaliseCode,
  normaliseDisplayName,
  safeId,
  validPosition,
  validateOnboarding,
} from "../../../../lib/server/domain";
import {
  ApiError,
  badRequest,
  readJsonObject,
  requireGoogleIdentity,
  sendError,
  verifyBearerToken,
} from "../../../../lib/server/http";

export const runtime = "nodejs";

/**
 * Join one group with its code. A member may hold several groups, so this
 * route is repeatable: the first call also creates the private profile, and
 * later calls add another membership without touching the earlier ones.
 *
 * The membership under `users/{uid}` is private to the member. The roster copy
 * under the group carries no email, UID field, or other PII; its document ID is
 * the Auth UID and is protected by Firestore Rules.
 */
export async function POST(request: Request): Promise<NextResponse> {
  try {
    const token = await verifyBearerToken(request);
    const email = requireGoogleIdentity(token);
    if (typeof token.uid !== "string" || !safeId(token.uid)) {
      throw new ApiError(401, "Authentication required.");
    }

    const body = await readJsonObject(request);
    const joinCode = normaliseCode(body.joinCode);
    if (!joinCode) badRequest();
    // A name is required on the first join and ignored afterwards; the profile
    // name stays the single source for every group the member is listed in.
    const requestedName = body.displayName === undefined ? null : normaliseDisplayName(body.displayName);
    if (body.displayName !== undefined && !requestedName) badRequest();

    const db = getAdminDb();
    const joinCodeRef = db.doc(`joinCodes/${joinCode}`);
    const userRef = db.doc(`users/${token.uid}`);

    const result = await db.runTransaction(async (transaction) => {
      const joinCodeSnapshot = await transaction.get(joinCodeRef);
      if (!joinCodeSnapshot.exists) badRequest();
      const joinCodeData = joinCodeSnapshot.data() ?? {};
      if (!isActiveJoinCode({ ...joinCodeData, id: joinCode })) badRequest();

      const committeeId = typeof joinCodeData.committeeId === "string" ? joinCodeData.committeeId : "";
      if (!safeId(committeeId)) badRequest();

      // The reusable group owns the current event pointer. A join code keeps
      // its original campaign only as a migration fallback, so event selection
      // never has to fan out writes across codes or existing memberships.
      const committeeRef = db.doc(`committees/${committeeId}`);
      const committeeSnapshot = await transaction.get(committeeRef);
      if (!committeeSnapshot.exists || !activeCommittee(committeeSnapshot.data())) badRequest();
      const committee = committeeSnapshot.data() ?? {};
      const campaignId = safeId(committee.campaignId)
        ? committee.campaignId
        : typeof joinCodeData.campaignId === "string" && safeId(joinCodeData.campaignId)
          ? joinCodeData.campaignId
          : "";
      if (!campaignId) badRequest();

      const membershipRef = db.doc(`users/${token.uid}/memberships/${committeeId}`);
      const rosterRef = db.doc(`committees/${committeeId}/members/${token.uid}`);
      const [campaignSnapshot, userSnapshot, membershipSnapshot, rosterSnapshot] =
        await transaction.getAll(
          db.doc(`campaigns/${campaignId}`),
          userRef,
          membershipRef,
          rosterRef,
        );

      if (!campaignSnapshot.exists) badRequest();
      const campaign = campaignSnapshot.data() ?? {};
      if (!Array.isArray(campaign.eligibleCommitteeIds) ||
          !campaign.eligibleCommitteeIds.includes(committeeId)) badRequest();

      const existingProfile = userSnapshot.exists ? (userSnapshot.data() ?? {}) : null;
      if (existingProfile && existingProfile.role !== "member") {
        throw new ApiError(409, "Request cannot be completed.");
      }
      // The established profile name wins. A later join supplying a different
      // name must not rewrite the shared profile, which would leave earlier
      // group rosters under the old name and weaken name-based deduplication
      // against the club-wide roster.
      const displayName = normaliseDisplayName(existingProfile?.displayName) ?? requestedName;
      if (!displayName) badRequest();
      const validation = validateOnboarding({ fullName: displayName, email, joinCode });
      if (!validation.ok || !validation.value) badRequest();

      const existingRoster = rosterSnapshot.exists ? (rosterSnapshot.data() ?? {}) : null;
      const position: MemberPosition = validPosition(existingRoster?.position)
        ? existingRoster.position
        : "member";
      const photoURL = typeof token.picture === "string" && /^https:\/\//.test(token.picture)
        ? token.picture.slice(0, 2048)
        : null;
      const groupName = typeof committee.name === "string"
        ? String(committee.name).slice(0, 200)
        : committeeId;

      transaction.set(userRef, {
        displayName,
        email,
        role: "member",
        photoURL,
        authProvider: "google.com",
        // Kept for operator convenience only. `memberships` is authoritative.
        committeeId,
        joinCodeId: joinCode,
        createdAt: existingProfile?.createdAt ?? FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      }, { merge: true });
      transaction.set(membershipRef, {
        groupId: committeeId,
        groupName,
        campaignId,
        position,
        joinedByCodeId: joinCode,
        active: true,
        joinedAt: membershipSnapshot.exists
          ? (membershipSnapshot.data()?.joinedAt ?? FieldValue.serverTimestamp())
          : FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
      transaction.set(rosterRef, {
        displayName,
        position,
        active: true,
        joinedAt: existingRoster?.joinedAt ?? FieldValue.serverTimestamp(),
        joinedByCodeId: joinCode,
      });

      return {
        group: { id: committeeId, name: groupName, campaignId },
        membership: { groupId: committeeId, groupName, campaignId, position, active: true,
          joinedByCodeId: joinCode },
        // A member who joins after the roster is frozen still scores everyone,
        // but is not on this round's list of people being scored.
        joinedAfterFreeze: Boolean(campaign.rosterFrozenAt),
        alreadyJoined: membershipSnapshot.exists,
      };
    });

    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    return sendError(error, "group join route");
  }
}
