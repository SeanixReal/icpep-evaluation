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
      transaction.update(groupRef, { name, updatedAt: FieldValue.serverTimestamp() });
    });

    // The group document is authoritative. Fan out denormalized labels after
    // that fixed-size transaction so a supported 1,000-member roster cannot
    // exceed Firestore's 500-write transaction limit. A retry is idempotent.
    const [memberSnapshot, codeSnapshot] = await Promise.all([
      db.collection(`committees/${groupId}/members`).get(),
      db.collection("joinCodes").where("committeeId", "==", groupId).get(),
    ]);
    const writer = db.bulkWriter();
    const fanoutWrites: Promise<unknown>[] = [];
    memberSnapshot.docs.forEach((member) => {
      // A placeholder has no account to carry the new name to, and a merging
      // set would create the membership rather than update one.
      if (member.data()?.placeholder === true) return;
      fanoutWrites.push(writer.set(db.doc(`users/${member.id}/memberships/${groupId}`), {
        groupName: name,
        updatedAt: FieldValue.serverTimestamp(),
      }, { merge: true }));
    });
    codeSnapshot.docs.forEach((code) => {
      fanoutWrites.push(writer.update(code.ref, {
        label: `${name} join code`,
        updatedAt: FieldValue.serverTimestamp(),
      }));
    });
    await writer.close();
    await Promise.all(fanoutWrites);

    return NextResponse.json({ id: groupId, name });
  } catch (error) {
    return sendError(error, "group rename route");
  }
}
