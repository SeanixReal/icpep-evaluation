import { FieldValue } from "firebase-admin/firestore";
import { NextResponse } from "next/server";
import { getAdminDb } from "../../../../../lib/server/admin";
import { safeId } from "../../../../../lib/server/domain";
import {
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
 * Open a group to everybody, or close it back to its code.
 *
 * The invite code exists either way and never changes here, so this is not
 * "public or private" so much as "listed or not". Closing it stops the group
 * appearing to people who are not in it and stops anybody joining from that
 * list; the code goes on working for whoever the leader sends it to, and
 * nobody already in the group is affected.
 *
 * The leader's decision, or an administrator's. It is the same authority that
 * opens the evaluation and hands out the code.
 */
export async function PATCH(request: Request, context: RouteContext): Promise<NextResponse> {
  try {
    const token = await verifyBearerToken(request);
    const { groupId } = await context.params;
    if (!safeId(groupId)) badRequest();

    const body = await readJsonObject(request);
    if (body.visibility !== "public" && body.visibility !== "code") badRequest();
    const visibility = body.visibility;

    const db = getAdminDb();
    const groupRef = db.doc(`committees/${groupId}`);
    await db.runTransaction(async (transaction) => {
      const groupSnapshot = await transaction.get(groupRef);
      if (!groupSnapshot.exists) notFound();
      requireAdminOrGroupOwner(token, groupSnapshot.data()?.ownerUid);
      transaction.update(groupRef, { visibility, updatedAt: FieldValue.serverTimestamp() });
    });

    return NextResponse.json({ id: groupId, visibility });
  } catch (error) {
    return sendError(error, "group visibility route");
  }
}
