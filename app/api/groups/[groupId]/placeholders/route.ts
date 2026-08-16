import { FieldValue } from "firebase-admin/firestore";
import { NextResponse } from "next/server";
import { getAdminDb } from "../../../../../lib/server/admin";
import { normaliseDisplayName, safeId, validPosition } from "../../../../../lib/server/domain";
import {
  ApiError,
  badRequest,
  conflict,
  notFound,
  readJsonObject,
  requireAdminOrGroupOwner,
  sendError,
  verifyBearerToken,
} from "../../../../../lib/server/http";

export const runtime = "nodejs";

/** A guard against a roster being filled with people who never existed. */
const MAX_PLACEHOLDERS = 200;

type RouteContext = { params: Promise<{ groupId: string }> | { groupId: string } };

/**
 * Add somebody to the roster before they have signed in.
 *
 * Waiting for the last person to create an account held up the whole group,
 * and the two things the roster conflates do not actually need each other:
 * being evaluated needs a name, while evaluating needs an account, because
 * one ballot per person is enforced by Auth UID.
 *
 * So a placeholder is scored from the moment it exists and votes never. It
 * holds no UID, which is what makes a second ballot impossible: there is no
 * account here to submit one. When the real person signs in they claim this
 * row, and the claim gives them their own membership rather than handing this
 * row a vote.
 */
export async function POST(request: Request, context: RouteContext): Promise<NextResponse> {
  try {
    const token = await verifyBearerToken(request);
    const { groupId } = await context.params;
    if (!safeId(groupId)) badRequest();

    const body = await readJsonObject(request);
    const displayName = normaliseDisplayName(body.displayName);
    if (!displayName) badRequest();
    const position = body.position === undefined ? "member" : body.position;
    if (!validPosition(position)) badRequest();

    const db = getAdminDb();
    const groupRef = db.doc(`committees/${groupId}`);
    const memberId = `ph-${db.collection("_ids").doc().id}`;

    await db.runTransaction(async (transaction) => {
      const groupSnapshot = await transaction.get(groupRef);
      if (!groupSnapshot.exists) notFound();
      const group = groupSnapshot.data() ?? {};
      if (group.active !== true) conflict();
      requireAdminOrGroupOwner(token, group.ownerUid);

      const existing = await transaction.get(db
        .collection(`committees/${groupId}/members`)
        .where("placeholder", "==", true)
        .limit(MAX_PLACEHOLDERS + 1));
      if (existing.size > MAX_PLACEHOLDERS) {
        throw new ApiError(409, "This group already holds the maximum number of people who have not signed in.");
      }

      transaction.create(db.doc(`committees/${groupId}/members/${memberId}`), {
        displayName,
        position,
        active: true,
        placeholder: true,
        claimedByUid: null,
        addedBy: token.uid,
        joinedAt: FieldValue.serverTimestamp(),
      });
    });

    return NextResponse.json({ id: memberId, displayName, position }, { status: 201 });
  } catch (error) {
    return sendError(error, "placeholder create route");
  }
}
