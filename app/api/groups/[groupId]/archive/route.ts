import { FieldValue } from "firebase-admin/firestore";
import { NextResponse } from "next/server";
import { getAdminDb } from "../../../../../lib/server/admin";
import { safeId } from "../../../../../lib/server/domain";
import {
  badRequest,
  notFound,
  readJsonObject,
  requireAdminClaim,
  sendError,
  verifyBearerToken,
} from "../../../../../lib/server/http";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ groupId: string }> | { groupId: string } };

/**
 * Archive a group, or bring it back.
 *
 * Archiving is deactivation, never deletion. Firestore Rules gate member
 * access on `committees/{id}.active`, so an archived group stops accepting
 * scores and drops off its members' dashboards while every ballot, frozen
 * roster and result stays exactly where it was. Deleting the group would
 * orphan campaigns whose results an administrator may still need to read,
 * and there is no undo for that.
 *
 * The join code is closed at the same time: a group nobody can score is not a
 * group anybody should still be joining.
 */
export async function PATCH(request: Request, context: RouteContext): Promise<NextResponse> {
  try {
    const token = await verifyBearerToken(request);
    requireAdminClaim(token);
    const { groupId } = await context.params;
    if (!safeId(groupId)) badRequest();
    const body = await readJsonObject(request);
    if (typeof body.active !== "boolean") badRequest();
    const active = body.active;

    const db = getAdminDb();
    const groupRef = db.doc(`committees/${groupId}`);
    const groupSnapshot = await groupRef.get();
    if (!groupSnapshot.exists) notFound();

    await groupRef.update({ active, updatedAt: FieldValue.serverTimestamp() });

    // Codes are closed on archive but never reopened on restore: whether the
    // roster should grow again is a separate decision for the leader.
    if (!active) {
      const codeSnapshot = await db.collection("joinCodes").where("committeeId", "==", groupId).get();
      const batch = db.batch();
      for (const code of codeSnapshot.docs) {
        if (code.data()?.active === true) {
          batch.update(code.ref, { active: false, updatedAt: FieldValue.serverTimestamp() });
        }
      }
      await batch.commit();
    }

    return NextResponse.json({ groupId, active });
  } catch (error) {
    return sendError(error, "group archive route");
  }
}
