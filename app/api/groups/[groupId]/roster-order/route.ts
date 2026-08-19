import { FieldValue } from "firebase-admin/firestore";
import { NextResponse } from "next/server";
import { getAdminDb } from "../../../../../lib/server/admin";
import { effectiveCampaignStatus, safeId } from "../../../../../lib/server/domain";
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

/** The same ceiling the roster itself is supported to. */
const MAX_ROSTER = 1000;

type RouteContext = { params: Promise<{ groupId: string }> | { groupId: string } };

/**
 * Arrange the order a group's people are scored in.
 *
 * The sheet reads top to bottom and somebody has to be first, so a leader who
 * wants their committee grouped by role rather than by alphabet should be able
 * to say so. It is their roster.
 *
 * Refused while an evaluation is open. The order that matters is already
 * frozen into the campaign's targets, so rearranging the roster mid-run could
 * not move anybody on the sheet in front of people -- but it would leave the
 * console showing one order and the sheet another, and a leader would
 * reasonably read that as the app losing their change. Better to say no and
 * say why.
 *
 * Only the people named are given a position; anybody absent keeps none and
 * sorts after by name, which is what an untouched roster already does.
 */
export async function PATCH(request: Request, context: RouteContext): Promise<NextResponse> {
  try {
    const token = await verifyBearerToken(request);
    const { groupId } = await context.params;
    if (!safeId(groupId)) badRequest();
    const body = await readJsonObject(request);
    const memberIds = Array.isArray(body.memberIds) ? body.memberIds : badRequest();
    if (memberIds.length > MAX_ROSTER ||
        memberIds.some((id) => typeof id !== "string" || !safeId(id)) ||
        new Set(memberIds).size !== memberIds.length) {
      badRequest();
    }

    const db = getAdminDb();
    const groupSnapshot = await db.doc(`committees/${groupId}`).get();
    if (!groupSnapshot.exists) notFound();
    const group = groupSnapshot.data() ?? {};
    requireAdminOrGroupOwner(token, group.ownerUid);

    const campaignId = safeId(group.campaignId) ? (group.campaignId as string) : null;
    if (campaignId) {
      const campaign = await db.doc(`campaigns/${campaignId}`).get();
      if (campaign.exists) {
        const state = effectiveCampaignStatus(campaign.data() as never, new Date());
        if (state === "open" || state === "paused") {
          throw new ApiError(409,
            "This evaluation is open, so the order people are scored in is already fixed. "
            + "Rearrange the roster once it closes and the next event will use it.");
        }
      }
    }

    // Only rows that are really on this roster, so a stale list cannot write
    // positions onto documents that no longer exist.
    const rosterRefs = memberIds.map((id) => db.doc(`committees/${groupId}/members/${id}`));
    const rosterSnapshots = rosterRefs.length > 0 ? await db.getAll(...rosterRefs) : [];
    const writer = db.bulkWriter();
    const writes: Promise<unknown>[] = [];
    let position = 0;
    for (const snapshot of rosterSnapshots) {
      if (!snapshot.exists) continue;
      writes.push(writer.update(snapshot.ref, { order: position }));
      position += 1;
    }
    await writer.close();
    await Promise.all(writes);

    await db.doc(`committees/${groupId}`).update({ updatedAt: FieldValue.serverTimestamp() });
    return NextResponse.json({ groupId, ordered: position });
  } catch (error) {
    return sendError(error, "roster order route");
  }
}
