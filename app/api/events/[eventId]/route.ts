import { FieldValue } from "firebase-admin/firestore";
import { NextResponse } from "next/server";
import { getAdminDb } from "../../../../lib/server/admin";
import { normaliseGroupName, safeId } from "../../../../lib/server/domain";
import {
  badRequest,
  notFound,
  readJsonObject,
  requireAdminClaim,
  sendError,
  verifyBearerToken,
} from "../../../../lib/server/http";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ eventId: string }> | { eventId: string } };

/**
 * Rename an event, or archive and restore it.
 *
 * An event is the thing several groups evaluate, so a rename has to reach the
 * campaigns created from it: each copied the title at selection, and results
 * are read by that copy. The event document is authoritative and is written
 * first; the campaign titles follow through a BulkWriter, outside the
 * transaction, because a chapter can run more groups than Firestore allows
 * writes in one. A retry of the fan-out is idempotent.
 *
 * Archiving hides the event from the pickers without touching a single score.
 * Campaigns already created from it keep running, keep their results, and
 * stay readable; only new selections stop. It is reversible.
 */
export async function PATCH(request: Request, context: RouteContext): Promise<NextResponse> {
  try {
    const token = await verifyBearerToken(request);
    requireAdminClaim(token);
    const { eventId } = await context.params;
    if (!safeId(eventId)) badRequest();

    const body = await readJsonObject(request);
    const wantsTitle = body.title !== undefined;
    const wantsActive = body.active !== undefined;
    if (!wantsTitle && !wantsActive) badRequest();
    const title = wantsTitle ? normaliseGroupName(body.title) : null;
    if (wantsTitle && !title) badRequest();
    if (wantsActive && typeof body.active !== "boolean") badRequest();

    const db = getAdminDb();
    const eventRef = db.doc(`events/${eventId}`);
    await db.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(eventRef);
      if (!snapshot.exists) notFound();
      transaction.update(eventRef, {
        ...(title ? { title } : {}),
        ...(wantsActive ? { active: body.active as boolean } : {}),
        updatedAt: FieldValue.serverTimestamp(),
      });
    });

    let renamedCampaigns = 0;
    if (title) {
      const campaigns = await db.collection("campaigns").where("eventId", "==", eventId).get();
      const writer = db.bulkWriter();
      const writes: Promise<unknown>[] = [];
      for (const campaign of campaigns.docs) {
        writes.push(writer.update(campaign.ref, { title, updatedAt: FieldValue.serverTimestamp() }));
      }
      await writer.close();
      await Promise.all(writes);
      renamedCampaigns = campaigns.size;
    }

    return NextResponse.json({
      id: eventId,
      ...(title ? { title } : {}),
      ...(wantsActive ? { active: body.active as boolean } : {}),
      renamedCampaigns,
    });
  } catch (error) {
    return sendError(error, "event update route");
  }
}
