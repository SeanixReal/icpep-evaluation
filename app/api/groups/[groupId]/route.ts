import { FieldValue } from "firebase-admin/firestore";
import { NextResponse } from "next/server";
import { getAdminDb } from "../../../../lib/server/admin";
import { normaliseGroupName, safeId } from "../../../../lib/server/domain";
import {
  badRequest,
  notFound,
  readJsonObject,
  requireAdminOrGroupOwner,
  sendError,
  verifyBearerToken,
} from "../../../../lib/server/http";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ groupId: string }> | { groupId: string } };

/** Rename a reusable group without changing its invite code or event history. */
export async function POST(request: Request, context: RouteContext): Promise<NextResponse> {
  try {
    const token = await verifyBearerToken(request);
    const { groupId } = await context.params;
    if (!safeId(groupId)) badRequest();
    const body = await readJsonObject(request);
    const name = normaliseGroupName(body.name);
    if (!name) badRequest();

    const db = getAdminDb();
    const groupRef = db.doc(`committees/${groupId}`);
    await db.runTransaction(async (transaction) => {
      const groupSnapshot = await transaction.get(groupRef);
      if (!groupSnapshot.exists) notFound();
      const group = groupSnapshot.data() ?? {};
      requireAdminOrGroupOwner(token, group.ownerUid);
      const [memberSnapshot, codeSnapshot] = await Promise.all([
        transaction.get(db.collection(`committees/${groupId}/members`)),
        transaction.get(db.collection("joinCodes").where("committeeId", "==", groupId)),
      ]);

      transaction.update(groupRef, { name, updatedAt: FieldValue.serverTimestamp() });
      memberSnapshot.docs.forEach((member) => {
        transaction.set(db.doc(`users/${member.id}/memberships/${groupId}`), {
          groupName: name,
          updatedAt: FieldValue.serverTimestamp(),
        }, { merge: true });
      });
      codeSnapshot.docs.forEach((code) => {
        transaction.update(code.ref, {
          label: `${name} join code`,
          updatedAt: FieldValue.serverTimestamp(),
        });
      });
    });

    return NextResponse.json({ id: groupId, name });
  } catch (error) {
    return sendError(error, "group rename route");
  }
}
