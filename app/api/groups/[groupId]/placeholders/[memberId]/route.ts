import { FieldValue } from "firebase-admin/firestore";
import { NextResponse } from "next/server";
import { getAdminDb } from "../../../../../../lib/server/admin";
import { normaliseDisplayName, safeId, validPosition } from "../../../../../../lib/server/domain";
import {
  ApiError,
  badRequest,
  conflict,
  notFound,
  readJsonObject,
  requireAdminOrGroupOwner,
  sendError,
  verifyBearerToken,
} from "../../../../../../lib/server/http";

export const runtime = "nodejs";

type RouteContext = {
  params: Promise<{ groupId: string; memberId: string }> | { groupId: string; memberId: string };
};

/**
 * Claim a placeholder, or put one back.
 *
 * Anybody in the group may claim a row for themselves -- they know which name
 * is theirs better than the leader does -- and the leader or an administrator
 * can release a claim when somebody picks the wrong one.
 *
 * A claim never gives the placeholder a vote. It creates the claimant's own
 * membership, keyed by their UID like every other member, and retires the
 * placeholder. That is what keeps one ballot per person intact: ballots are
 * deterministic by UID, the placeholder never had one, and the claimant still
 * has exactly one.
 *
 * The frozen roster is deliberately untouched. If the evaluation is already
 * open, the placeholder is a target other people have been scoring, and that
 * row must not move or double: the claim grants the ability to submit, not a
 * second appearance on the sheet.
 */
export async function PATCH(request: Request, context: RouteContext): Promise<NextResponse> {
  try {
    const token = await verifyBearerToken(request);
    const { groupId, memberId } = await context.params;
    if (!safeId(groupId) || !safeId(memberId) || !memberId.startsWith("ph-")) badRequest();
    if (!safeId(token.uid)) throw new ApiError(401, "Authentication required.");

    const body = await readJsonObject(request);
    const releasing = body.uid === null;
    const requestedUid = releasing ? null : typeof body.uid === "string" ? body.uid : token.uid;
    if (!releasing && !safeId(requestedUid)) badRequest();

    const db = getAdminDb();
    const groupRef = db.doc(`committees/${groupId}`);
    const placeholderRef = db.doc(`committees/${groupId}/members/${memberId}`);

    const result = await db.runTransaction(async (transaction) => {
      const [groupSnapshot, placeholderSnapshot] = await transaction.getAll(groupRef, placeholderRef);
      if (!groupSnapshot.exists || !placeholderSnapshot.exists) notFound();
      const group = groupSnapshot.data() ?? {};
      const placeholder = placeholderSnapshot.data() ?? {};
      if (group.active !== true || placeholder.placeholder !== true) conflict();

      // Claiming for yourself is open to any member. Claiming for somebody
      // else, or undoing a claim, is the leader's correction to make.
      const selfClaim = !releasing && requestedUid === token.uid;
      if (!selfClaim) requireAdminOrGroupOwner(token, group.ownerUid);

      if (releasing) {
        const claimedBy = typeof placeholder.claimedByUid === "string" ? placeholder.claimedByUid : null;
        if (!claimedBy) conflict();
        transaction.update(placeholderRef, {
          active: true,
          claimedByUid: null,
          claimedAt: FieldValue.delete(),
        });
        // The membership created by the claim goes back to being nobody's, so
        // the row is free for the person it actually belongs to.
        transaction.set(db.doc(`committees/${groupId}/members/${claimedBy}`), {
          active: false,
          claimedPlaceholderId: FieldValue.delete(),
        }, { merge: true });
        transaction.set(db.doc(`users/${claimedBy}/memberships/${groupId}`), {
          active: false,
          updatedAt: FieldValue.serverTimestamp(),
        }, { merge: true });
        // Releasing hands the seat back, so the vote goes with it.
        if (safeId(group.campaignId)) {
          transaction.set(db.doc(`campaigns/${group.campaignId}`), {
            frozenVoterIds: FieldValue.arrayRemove(claimedBy),
            updatedAt: FieldValue.serverTimestamp(),
          }, { merge: true });
        }
        return { released: true as const, uid: claimedBy };
      }

      const uid = requestedUid as string;
      if (typeof placeholder.claimedByUid === "string" && placeholder.claimedByUid !== uid) {
        throw new ApiError(409, "Somebody has already claimed this name. Ask your leader to release it first.");
      }

      // One claim each: a second placeholder would put the same person on the
      // sheet twice and invite a second ballot behind the first.
      const claimed = await transaction.get(db
        .collection(`committees/${groupId}/members`)
        .where("claimedByUid", "==", uid)
        .limit(2));
      if (claimed.docs.some((snapshot) => snapshot.id !== memberId)) {
        throw new ApiError(409, "That account has already claimed another name in this group.");
      }

      const rosterName = normaliseDisplayName(placeholder.displayName);
      const position = validPosition(placeholder.position) ? placeholder.position : "member";
      if (!rosterName) conflict();

      /**
       * Whose spelling wins.
       *
       * A leader typing a roster quickly writes "juan dela cruz"; the person
       * writes their own name the way it is actually spelled. When the two are
       * the same name in different case, theirs is the better copy and the
       * roster takes it. When they differ in substance -- a nickname, a
       * married name -- the roster name stands, because it is the one everyone
       * else is already scoring, and the profile follows it instead.
       *
       * Nothing is title-cased on the way through: "de la Cruz", "McDonald"
       * and "van Dijk" are all wrong under any rule simple enough to write.
       */
      const claimantName = normaliseDisplayName(body.displayName);
      const displayName = claimantName && claimantName.toLowerCase() === rosterName.toLowerCase()
        ? claimantName
        : rosterName;

      transaction.update(placeholderRef, {
        // Retired, not deleted: an open campaign froze this row as a target
        // and the scores already given to it belong to that row.
        active: false,
        displayName,
        claimedByUid: uid,
        claimedAt: FieldValue.serverTimestamp(),
      });
      transaction.set(db.doc(`committees/${groupId}/members/${uid}`), {
        displayName,
        position,
        active: true,
        claimedPlaceholderId: memberId,
        joinedAt: FieldValue.serverTimestamp(),
        ...(typeof placeholder.joinedByCodeId === "string" ? { joinedByCodeId: placeholder.joinedByCodeId } : {}),
      }, { merge: true });
      // The seat was frozen into the open run as a target when it opened;
      // claiming it is stepping into that seat, so the claimant inherits the
      // vote that belongs to it. This is the only thing that adds to a frozen
      // voter list, and it is why joining without a placeholder does not.
      if (safeId(group.campaignId)) {
        transaction.set(db.doc(`campaigns/${group.campaignId}`), {
          frozenVoterIds: FieldValue.arrayUnion(uid),
          updatedAt: FieldValue.serverTimestamp(),
        }, { merge: true });
      }
      transaction.set(db.doc(`users/${uid}/memberships/${groupId}`), {
        groupId,
        groupName: typeof group.name === "string" ? group.name : groupId,
        campaignId: typeof group.campaignId === "string" ? group.campaignId : "",
        position,
        role: group.ownerUid === uid ? "leader" : "member",
        active: true,
        joinedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      }, { merge: true });
      return { claimed: true as const, uid, displayName };
    });

    return NextResponse.json({ id: memberId, ...result });
  } catch (error) {
    return sendError(error, "placeholder claim route");
  }
}

/** Remove a placeholder nobody has claimed. Leader or administrator only. */
export async function DELETE(request: Request, context: RouteContext): Promise<NextResponse> {
  try {
    const token = await verifyBearerToken(request);
    const { groupId, memberId } = await context.params;
    if (!safeId(groupId) || !safeId(memberId) || !memberId.startsWith("ph-")) badRequest();

    const db = getAdminDb();
    const groupRef = db.doc(`committees/${groupId}`);
    const placeholderRef = db.doc(`committees/${groupId}/members/${memberId}`);

    await db.runTransaction(async (transaction) => {
      const [groupSnapshot, placeholderSnapshot] = await transaction.getAll(groupRef, placeholderRef);
      if (!groupSnapshot.exists || !placeholderSnapshot.exists) notFound();
      const placeholder = placeholderSnapshot.data() ?? {};
      requireAdminOrGroupOwner(token, groupSnapshot.data()?.ownerUid);
      if (placeholder.placeholder !== true) conflict();
      if (typeof placeholder.claimedByUid === "string") {
        throw new ApiError(409, "Release the claim on this name before removing it.");
      }
      // Deactivated rather than deleted, so a frozen campaign that already
      // carries this row as a target keeps the scores given to it.
      transaction.update(placeholderRef, { active: false });
    });

    return NextResponse.json({ id: memberId, removed: true });
  } catch (error) {
    return sendError(error, "placeholder remove route");
  }
}
