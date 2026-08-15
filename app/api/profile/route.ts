import { FieldValue } from "firebase-admin/firestore";
import { NextResponse } from "next/server";
import { validateOnboarding } from "../../../lib/evaluation";
import { getAdminDb } from "../../../lib/server/admin";
import { safeId } from "../../../lib/server/domain";
import {
  ApiError,
  badRequest,
  readJsonObject,
  requireGoogleIdentity,
  sendError,
  verifyBearerToken,
} from "../../../lib/server/http";

export const runtime = "nodejs";

/** Rename the signed-in account and every reusable group roster copy. */
export async function POST(request: Request): Promise<NextResponse> {
  try {
    const token = await verifyBearerToken(request);
    const email = requireGoogleIdentity(token);
    const body = await readJsonObject(request);
    const validation = validateOnboarding({
      fullName: typeof body.displayName === "string" ? body.displayName : "",
      email,
      // Profile renaming has no invite input, but shares onboarding's full-name
      // validation and normalization contract.
      joinCode: "PROFILE",
    });
    if (!validation.ok || !validation.value) badRequest();
    const displayName = validation.value.fullName;

    const db = getAdminDb();
    const profileRef = db.doc(`users/${token.uid}`);
    await db.runTransaction(async (transaction) => {
      const membershipSnapshot = await transaction.get(db.collection(`users/${token.uid}/memberships`));
      const rosterRefs = membershipSnapshot.docs
        .map((snapshot) => snapshot.id)
        .filter(safeId)
        .map((groupId) => db.doc(`committees/${groupId}/members/${token.uid}`));
      const [profileSnapshot, ...rosterSnapshots] = await transaction.getAll(profileRef, ...rosterRefs);
      if (!profileSnapshot.exists) throw new ApiError(409, "Finish joining or creating a group before renaming your account.");

      transaction.update(profileRef, { displayName, updatedAt: FieldValue.serverTimestamp() });
      rosterSnapshots.forEach((snapshot) => {
        if (snapshot.exists) transaction.update(snapshot.ref, { displayName });
      });
    });

    return NextResponse.json({ displayName });
  } catch (error) {
    return sendError(error, "profile rename route");
  }
}
