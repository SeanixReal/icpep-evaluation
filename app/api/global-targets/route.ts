import { FieldValue } from "firebase-admin/firestore";
import { NextResponse } from "next/server";
import { getAdminAuth, getAdminDb } from "../../../lib/server/admin";
import { normaliseDisplayName } from "../../../lib/server/domain";
import {
  ApiError,
  badRequest,
  readJsonObject,
  requireAdminClaim,
  sendError,
  verifyBearerToken,
} from "../../../lib/server/http";

export const runtime = "nodejs";

/** Add a club-wide target with a custom title and optional Google identity. */
export async function POST(request: Request): Promise<NextResponse> {
  try {
    const token = await verifyBearerToken(request);
    requireAdminClaim(token);
    const body = await readJsonObject(request);
    const displayName = normaliseDisplayName(body.displayName);
    const title = normaliseDisplayName(body.title);
    if (!displayName || !title) badRequest();

    const linkedEmail = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    if (linkedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(linkedEmail)) badRequest();
    let linkedUid: string | undefined;
    if (linkedEmail) {
      try {
        const user = await getAdminAuth().getUserByEmail(linkedEmail);
        const googleIdentity = user.providerData.some((provider) => provider.providerId === "google.com");
        if (!googleIdentity || !user.emailVerified) throw new Error("not-google");
        linkedUid = user.uid;
      } catch {
        throw new ApiError(409, "That Google account must sign in once before it can be linked.");
      }
    }

    // Only the singleton President role is grouped as president. Vice,
    // assistant, co-, ex-, and other custom officer titles are ExeCom.
    const position = /^(?:(?:icpep|chapter)\s+)?president$/i.test(title)
      ? "president"
      : "execom";
    const reference = getAdminDb().collection("globalTargets").doc();
    const record = {
      displayName,
      title,
      position,
      active: true,
      order: 0,
      ...(linkedEmail && linkedUid ? { linkedEmail, linkedUid } : {}),
      createdBy: token.uid,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    };
    await reference.create(record);
    return NextResponse.json({ id: reference.id, ...record, createdAt: undefined, updatedAt: undefined }, { status: 201 });
  } catch (error) {
    return sendError(error, "global target create route");
  }
}
