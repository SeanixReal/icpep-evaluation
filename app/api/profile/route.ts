import { FieldValue } from "firebase-admin/firestore";
import { NextResponse } from "next/server";
import { validateOnboarding } from "../../../lib/evaluation";
import { getAdminDb } from "../../../lib/server/admin";
import { reconcilePendingOfficerLink } from "../../../lib/server/officer-links";
import { safeId } from "../../../lib/server/domain";
import {
  badRequest,
  readJsonObject,
  requireGoogleIdentity,
  sendError,
  verifyBearerToken,
} from "../../../lib/server/http";

export const runtime = "nodejs";

/**
 * Set the signed-in account's name, creating the profile if this is the first
 * time, and carry the name into every reusable group roster copy.
 *
 * Naming yourself used to be impossible until you had joined or created a
 * group, because the join API was the only thing that wrote a profile. That
 * made "who are you" a side effect of "which group are you in", so anyone who
 * signed in without a code was stuck with no way forward and no name — and was
 * invisible to administrators, since the directory had nothing to list.
 */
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
    // An administrator may have recorded this address against a club-wide
    // officer before its person ever signed in. This is the moment that
    // becomes a real link. Best-effort: it must never block onboarding.
    await reconcilePendingOfficerLink(db, { uid: token.uid, email });
    const profileRef = db.doc(`users/${token.uid}`);
    let created = false;
    await db.runTransaction(async (transaction) => {
      const profileSnapshot = await transaction.get(profileRef);
      created = !profileSnapshot.exists;
      if (created) {
        // Same shape the join API writes, minus the group pointers: this
        // account has an identity and a name, and no group yet.
        transaction.set(profileRef, {
          displayName,
          email,
          role: "member",
          authProvider: "google.com",
          ...(typeof token.picture === "string" && token.picture ? { photoURL: token.picture } : {}),
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
        return;
      }
      transaction.update(profileRef, { displayName, updatedAt: FieldValue.serverTimestamp() });
    });

    if (created) return NextResponse.json({ displayName, created });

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

    return NextResponse.json({ displayName, created });
  } catch (error) {
    return sendError(error, "profile rename route");
  }
}
