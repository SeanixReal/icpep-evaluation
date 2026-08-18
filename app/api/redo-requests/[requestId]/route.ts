import { FieldValue } from "firebase-admin/firestore";
import { NextResponse } from "next/server";
import { getAdminDb } from "../../../../lib/server/admin";
import { safeId } from "../../../../lib/server/domain";
import { supersedeGroupRun } from "../../../../lib/server/redo";
import {
  ApiError,
  badRequest,
  notFound,
  readJsonObject,
  requireAdminClaim,
  sendError,
  verifyBearerToken,
} from "../../../../lib/server/http";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ requestId: string }> | { requestId: string } };

/**
 * Answer a leader's redo request.
 *
 * Approving performs the redo in the same call, against the run the request
 * named. If the group has moved on since — closed a different event, or been
 * redone already — the supersede refuses and the request is left pending
 * rather than quietly replacing a run nobody looked at.
 *
 * Declining is a real answer and is recorded as one, so a leader who asked
 * finds out instead of watching a request sit there.
 */
export async function PATCH(request: Request, context: RouteContext): Promise<NextResponse> {
  try {
    const token = await verifyBearerToken(request);
    requireAdminClaim(token);
    const { requestId } = await context.params;
    if (!safeId(requestId) || !safeId(token.uid)) badRequest();
    const body = await readJsonObject(request);
    if (body.decision !== "approved" && body.decision !== "declined") badRequest();
    const decision = body.decision;

    const db = getAdminDb();
    const requestRef = db.doc(`redoRequests/${requestId}`);
    const snapshot = await requestRef.get();
    if (!snapshot.exists) notFound();
    const redo = snapshot.data() ?? {};
    if (redo.status !== "pending") {
      throw new ApiError(409, "This request has already been answered.");
    }
    const groupId = safeId(redo.groupId) ? (redo.groupId as string) : null;
    const campaignId = safeId(redo.campaignId) ? (redo.campaignId as string) : null;
    if (!groupId || !campaignId) conflictingRequest();

    if (decision === "declined") {
      await requestRef.update({
        status: "declined",
        decidedAt: FieldValue.serverTimestamp(),
        decidedByUid: token.uid,
      });
      return NextResponse.json({ requestId, status: "declined" });
    }

    // The redo runs first. Recording an approval for something that then
    // failed would tell a leader their evaluation had been reset when it had
    // not, which is the one lie this flow cannot afford.
    const result = await supersedeGroupRun(db, {
      groupId,
      actorUid: token.uid,
      startedByRole: "leader",
      reason: typeof redo.reason === "string" ? redo.reason : "Redo requested by the group's leader.",
      expectedCampaignId: campaignId,
    });
    await requestRef.update({
      status: "approved",
      decidedAt: FieldValue.serverTimestamp(),
      decidedByUid: token.uid,
      replacementCampaignId: result.campaignId,
    });

    return NextResponse.json({ requestId, status: "approved", ...result });
  } catch (error) {
    return sendError(error, "redo request decision route");
  }
}

function conflictingRequest(): never {
  throw new ApiError(409, "This request is missing the group it was made for.");
}
