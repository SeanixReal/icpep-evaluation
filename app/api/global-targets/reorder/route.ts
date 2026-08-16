import { FieldValue } from "firebase-admin/firestore";
import { NextResponse } from "next/server";
import { getAdminDb } from "../../../../lib/server/admin";
import { safeId } from "../../../../lib/server/domain";
import {
  ApiError,
  badRequest,
  conflict,
  readJsonObject,
  requireAdminClaim,
  sendError,
  verifyBearerToken,
} from "../../../../lib/server/http";

export const runtime = "nodejs";

/**
 * Set the order club-wide people are evaluated in.
 *
 * Officers lead every group's sheet, so this is the first thing anybody scores
 * and the order was whatever they happened to be added in. It takes the whole
 * list rather than one move at a time: two swaps racing each other can leave
 * two people holding the same position, and a list is the thing the
 * administrator actually decided.
 */
export async function POST(request: Request): Promise<NextResponse> {
  try {
    const token = await verifyBearerToken(request);
    requireAdminClaim(token);

    const body = await readJsonObject(request);
    const ids = Array.isArray(body.ids) ? body.ids : null;
    if (!ids || ids.length === 0 || ids.length > 200) badRequest();
    if (!ids.every((id: unknown): id is string => safeId(id))) badRequest();
    if (new Set(ids).size !== ids.length) badRequest();

    const db = getAdminDb();
    await db.runTransaction(async (transaction) => {
      const refs = (ids as string[]).map((id) => db.doc(`globalTargets/${id}`));
      const snapshots = await transaction.getAll(...refs);
      if (snapshots.some((snapshot) => !snapshot.exists)) conflict();
      // Every club-wide person has to be in the list, or the ones left out
      // keep an order that now collides with the new one.
      const all = await transaction.get(db.collection("globalTargets"));
      if (all.size !== ids.length) {
        throw new ApiError(409, "The club-wide list changed. Reload and try again.");
      }
      snapshots.forEach((snapshot, index) => {
        transaction.update(snapshot.ref, { order: index, updatedAt: FieldValue.serverTimestamp() });
      });
    });

    return NextResponse.json({ ids, count: ids.length });
  } catch (error) {
    return sendError(error, "global target reorder route");
  }
}
