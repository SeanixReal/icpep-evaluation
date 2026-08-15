import { FieldValue } from "firebase-admin/firestore";
import { NextResponse } from "next/server";
import type { QueryDocumentSnapshot } from "firebase-admin/firestore";
import { getAdminDb } from "../../../../../lib/server/admin";
import { isActiveJoinCode, safeId, timestampMillis } from "../../../../../lib/server/domain";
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

/** Newest first, so a group with several codes resolves to its current one. */
function newestFirst(left: QueryDocumentSnapshot, right: QueryDocumentSnapshot): number {
  return (timestampMillis(right.data()?.createdAt) ?? 0) - (timestampMillis(left.data()?.createdAt) ?? 0);
}

/**
 * The group's invite code and whether it is currently accepting joins.
 *
 * A paused code is still returned: the leader has to see it to turn it back
 * on, and the code itself was never a secret.
 */
export async function GET(request: Request, context: RouteContext): Promise<NextResponse> {
  try {
    const token = await verifyBearerToken(request);
    const { groupId } = await context.params;
    if (!safeId(groupId)) badRequest();

    const db = getAdminDb();
    const groupSnapshot = await db.doc(`committees/${groupId}`).get();
    if (!groupSnapshot.exists) notFound();
    requireAdminOrGroupOwner(token, groupSnapshot.data()?.ownerUid);

    const codeSnapshot = await db.collection("joinCodes").where("committeeId", "==", groupId).get();
    const usable = codeSnapshot.docs.find((snapshot) =>
      isActiveJoinCode({ id: snapshot.id, ...snapshot.data() }));
    if (usable) return NextResponse.json({ joinCode: usable.id, active: true });

    const paused = [...codeSnapshot.docs].sort(newestFirst)[0];
    if (!paused) {
      throw new ApiError(409, "This group has no invite code. Ask an administrator to create one.");
    }
    return NextResponse.json({ joinCode: paused.id, active: false });
  } catch (error) {
    return sendError(error, "group invite route");
  }
}

/**
 * Close the group to new joins once everyone has arrived, or reopen it.
 *
 * This is the honest way to stop a roster growing between "everyone is here"
 * and "open the evaluation". Opening freezes the roster anyway, but a leader
 * who is still waiting on an event or a date has nothing else to hold the
 * door with, and a code that circulates in a group chat outlives its purpose.
 */
export async function PATCH(request: Request, context: RouteContext): Promise<NextResponse> {
  try {
    const token = await verifyBearerToken(request);
    const { groupId } = await context.params;
    if (!safeId(groupId)) badRequest();
    const body = await readJsonObject(request);
    if (typeof body.active !== "boolean") badRequest();
    const active = body.active;

    const db = getAdminDb();
    const groupSnapshot = await db.doc(`committees/${groupId}`).get();
    if (!groupSnapshot.exists) notFound();
    requireAdminOrGroupOwner(token, groupSnapshot.data()?.ownerUid);

    const codeSnapshot = await db.collection("joinCodes").where("committeeId", "==", groupId).get();
    if (codeSnapshot.empty) {
      throw new ApiError(409, "This group has no invite code. Ask an administrator to create one.");
    }

    const batch = db.batch();
    if (active) {
      // Reopening turns exactly one code back on. Reactivating every historical
      // code for the group would resurrect ones that were retired on purpose.
      const target = [...codeSnapshot.docs].sort(newestFirst)[0];
      const expiresAt = timestampMillis(target.data()?.expiresAt);
      if (expiresAt != null && Date.now() >= expiresAt) {
        throw new ApiError(409, "This code has expired. Ask an administrator for a new one.");
      }
      batch.update(target.ref, { active: true, updatedAt: FieldValue.serverTimestamp() });
      await batch.commit();
      return NextResponse.json({ joinCode: target.id, active: true });
    }

    // Pausing closes every route in, not just the newest code.
    for (const code of codeSnapshot.docs) {
      if (code.data()?.active === true) {
        batch.update(code.ref, { active: false, updatedAt: FieldValue.serverTimestamp() });
      }
    }
    await batch.commit();
    const newest = [...codeSnapshot.docs].sort(newestFirst)[0];
    return NextResponse.json({ joinCode: newest.id, active: false });
  } catch (error) {
    return sendError(error, "group invite route");
  }
}
