import { FieldValue } from "firebase-admin/firestore";
import { NextResponse } from "next/server";
import { getAdminDb } from "../../../../../../lib/server/admin";
import { safeId } from "../../../../../../lib/server/domain";
import {
  ApiError,
  badRequest,
  notFound,
  readJsonObject,
  requireAdminClaim,
  sendError,
  verifyBearerToken,
} from "../../../../../../lib/server/http";

export const runtime = "nodejs";

type RouteContext = {
  params: Promise<{ uid: string; groupId: string }> | { uid: string; groupId: string };
};

/**
 * Take someone out of a group, or put them back.
 *
 * Both halves of a membership move together: the member's own
 * `users/{uid}/memberships/{groupId}` document and the group's PII-free roster
 * copy. Firestore Rules read both, so leaving one behind would produce an
 * account that is half in the group.
 *
 * This does not rewrite a frozen campaign. Someone removed mid-evaluation stops
 * being able to submit, but stays on the target list that was frozen when the
 * evaluation opened, because that list is what everyone else is already
 * scoring against.
 */
export async function PATCH(request: Request, context: RouteContext): Promise<NextResponse> {
  try {
    const token = await verifyBearerToken(request);
    requireAdminClaim(token);
    const { uid, groupId } = await context.params;
    if (!safeId(uid) || !safeId(groupId)) badRequest();
    const body = await readJsonObject(request);
    if (typeof body.active !== "boolean") badRequest();
    const active = body.active;

    const db = getAdminDb();
    const groupRef = db.doc(`committees/${groupId}`);
    const membershipRef = db.doc(`users/${uid}/memberships/${groupId}`);
    const rosterRef = db.doc(`committees/${groupId}/members/${uid}`);

    await db.runTransaction(async (transaction) => {
      const [groupSnapshot, membershipSnapshot, rosterSnapshot] = await transaction.getAll(
        groupRef, membershipRef, rosterRef,
      );
      if (!groupSnapshot.exists) notFound();
      if (!membershipSnapshot.exists && !rosterSnapshot.exists) notFound();

      // The leader is the group's authority for opening and closing it. Taking
      // them out would leave a group nobody but an administrator can run.
      if (!active && groupSnapshot.data()?.ownerUid === uid) {
        throw new ApiError(409, "This group's leader cannot be removed from their own group.");
      }

      if (membershipSnapshot.exists) {
        transaction.update(membershipRef, { active, updatedAt: FieldValue.serverTimestamp() });
      }
      if (rosterSnapshot.exists) {
        transaction.update(rosterRef, { active });
      }
    });

    return NextResponse.json({ uid, groupId, active });
  } catch (error) {
    return sendError(error, "user membership route");
  }
}
