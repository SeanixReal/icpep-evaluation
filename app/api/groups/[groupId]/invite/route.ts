import { NextResponse } from "next/server";
import { getAdminDb } from "../../../../../lib/server/admin";
import { isActiveJoinCode, safeId } from "../../../../../lib/server/domain";
import {
  ApiError,
  badRequest,
  notFound,
  requireAdminOrGroupOwner,
  sendError,
  verifyBearerToken,
} from "../../../../../lib/server/http";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ groupId: string }> | { groupId: string } };

/** Return only the group's current usable invite code to its leader/admin. */
export async function GET(request: Request, context: RouteContext): Promise<NextResponse> {
  try {
    const token = await verifyBearerToken(request);
    const { groupId } = await context.params;
    if (!safeId(groupId)) badRequest();

    const db = getAdminDb();
    const groupSnapshot = await db.doc(`committees/${groupId}`).get();
    if (!groupSnapshot.exists) notFound();
    const group = groupSnapshot.data() ?? {};
    requireAdminOrGroupOwner(token, group.ownerUid);

    const codeSnapshot = await db.collection("joinCodes").where("committeeId", "==", groupId).get();
    const activeCode = codeSnapshot.docs.find((snapshot) =>
      isActiveJoinCode({ id: snapshot.id, ...snapshot.data() }));
    if (!activeCode) {
      throw new ApiError(409, "This group has no active invite code. Ask an administrator to create one.");
    }

    return NextResponse.json({ joinCode: activeCode.id });
  } catch (error) {
    return sendError(error, "group invite route");
  }
}
