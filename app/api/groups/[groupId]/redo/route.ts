import { FieldValue } from "firebase-admin/firestore";
import { NextResponse } from "next/server";
import { getAdminDb } from "../../../../../lib/server/admin";
import { safeId } from "../../../../../lib/server/domain";
import { supersedeGroupRun } from "../../../../../lib/server/redo";
import {
  ApiError,
  badRequest,
  isAdmin,
  notFound,
  readJsonObject,
  requireAdminOrGroupOwner,
  sendError,
  verifyBearerToken,
} from "../../../../../lib/server/http";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ groupId: string }> | { groupId: string } };

/** Long enough to say what went wrong, short enough to read in a list. */
function normaliseReason(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const reason = value.trim().replace(/\s+/g, " ");
  return reason.length >= 3 && reason.length <= 300 ? reason : null;
}

/**
 * Run an event again, or ask to.
 *
 * A redo supersedes a run people have already given real answers to, so it is
 * not a leader's alone to make: their request is recorded with a reason and an
 * administrator decides. An administrator asking for the same thing is the
 * decision, so theirs happens immediately and writes no request.
 *
 * Both paths end in the same place — a fresh draft run of the same event, with
 * an empty roster to be corrected and frozen again — and neither one touches a
 * ballot that has already been given.
 */
export async function POST(request: Request, context: RouteContext): Promise<NextResponse> {
  try {
    const token = await verifyBearerToken(request);
    const { groupId } = await context.params;
    if (!safeId(groupId) || !safeId(token.uid)) badRequest();
    const body = await readJsonObject(request);
    const reason = normaliseReason(body.reason);
    if (!reason) badRequest();

    const db = getAdminDb();
    const groupSnapshot = await db.doc(`committees/${groupId}`).get();
    if (!groupSnapshot.exists) notFound();
    const group = groupSnapshot.data() ?? {};
    requireAdminOrGroupOwner(token, group.ownerUid);

    if (isAdmin(token)) {
      const result = await supersedeGroupRun(db, {
        groupId,
        actorUid: token.uid,
        startedByRole: "admin",
        reason,
      });
      // A leader who had already asked for this gets their answer from the
      // act itself rather than being left with a request nobody closed.
      const pending = await db.collection("redoRequests")
        .where("groupId", "==", groupId)
        .where("status", "==", "pending")
        .get();
      const batch = db.batch();
      for (const snapshot of pending.docs) {
        batch.update(snapshot.ref, {
          status: "approved",
          decidedAt: FieldValue.serverTimestamp(),
          decidedByUid: token.uid,
          replacementCampaignId: result.campaignId,
        });
      }
      if (!pending.empty) await batch.commit();
      return NextResponse.json({ redone: true, ...result }, { status: 201 });
    }

    // A leader's request names the run it was made about, so approving it
    // later cannot supersede a run the administrator never saw.
    const currentCampaignId = safeId(group.campaignId) ? (group.campaignId as string) : null;
    if (!currentCampaignId) {
      throw new ApiError(409, "This group has no evaluation to run again.");
    }
    const campaignSnapshot = await db.doc(`campaigns/${currentCampaignId}`).get();
    const campaign = campaignSnapshot.exists ? campaignSnapshot.data() ?? {} : null;
    if (!campaign) notFound();
    if (!campaign.rosterFrozenAt) {
      throw new ApiError(409, "This evaluation has not been opened yet. Fix the roster and open it instead.");
    }
    if (safeId(campaign.supersededBy)) {
      throw new ApiError(409, "This run has already been replaced.");
    }

    const existing = await db.collection("redoRequests")
      .where("groupId", "==", groupId)
      .where("status", "==", "pending")
      .limit(1)
      .get();
    if (!existing.empty) {
      throw new ApiError(409, "A redo has already been asked for and is waiting on an administrator.");
    }

    const [profileSnapshot, eventSnapshot] = await Promise.all([
      db.doc(`users/${token.uid}`).get(),
      safeId(campaign.eventId) ? db.doc(`events/${campaign.eventId}`).get() : Promise.resolve(null),
    ]);
    const requested = await db.collection("redoRequests").add({
      groupId,
      groupName: typeof group.name === "string" ? group.name : groupId,
      campaignId: currentCampaignId,
      eventId: safeId(campaign.eventId) ? campaign.eventId : "",
      eventTitle: typeof eventSnapshot?.data()?.title === "string"
        ? eventSnapshot.data()!.title
        : typeof campaign.title === "string" ? campaign.title : "Evaluation",
      requestedByUid: token.uid,
      requestedByName: typeof profileSnapshot.data()?.displayName === "string"
        ? profileSnapshot.data()!.displayName
        : "A leader",
      reason,
      status: "pending",
      createdAt: FieldValue.serverTimestamp(),
      decidedAt: null,
      decidedByUid: null,
      replacementCampaignId: null,
    });

    return NextResponse.json({ redone: false, requestId: requested.id }, { status: 202 });
  } catch (error) {
    return sendError(error, "group redo route");
  }
}
