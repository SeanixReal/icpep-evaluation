import { FieldValue } from "firebase-admin/firestore";
import { NextResponse } from "next/server";
import { getAdminDb } from "../../../lib/server/admin";
import { normaliseGroupName } from "../../../lib/server/domain";
import {
  badRequest,
  readJsonObject,
  requireAdminClaim,
  sendError,
  verifyBearerToken,
} from "../../../lib/server/http";

export const runtime = "nodejs";

/** Admin-created event. Groups later select it to get one isolated campaign. */
export async function POST(request: Request): Promise<NextResponse> {
  try {
    const token = await verifyBearerToken(request);
    requireAdminClaim(token);
    const body = await readJsonObject(request);
    const title = normaliseGroupName(body.title);
    if (!title) badRequest();
    const reference = getAdminDb().collection("events").doc();
    await reference.create({
      title,
      active: true,
      createdBy: token.uid,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    return NextResponse.json({ id: reference.id, title, active: true }, { status: 201 });
  } catch (error) {
    return sendError(error, "event create route");
  }
}
