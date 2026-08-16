import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { NextResponse } from "next/server";
import { DEFAULT_RUBRIC_CRITERIA } from "../../../lib/evaluation";
import { getAdminDb } from "../../../lib/server/admin";
import {
  generateJoinCode,
  groupIdFromName,
  normaliseCode,
  normaliseDisplayName,
  normaliseGroupName,
  timestampMillis,
  validateOnboarding,
} from "../../../lib/server/domain";
import {
  ApiError,
  badRequest,
  conflict,
  isAdmin,
  readJsonObject,
  requireGoogleIdentity,
  sendError,
  verifyBearerToken,
} from "../../../lib/server/http";

export const runtime = "nodejs";

/** A guard against one account filling the project with junk groups. */
const MAX_GROUPS_PER_LEADER = 12;

function optionalTimestamp(value: unknown): Timestamp | null {
  if (value === undefined || value === null || value === "") return null;
  const millis = timestampMillis(value);
  if (millis == null) badRequest();
  return Timestamp.fromMillis(millis);
}

/**
 * Create a group, its evaluation, and its join code together.
 *
 * A group owns exactly one evaluation and shares its document ID with it, so
 * nobody has to wire a campaign to a roster by hand. The evaluation starts in
 * draft with an empty target list: opening it snapshots the people who joined,
 * plus the club-wide roster.
 *
 * Any signed-in member may create a group and becomes its leader, so a class
 * does not wait on an administrator to start. The creator joins their own
 * group unless they opt out, which is how it reaches their sidebar.
 */
export async function POST(request: Request): Promise<NextResponse> {
  try {
    const token = await verifyBearerToken(request);
    requireGoogleIdentity(token);
    if (typeof token.uid !== "string" || !token.uid) throw new ApiError(401, "Authentication required.");
    const admin = isAdmin(token);

    const email = requireGoogleIdentity(token);
    const body = await readJsonObject(request);
    const name = normaliseGroupName(body.name);
    if (!name) badRequest();
    const wantsJoin = body.join === undefined ? true : body.join === true;
    /**
     * A public group is listed to everybody signed in and joined without a
     * code. The code still exists and still works; it is simply no longer the
     * only way in, which is what a chapter-wide group actually wants.
     */
    const visibility = body.visibility === "public" ? "public" : "code";
    // The first leader in a project has no group to join first, so they may
    // supply the name that creates their profile here.
    const requestedName = body.displayName === undefined ? null : normaliseDisplayName(body.displayName);
    if (body.displayName !== undefined && !requestedName) badRequest();
    const requestedCode = body.joinCode === undefined || body.joinCode === ""
      ? null
      : normaliseCode(body.joinCode);
    if (body.joinCode !== undefined && body.joinCode !== "" && !requestedCode) badRequest();
    // A closing date is useful; a start date is not, because opening is what
    // freezes the roster and only a person can decide the roster is complete.
    const endsAt = optionalTimestamp(body.endsAt);
    if (endsAt && endsAt.toMillis() <= Date.now()) badRequest();

    const db = getAdminDb();
    const groupId = groupIdFromName(name);
    const criteria = DEFAULT_RUBRIC_CRITERIA;
    const criterionIds = criteria.map((criterion) => criterion.id);

    const joinCode = await db.runTransaction(async (transaction) => {
      const groupRef = db.doc(`committees/${groupId}`);
      const campaignRef = db.doc(`campaigns/${groupId}`);
      const profileRef = db.doc(`users/${token.uid}`);
      // One contended document per leader. Counting owned groups with a query
      // before the transaction let concurrent requests each observe a count
      // under the limit and all create a group anyway.
      const tallyRef = db.doc(`groupOwners/${token.uid}`);
      const [existingGroup, existingCampaign, profileSnapshot, tallySnapshot] =
        await transaction.getAll(groupRef, campaignRef, profileRef, tallyRef);
      if (existingGroup.exists || existingCampaign.exists) conflict();
      // A leader whose groups predate the counter has no tally yet. Seed it
      // from what they already own, inside the transaction, so the cap holds
      // even if the backfill was never run.
      const ownedCount = Number.isInteger(tallySnapshot.data()?.count)
        ? Number(tallySnapshot.data()?.count)
        : (await transaction.get(db.collection("committees")
            .where("ownerUid", "==", token.uid)
            .limit(MAX_GROUPS_PER_LEADER + 1))).size;
      if (!admin && ownedCount >= MAX_GROUPS_PER_LEADER) {
        throw new ApiError(409, "You already lead the maximum number of groups.");
      }
      const profile = profileSnapshot.exists ? (profileSnapshot.data() ?? {}) : null;
      if (profile && profile.role !== "member") {
        // An administrator sets a group up for other people and stays off it.
        if (requestedName) badRequest();
      }
      const leaderName = normaliseDisplayName(profile?.displayName) ?? requestedName;
      const canBeMember = profile ? profile.role === "member" : Boolean(requestedName);
      const joinAsLeader = wantsJoin && Boolean(leaderName) && canBeMember;
      const needsProfile = joinAsLeader && !profile;
      if (needsProfile && leaderName) {
        const check = validateOnboarding({ fullName: leaderName, email, joinCode: "AAA" });
        if (!check.ok) badRequest();
      }

      // An operator-supplied code must be free; a generated one retries until
      // it is, so creating a group never fails on an unlucky collision.
      let code = requestedCode ?? generateJoinCode();
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const codeSnapshot = await transaction.get(db.doc(`joinCodes/${code}`));
        if (!codeSnapshot.exists) break;
        if (requestedCode) conflict();
        if (attempt === 4) conflict();
        code = generateJoinCode();
      }

      transaction.create(groupRef, {
        name,
        active: true,
        visibility,
        campaignId: groupId,
        ownerUid: token.uid,
        createdBy: token.uid,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
      transaction.set(tallyRef, {
        count: ownedCount + 1,
        updatedAt: FieldValue.serverTimestamp(),
      }, { merge: true });
      transaction.create(campaignRef, {
        title: name,
        description: "Confidential peer evaluation.",
        eligibleCommitteeIds: [groupId],
        rosterCommitteeId: groupId,
        targetIds: [],
        criterionIds,
        expectedScoreKeys: [],
        rubricVersion: 1,
        minRespondents: 1,
        rosterVersion: 1,
        // Always draft. A scheduled campaign would flip to open on its own
        // timestamp without anything freezing the roster, leaving a group that
        // reads as open with nobody to score. Opening is the freeze, so it stays
        // an explicit act by the leader.
        status: "draft",
        manualOverride: null,
        ...(endsAt ? { endsAt } : {}),
        createdBy: token.uid,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
      for (const criterion of criteria) {
        const { id, ...payload } = criterion;
        transaction.create(db.doc(`campaigns/${groupId}/criteria/${id}`), payload);
      }
      transaction.create(db.doc(`joinCodes/${code}`), {
        committeeId: groupId,
        campaignId: groupId,
        label: `${name} join code`,
        active: true,
        createdBy: token.uid,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

      if (joinAsLeader && leaderName) {
        if (needsProfile) {
          transaction.set(profileRef, {
            displayName: leaderName,
            email,
            role: "member",
            photoURL: typeof token.picture === "string" && /^https:\/\//.test(token.picture)
              ? token.picture.slice(0, 2048)
              : null,
            authProvider: "google.com",
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          }, { merge: true });
        }
        transaction.create(db.doc(`users/${token.uid}/memberships/${groupId}`), {
          groupId,
          groupName: name,
          campaignId: groupId,
          position: "member",
          role: "leader",
          joinedByCodeId: code,
          active: true,
          joinedAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
        transaction.create(db.doc(`committees/${groupId}/members/${token.uid}`), {
          displayName: leaderName,
          position: "member",
          active: true,
          joinedAt: FieldValue.serverTimestamp(),
          joinedByCodeId: code,
        });
      }
      return code;
    });

    return NextResponse.json({
      group: { id: groupId, name, active: true, visibility, campaignId: groupId, ownerUid: token.uid },
      joinCode,
    }, { status: 201 });
  } catch (error) {
    return sendError(error, "group create route");
  }
}
