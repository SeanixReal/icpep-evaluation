import { FieldValue } from "firebase-admin/firestore";
import { NextResponse } from "next/server";
import { getAdminDb } from "../../../../../lib/server/admin";
import { safeId } from "../../../../../lib/server/domain";
import {
  ApiError,
  badRequest,
  notFound,
  readJsonObject,
  requireAdminOrGroupOwner,
  sendError,
  verifyBearerToken,
} from "../../../../../lib/server/http";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ groupId: string }> | { groupId: string } };

/**
 * Hand the group to somebody else.
 *
 * `committees/{id}.ownerUid` is the whole of leadership: it decides who can
 * open, pause and close the evaluation, who sees the invite code, and who may
 * remove members. Because one field carries all of that, a careless write
 * locks the real leader out of their own group, so the new owner must be an
 * active member of this group and the transfer moves both role labels in the
 * same transaction as the pointer itself.
 *
 * A leader may hand over their own group; an administrator may reassign any.
 */
export async function PATCH(request: Request, context: RouteContext): Promise<NextResponse> {
  try {
    const token = await verifyBearerToken(request);
    const { groupId } = await context.params;
    if (!safeId(groupId)) badRequest();
    const body = await readJsonObject(request);
    if (typeof body.uid !== "string" || !safeId(body.uid)) badRequest();
    const nextOwnerUid = body.uid;

    const db = getAdminDb();
    const groupRef = db.doc(`committees/${groupId}`);
    const nextRosterRef = db.doc(`committees/${groupId}/members/${nextOwnerUid}`);
    const nextMembershipRef = db.doc(`users/${nextOwnerUid}/memberships/${groupId}`);

    const result = await db.runTransaction(async (transaction) => {
      const [groupSnapshot, nextRosterSnapshot, nextMembershipSnapshot] = await transaction.getAll(
        groupRef, nextRosterRef, nextMembershipRef,
      );
      if (!groupSnapshot.exists) notFound();
      const group = groupSnapshot.data() ?? {};
      requireAdminOrGroupOwner(token, group.ownerUid);

      const currentOwnerUid = typeof group.ownerUid === "string" && group.ownerUid.length > 0
        ? group.ownerUid
        : null;
      // The outgoing leader may have no membership at all, and whether one
      // exists is the difference between demoting it and inventing it.
      const previousMembershipSnapshot = currentOwnerUid
        ? await transaction.get(db.doc(`users/${currentOwnerUid}/memberships/${groupId}`))
        : null;
      if (currentOwnerUid === nextOwnerUid) {
        throw new ApiError(409, "That person already leads this group.");
      }
      // Handing the group to somebody who is not in it would leave nobody on
      // the roster able to run it.
      if (!nextRosterSnapshot.exists || nextRosterSnapshot.data()?.active !== true ||
          !nextMembershipSnapshot.exists || nextMembershipSnapshot.data()?.active !== true) {
        throw new ApiError(409, "Choose someone who has joined this group.");
      }

      transaction.update(groupRef, { ownerUid: nextOwnerUid, updatedAt: FieldValue.serverTimestamp() });
      // The role on a membership is a dashboard hint; ownerUid is the server's
      // authority. Both move together so the two never disagree on screen.
      transaction.update(nextMembershipRef, { role: "leader", updatedAt: FieldValue.serverTimestamp() });
      // Demote the outgoing leader only if they were a member to begin with.
      //
      // An administrator leads every group they create from the console and is
      // deliberately not on its roster, so they have no membership to demote.
      // A merging set would have written one for them -- `{ role: "member" }`
      // and nothing else -- and that half-formed document is enough to put the
      // group in their own sidebar under "Your groups". Handing a group over
      // was making its administrator look like a member of it.
      if (currentOwnerUid && previousMembershipSnapshot?.exists) {
        transaction.update(previousMembershipSnapshot.ref,
          { role: "member", updatedAt: FieldValue.serverTimestamp() });
      }
      return { previousOwnerUid: currentOwnerUid };
    });

    return NextResponse.json({ groupId, ownerUid: nextOwnerUid, previousOwnerUid: result.previousOwnerUid });
  } catch (error) {
    return sendError(error, "group leader route");
  }
}
