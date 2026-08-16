import { FieldValue } from "firebase-admin/firestore";
import { NextResponse } from "next/server";
import { getAdminDb } from "../../../../../lib/server/admin";
import { effectiveCampaignStatus, safeId } from "../../../../../lib/server/domain";
import {
  badRequest,
  notFound,
  requireAdminClaim,
  sendError,
  verifyBearerToken,
} from "../../../../../lib/server/http";

export const runtime = "nodejs";

/**
 * End one event everywhere at once: every group's campaign for it closes.
 *
 * A chapter-wide evaluation finishes as one thing, but it is many campaigns,
 * and chasing each group's leader to press Close is how a straggler ends up
 * still collecting scores a week later.
 *
 * This is final in the same way a single close is: the state route refuses to
 * reopen a closed campaign, and a group runs again by selecting another event.
 * Campaigns that are already closed or archived are left exactly as they are,
 * so a second call changes nothing and reports honestly.
 */
export async function POST(request: Request, context: {
  params: Promise<{ eventId: string }> | { eventId: string };
}): Promise<NextResponse> {
  try {
    const token = await verifyBearerToken(request);
    requireAdminClaim(token);
    const { eventId } = await context.params;
    if (!safeId(eventId)) badRequest();

    const db = getAdminDb();
    const eventSnapshot = await db.doc(`events/${eventId}`).get();
    if (!eventSnapshot.exists) notFound();

    const campaigns = await db.collection("campaigns").where("eventId", "==", eventId).get();
    const now = new Date();
    const open = campaigns.docs.filter((snapshot) => {
      const state = effectiveCampaignStatus(snapshot.data() as never, now);
      return state !== "closed" && state !== "archived";
    });

    // One write per campaign, coordinated and retried by BulkWriter rather
    // than a transaction, so an event spanning more than 500 groups still
    // closes. Each write is a single independent state change.
    const writer = db.bulkWriter();
    const writes: Promise<unknown>[] = [];
    for (const campaign of open) {
      writes.push(writer.update(campaign.ref, {
        status: "closed",
        manualOverride: "closed",
        updatedAt: FieldValue.serverTimestamp(),
      }));
    }
    await writer.close();
    await Promise.all(writes);

    return NextResponse.json({
      eventId,
      closed: open.length,
      alreadyClosed: campaigns.size - open.length,
    });
  } catch (error) {
    return sendError(error, "event close route");
  }
}
