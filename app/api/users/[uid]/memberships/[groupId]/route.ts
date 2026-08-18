import { FieldValue } from "firebase-admin/firestore";
import { NextResponse } from "next/server";
import { getAdminDb } from "../../../../../../lib/server/admin";
import { safeId } from "../../../../../../lib/server/domain";
import {
  ApiError,
  badRequest,
  isAdmin,
  notFound,
  readJsonObject,
  requireAdminOrGroupOwner,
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
 *
 * The group's leader may do this to their own roster; an administrator may do
 * it to any, the leader included.
 */
export async function PATCH(request: Request, context: RouteContext): Promise<NextResponse> {
  try {
    const token = await verifyBearerToken(request);
    const { uid, groupId } = await context.params;
    if (!safeId(uid) || !safeId(groupId)) badRequest();
    const body = await readJsonObject(request);
    if (typeof body.active !== "boolean") badRequest();
    const active = body.active;

    const db = getAdminDb();
    const groupRef = db.doc(`committees/${groupId}`);
    const membershipRef = db.doc(`users/${uid}/memberships/${groupId}`);
    const rosterRef = db.doc(`committees/${groupId}/members/${uid}`);

    const removedLeader = await db.runTransaction(async (transaction) => {
      const [groupSnapshot, membershipSnapshot, rosterSnapshot] = await transaction.getAll(
        groupRef, membershipRef, rosterRef,
      );
      if (!groupSnapshot.exists) notFound();
      // A member may leave their own group (active: false); otherwise a leader
      // runs their own roster, and an administrator runs any of them.
      if (token.uid !== uid || active !== false) {
        requireAdminOrGroupOwner(token, groupSnapshot.data()?.ownerUid);
      }
      if (!membershipSnapshot.exists && !rosterSnapshot.exists) notFound();

      const leadsThisGroup = !active && groupSnapshot.data()?.ownerUid === uid;
      // A leader removing themselves would leave a group nobody on the roster
      // can open or close. An administrator can, because they can run the
      // group from the console and hand it to somebody else afterwards; the
      // group is simply left without a leader until they do.
      if (leadsThisGroup && !isAdmin(token)) {
        throw new ApiError(409, "This group's leader cannot be removed from their own group.");
      }

      if (leadsThisGroup) {
        // Empty rather than deleted: Rules read this field with a default and
        // the event route copies it straight through, so the absence of a
        // leader is spelled the same way everywhere it is already handled.
        transaction.update(groupRef, { ownerUid: "", updatedAt: FieldValue.serverTimestamp() });
      }
      if (membershipSnapshot.exists) {
        transaction.update(membershipRef, {
          active,
          // The label follows the pointer. Left saying "leader", a restored
          // account would read as running a group it no longer owns.
          ...(leadsThisGroup ? { role: "member" } : {}),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
      if (rosterSnapshot.exists) {
        transaction.update(rosterRef, { active });
      }
      return leadsThisGroup;
    });

    return NextResponse.json({ uid, groupId, active, removedLeader });
  } catch (error) {
    return sendError(error, "user membership route");
  }
}
