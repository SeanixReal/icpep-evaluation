import { FieldValue } from "firebase-admin/firestore";
import { NextResponse } from "next/server";
import { getAdminAuth, getAdminDb } from "../../../../lib/server/admin";
import { safeId } from "../../../../lib/server/domain";
import {
  assertLinkAvailable,
  authUnavailable,
  isMissingAccount,
  normaliseLinkEmail,
  resolveLinkUid,
} from "../../../../lib/server/officer-links";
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

    const auth = getAdminAuth();

    /**
     * Linking by UID is picking a person out of the directory, so that account
     * must exist. Linking by email may be done in advance, before its person
     * has ever signed in, and stays pending until they do.
     */
    if (hasUid && typeof body.linkedUid === "string") {
      const user = await auth.getUser(body.linkedUid).catch((error: unknown) => {
        if (isMissingAccount(error)) return null;
        throw authUnavailable(error);
      });
      if (!user) {
        throw new ApiError(409, "That account no longer exists.");
      }
      const google = user.providerData.some((provider) => provider.providerId === "google.com");
      if (!google || !user.emailVerified) {
        throw new ApiError(409, "That account is not a verified Google sign-in, so it cannot be linked.");
      }
      const email = user.email?.toLowerCase() ?? null;
      await assertLinkAvailable(db, {
        email: email ?? `uid:${user.uid}`,
        uid: user.uid,
        exceptTargetId: targetId,
      });
      await targetRef.update({
        linkedUid: user.uid,
        ...(email ? { linkedEmail: email } : {}),
        updatedAt: FieldValue.serverTimestamp(),
      });
      return NextResponse.json({ id: targetId, linkedUid: user.uid, linkedEmail: email });
    }

    const linkedEmail = normaliseLinkEmail(body.linkedEmail);
    if (!linkedEmail) badRequest();
    const linkedUid = await resolveLinkUid(auth, linkedEmail);
    await assertLinkAvailable(db, { email: linkedEmail, uid: linkedUid, exceptTargetId: targetId });

    await targetRef.update({
      linkedEmail,
      // Cleared rather than left behind: changing the address is changing who
      // this seat belongs to, and the old account must not keep the seat.
      ...(linkedUid ? { linkedUid } : { linkedUid: FieldValue.delete() }),
      updatedAt: FieldValue.serverTimestamp(),
    });
    return NextResponse.json({ id: targetId, linkedUid, linkedEmail });
  } catch (error) {
    return sendError(error, "global target link route");
  }
}
