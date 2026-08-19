import { FieldValue } from "firebase-admin/firestore";
import { NextResponse } from "next/server";
import { getAdminAuth, getAdminDb } from "../../../lib/server/admin";
import { normaliseDisplayName } from "../../../lib/server/domain";
import {
  assertLinkAvailable,
  normaliseLinkEmail,
  resolveLinkUid,
} from "../../../lib/server/officer-links";
import {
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

    /**
     * An officer is configured before an evaluation opens, which is often
     * before that officer has opened the app at all. So an address that has
     * never signed in is recorded as a pending link rather than refused: it
     * resolves to a UID by itself the first time that Google account arrives.
     */
    const linkedEmail = body.email === undefined || body.email === "" ? null : normaliseLinkEmail(body.email);
    if (body.email !== undefined && body.email !== "" && !linkedEmail) badRequest();
    let linkedUid: string | null = null;
    if (linkedEmail) {
      linkedUid = await resolveLinkUid(getAdminAuth(), linkedEmail);
      await assertLinkAvailable(getAdminDb(), { email: linkedEmail, uid: linkedUid });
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
      // The address is kept whether or not it resolved; the UID only once
      // there is an account behind it.
      ...(linkedEmail ? { linkedEmail } : {}),
      ...(linkedUid ? { linkedUid } : {}),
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
