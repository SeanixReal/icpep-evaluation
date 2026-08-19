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
 * Say whether a group is a real committee.
 *
 * Anybody signed in may create a group, so the collection holds whatever
 * anybody made. Verification is the line between that and the chapter: a
 * verified group may run an admin-created event, and an unverified one may do
 * everything else -- gather a roster, share its code, add placeholders -- and
 * simply cannot join one.
 *
 * It is a judgement about the group, made once, rather than a decision about
 * each event, which is what keeps a leader's own work theirs.
 *
 * Withdrawing it does not disturb an evaluation already running. The check
 * sits on selecting an event, not on opening or scoring one, so a group that
 * is unverified mid-event finishes what it started and cannot start another.
 * Its results stay in the event they were given to, because rewriting a frozen
 * roster to remove them would change what everybody else was scored against.
 */
export async function PATCH(request: Request, context: RouteContext): Promise<NextResponse> {
  try {
    const token = await verifyBearerToken(request);
    requireAdminClaim(token);
    const { groupId } = await context.params;
    if (!safeId(groupId)) badRequest();
    const body = await readJsonObject(request);
    if (typeof body.verified !== "boolean") badRequest();
    const verified = body.verified;

    const db = getAdminDb();
    const groupRef = db.doc(`committees/${groupId}`);
    const snapshot = await groupRef.get();
    if (!snapshot.exists) notFound();

    await groupRef.update({ verified, updatedAt: FieldValue.serverTimestamp() });
    return NextResponse.json({ groupId, verified });
  } catch (error) {
    return sendError(error, "group verify route");
  }
}
