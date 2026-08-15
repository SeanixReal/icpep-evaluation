import { NextResponse } from "next/server";
import { getAdminAuth } from "../../../../lib/server/admin";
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

type RouteContext = { params: Promise<{ uid: string }> | { uid: string } };

/**
 * Grant or revoke the administrator claim, the UI equivalent of
 * scripts/set-admin.mjs. Claims live in Auth, so this never touches Firestore.
 */
export async function PATCH(request: Request, context: RouteContext): Promise<NextResponse> {
  try {
    const token = await verifyBearerToken(request);
    requireAdminClaim(token);
    const { uid } = await context.params;
    if (!safeId(uid)) badRequest();
    const body = await readJsonObject(request);
    if (typeof body.admin !== "boolean") badRequest();

    // Without this an administrator can remove the last admin claim in the
    // chapter — their own — and lock everyone out of the console for good.
    if (uid === token.uid && !body.admin) {
      throw new ApiError(409, "You cannot remove your own administrator access. Ask another administrator.");
    }

    const auth = getAdminAuth();
    const existing = await auth.getUser(uid).catch(() => null);
    if (!existing) notFound();

    const claims: Record<string, unknown> = { ...(existing.customClaims ?? {}) };
    if (body.admin) {
      claims.role = "admin";
      claims.admin = true;
    } else {
      delete claims.role;
      delete claims.admin;
    }
    await auth.setCustomUserClaims(uid, claims);
    // A claim only reaches the browser when the ID token is refreshed, which
    // can be an hour away. Revoking refresh tokens makes the change land at
    // the person's next sign-in instead.
    await auth.revokeRefreshTokens(uid);

    return NextResponse.json({ uid, admin: body.admin });
  } catch (error) {
    return sendError(error, "user admin claim route");
  }
}
