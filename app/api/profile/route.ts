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
      const profileSnapshot = await transaction.get(profileRef);
      if (!profileSnapshot.exists) throw new ApiError(409, "Finish joining or creating a group before renaming your account.");

      transaction.update(profileRef, { displayName, updatedAt: FieldValue.serverTimestamp() });
    });

    // The private profile is authoritative. Resolve existing roster copies in
    // bounded read chunks, then update them outside the transaction so an
    // account in 500+ groups cannot exceed Firestore's transaction write cap.
    // Missing legacy roster copies are skipped rather than recreated partially.
    const membershipSnapshot = await db.collection(`users/${token.uid}/memberships`).get();
    const rosterRefs = membershipSnapshot.docs
      .map((snapshot) => snapshot.id)
      .filter(safeId)
      .map((groupId) => db.doc(`committees/${groupId}/members/${token.uid}`));
    const existingRosterRefs: typeof rosterRefs = [];
    for (let offset = 0; offset < rosterRefs.length; offset += 400) {
      const rosterSnapshots = await db.getAll(...rosterRefs.slice(offset, offset + 400));
      existingRosterRefs.push(...rosterSnapshots.filter((snapshot) => snapshot.exists).map((snapshot) => snapshot.ref));
    }
    const writer = db.bulkWriter();
    const fanoutWrites = existingRosterRefs.map((reference) => writer.update(reference, { displayName }));
    await writer.close();
    await Promise.all(fanoutWrites);

    return NextResponse.json({ displayName });
  } catch (error) {
    return sendError(error, "profile rename route");
  }
}
