import { FieldValue } from "firebase-admin/firestore";
import { NextResponse } from "next/server";
import { getAdminAuth, getAdminDb } from "../../../../lib/server/admin";
import { safeId } from "../../../../lib/server/domain";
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

type RouteContext = { params: Promise<{ targetId: string }> | { targetId: string } };

/**
 * Link a Google account to a club-wide person that already exists, or clear
 * the link.
 *
 * Creation accepts an email, but an officer record usually outlives the moment
 * it was typed: the person signs in for the first time next week, or the club
 * elects someone new into the same seat. Without this route the only way to
 * attach an account is to delete the record and lose its history.
 *
 * A link is what makes an officer who is also a group member merge into one
 * roster row instead of appearing twice, so it applies at the next opening
 * rather than to campaigns that are already frozen.
 */
export async function PATCH(request: Request, context: RouteContext): Promise<NextResponse> {
  try {
    const token = await verifyBearerToken(request);
    requireAdminClaim(token);
    const { targetId } = await context.params;
    if (!safeId(targetId)) badRequest();
    const body = await readJsonObject(request);

    const hasUid = "linkedUid" in body;
    const hasEmail = "linkedEmail" in body;
    if (!hasUid && !hasEmail) badRequest();
    const unlink = (hasUid && body.linkedUid === null) || (hasEmail && body.linkedEmail === null);
    if (!unlink && hasUid && (typeof body.linkedUid !== "string" || !safeId(body.linkedUid))) badRequest();
    if (!unlink && hasEmail && typeof body.linkedEmail !== "string") badRequest();

    const db = getAdminDb();
    const targetRef = db.doc(`globalTargets/${targetId}`);
    const targetSnapshot = await targetRef.get();
    if (!targetSnapshot.exists) notFound();

    if (unlink) {
      await targetRef.update({
        linkedUid: FieldValue.delete(),
        linkedEmail: FieldValue.delete(),
        updatedAt: FieldValue.serverTimestamp(),
      });
      return NextResponse.json({ id: targetId, linkedUid: null, linkedEmail: null });
    }

    // The same identity requirement as creation: a club-wide person is matched
    // to a real, verified Google account or to nothing at all.
    const auth = getAdminAuth();
    const user = await (hasUid && typeof body.linkedUid === "string"
      ? auth.getUser(body.linkedUid)
      : auth.getUserByEmail(String(body.linkedEmail).trim().toLowerCase())).catch(() => null);
    const googleIdentity = user?.providerData.some((provider) => provider.providerId === "google.com") ?? false;
    if (!user || !googleIdentity || !user.emailVerified) {
      throw new ApiError(409, "That Google account must sign in once before it can be linked.");
    }

    // One account backs at most one officer record. Two records pointing at the
    // same person would both try to claim their roster row when a group opens.
    const clashes = await db.collection("globalTargets").where("linkedUid", "==", user.uid).get();
    const otherRecord = clashes.docs.find((snapshot) => snapshot.id !== targetId);
    if (otherRecord) {
      const name = otherRecord.data()?.displayName;
      throw new ApiError(409, `That account is already linked to ${typeof name === "string" ? name : "another club-wide person"}.`);
    }

    await targetRef.update({
      linkedUid: user.uid,
      ...(user.email ? { linkedEmail: user.email.toLowerCase() } : {}),
      updatedAt: FieldValue.serverTimestamp(),
    });
    return NextResponse.json({
      id: targetId,
      linkedUid: user.uid,
      linkedEmail: user.email?.toLowerCase() ?? null,
    });
  } catch (error) {
    return sendError(error, "global target link route");
  }
}
