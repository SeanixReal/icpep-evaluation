import { FieldValue } from "firebase-admin/firestore";
import { NextResponse } from "next/server";
import { getAdminDb } from "../../../../lib/server/admin";
import { normaliseGroupName, safeId } from "../../../../lib/server/domain";
import {
  badRequest,
  notFound,
  optionalTimestamp,
  readJsonObject,
  requireAdminClaim,
  sendError,
  verifyBearerToken,
} from "../../../../lib/server/http";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ eventId: string }> | { eventId: string } };

/**
 * Rename an event, set the deadline every group running it shares, or archive
 * and restore it.
 *
 * An event is the thing several groups evaluate, so a change has to reach the
 * campaigns created from it: each copied the title and the deadline at
 * selection, and results are read by that copy. The event document is
 * authoritative and is written first; the campaigns follow through a
 * BulkWriter, outside the transaction, because a chapter can run more groups
 * than Firestore allows writes in one. A retry of the fan-out is idempotent.
 *
 * The deadline is the club-wide one, which is why only an administrator sets
 * it. Moving it moves every group at once. A group that was closed by its
 * leader stays closed -- an explicit close outranks the clock -- so extending
 * the deadline reopens only the groups that merely ran out of time, which is
 * what extending a deadline is for.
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
    const wantsDeadline = body.endsAt !== undefined;
    if (!wantsTitle && !wantsActive && !wantsDeadline) badRequest();
    const title = wantsTitle ? normaliseGroupName(body.title) : null;
    if (wantsTitle && !title) badRequest();
    if (wantsActive && typeof body.active !== "boolean") badRequest();
    // null and "" clear the deadline; a real one has to be ahead of now, since
    // a deadline already past would close every group the moment it was set.
    const endsAt = wantsDeadline ? optionalTimestamp(body.endsAt) : null;
    if (endsAt && endsAt.toMillis() <= Date.now()) badRequest();

    const db = getAdminDb();
    const eventRef = db.doc(`events/${eventId}`);
    await db.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(eventRef);
      if (!snapshot.exists) notFound();
      transaction.update(eventRef, {
        ...(title ? { title } : {}),
        ...(wantsActive ? { active: body.active as boolean } : {}),
        ...(wantsDeadline ? { endsAt: endsAt ?? FieldValue.delete() } : {}),
        updatedAt: FieldValue.serverTimestamp(),
      });
    });

    // The title and the deadline both live on the campaigns as copies, so both
    // travel the same fan-out. Archiving does not: it only stops new
    // selections, and campaigns already created are deliberately left alone.
    let renamedCampaigns = 0;
    if (title || wantsDeadline) {
      const campaigns = await db.collection("campaigns").where("eventId", "==", eventId).get();
      const writer = db.bulkWriter();
      const writes: Promise<unknown>[] = [];
      for (const campaign of campaigns.docs) {
        // An archived campaign is somebody's finished record. Its scores are
        // read back through it, so the clock no longer applies to it.
        if (campaign.data()?.status === "archived") continue;
        writes.push(writer.update(campaign.ref, {
          ...(title ? { title } : {}),
          ...(wantsDeadline ? { endsAt: endsAt ?? FieldValue.delete() } : {}),
          updatedAt: FieldValue.serverTimestamp(),
        }));
      }
      await writer.close();
      await Promise.all(writes);
      renamedCampaigns = campaigns.size;
    }

    return NextResponse.json({
      id: eventId,
      ...(title ? { title } : {}),
      ...(wantsActive ? { active: body.active as boolean } : {}),
      ...(wantsDeadline ? { endsAt: endsAt ? endsAt.toDate().toISOString() : null } : {}),
      renamedCampaigns,
    });
  } catch (error) {
    return sendError(error, "event update route");
  }
}
