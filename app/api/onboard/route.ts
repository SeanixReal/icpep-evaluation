import { FieldValue } from "firebase-admin/firestore";
import { NextResponse } from "next/server";
import type { MemberPosition } from "../../../lib/types";
import { getAdminDb } from "../../../lib/server/admin";
import {
  activeCommittee,
  isActiveJoinCode,
  normaliseCode,
  normaliseDisplayName,
  safeId,
  validPosition,
  validateOnboarding,
} from "../../../lib/server/domain";
import {
  ApiError,
  badRequest,
  readJsonObject,
  requireGoogleIdentity,
  sendError,
  verifyBearerToken,
} from "../../../lib/server/http";

export const runtime = "nodejs";

/**
 * Complete Google account enrollment against a Teams-style group code.
 *
 * The user profile is private and contains the verified email. The nested
 * committee membership intentionally contains no email, UID field, or other
 * PII; its document ID is the Auth UID and is protected by Firestore Rules.
 */
export async function POST(request: Request): Promise<NextResponse> {
  try {
    const token = await verifyBearerToken(request);
    const email = requireGoogleIdentity(token);
    if (typeof token.uid !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(token.uid)) {
      throw new ApiError(401, "Authentication required.");
    }

    const body = await readJsonObject(request);
    const displayName = normaliseDisplayName(body.displayName);
    const joinCode = normaliseCode(body.joinCode);
    if (!displayName || !joinCode) badRequest();

    // Reuse the domain validation so server and client agree on length and
    // normalization rules. Password is intentionally omitted for Google.
    const validation = validateOnboarding({ fullName: displayName, email, joinCode });
    if (!validation.ok || !validation.value) badRequest();

    const db = getAdminDb();
    const joinCodeRef = db.doc(`joinCodes/${joinCode}`);
    const userRef = db.doc(`users/${token.uid}`);

    const result = await db.runTransaction(async (transaction) => {
      const joinCodeSnapshot = await transaction.get(joinCodeRef);
      if (!joinCodeSnapshot.exists) badRequest();
      const joinCodeData = joinCodeSnapshot.data() ?? {};
      if (!isActiveJoinCode({ ...joinCodeData, id: joinCode })) badRequest();

      const committeeId = typeof joinCodeData.committeeId === "string" ? joinCodeData.committeeId : "";
      const campaignId = typeof joinCodeData.campaignId === "string" ? joinCodeData.campaignId : "";
      if (!safeId(committeeId) || !safeId(campaignId)) badRequest();

      const committeeSnapshot = await transaction.get(db.doc(`committees/${committeeId}`));
      const campaignSnapshot = await transaction.get(db.doc(`campaigns/${campaignId}`));
      const userSnapshot = await transaction.get(userRef);
      const membershipRef = db.doc(`committees/${committeeId}/members/${token.uid}`);
      const membershipSnapshot = await transaction.get(membershipRef);
      if (!committeeSnapshot.exists || !activeCommittee(committeeSnapshot.data())) badRequest();
      if (!campaignSnapshot.exists) badRequest();

      const campaign = campaignSnapshot.data() ?? {};
      const eligibleCommitteeIds = campaign.eligibleCommitteeIds;
      if (!Array.isArray(eligibleCommitteeIds) || !eligibleCommitteeIds.includes(committeeId)) badRequest();

      const existingProfile = userSnapshot.exists ? (userSnapshot.data() ?? {}) : null;
      if (existingProfile && existingProfile.role !== "member") {
        throw new ApiError(409, "Request cannot be completed.");
      }
      if (existingProfile &&
          (existingProfile.committeeId !== committeeId || existingProfile.joinCodeId !== joinCode)) {
        throw new ApiError(409, "Request cannot be completed.");
      }

      const existingMembership = membershipSnapshot.exists ? (membershipSnapshot.data() ?? {}) : null;
      if (existingMembership && existingMembership.joinedByCodeId !== joinCode) {
        throw new ApiError(409, "Request cannot be completed.");
      }
      const position: MemberPosition = validPosition(existingMembership?.position)
        ? existingMembership.position
        : "member";
      const photoURL = typeof token.picture === "string" && /^https:\/\//.test(token.picture)
        ? token.picture.slice(0, 2048)
        : null;

      transaction.set(userRef, {
        displayName,
        email,
        role: "member",
        committeeId,
        joinCodeId: joinCode,
        photoURL,
        authProvider: "google.com",
        createdAt: existingProfile?.createdAt ?? FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
      transaction.set(membershipRef, {
        displayName,
        position,
        active: true,
        joinedAt: existingMembership?.joinedAt ?? FieldValue.serverTimestamp(),
        joinedByCodeId: joinCode,
      });

      return {
        profile: { displayName, email, role: "member" as const, committeeId, joinCodeId: joinCode,
          authProvider: "google.com" as const, photoURL },
        membership: { displayName, position, active: true, joinedByCodeId: joinCode },
      };
    });

    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    return sendError(error, "onboard route");
  }
}
