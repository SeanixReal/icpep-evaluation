import { FieldValue } from "firebase-admin/firestore";
import { NextResponse } from "next/server";
import { getAdminDb } from "../../../lib/server/admin";
import { normaliseGroupName } from "../../../lib/server/domain";
import {
  badRequest,
  optionalTimestamp,
  readJsonObject,
  requireAdminClaim,
  sendError,
  verifyBearerToken,
} from "../../../lib/server/http";

export const runtime = "nodejs";

/**
 * Admin-created event. Groups later select it to get one isolated campaign.
 *
 * An event may carry a deadline. It is the club-wide one: every group running
 * this event stops at the same moment, which is the point of running it as one
 * event rather than as a dozen unrelated evaluations. A group's leader opens
 * and closes their own evaluation inside that window but cannot outlast it.
 * The deadline is optional here and can be set later.
 */
export async function POST(request: Request): Promise<NextResponse> {
  try {
    const token = await verifyBearerToken(request);
    requireAdminClaim(token);
    const body = await readJsonObject(request);
    const title = normaliseGroupName(body.title);
    if (!title) badRequest();
    const endsAt = optionalTimestamp(body.endsAt);
    // A deadline already past would create an event nobody could ever answer.
    if (endsAt && endsAt.toMillis() <= Date.now()) badRequest();
    const reference = getAdminDb().collection("events").doc();
    await reference.create({
      title,
      active: true,
      ...(endsAt ? { endsAt } : {}),
      createdBy: token.uid,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    return NextResponse.json({
      id: reference.id,
      title,
      active: true,
      endsAt: endsAt ? endsAt.toDate().toISOString() : null,
    }, { status: 201 });
  } catch (error) {
    return sendError(error, "event create route");
  }
}
