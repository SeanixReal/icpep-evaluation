import { NextResponse } from "next/server";
import type { UserRecord } from "firebase-admin/auth";
import { getAdminAuth, getAdminDb } from "../../../lib/server/admin";
import { safeId, validPosition } from "../../../lib/server/domain";
import {
  hasAdminClaims,
  requireAdminClaim,
  sendError,
  verifyBearerToken,
} from "../../../lib/server/http";
import type { AdminUserGroup, AdminUserList, AdminUserRecord } from "../../../lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** One page of the directory; enough for a chapter, and a bounded fan-out. */
const USER_LIMIT = 500;
/** Firebase Auth accepts at most 100 identifiers per lookup. */
const AUTH_LOOKUP_CHUNK = 100;

function isoOrNull(value: string | undefined): string | null {
  if (!value) return null;
  const millis = Date.parse(value);
  return Number.isFinite(millis) ? new Date(millis).toISOString() : null;
}

/**
 * The people directory for the admin console: who has signed in, which groups
 * they belong to, whether they hold the admin claim, and whether their account
 * backs a club-wide officer record.
 *
 * Deliberately absent: everything about ballots. Who submitted, who is
 * mid-draft, and what they scored stay out of this payload. A per-person
 * participation column is the first step towards a per-person score column,
 * and the whole evaluation is sold to members as unattributable.
 */
export async function GET(request: Request): Promise<NextResponse> {
  try {
    const token = await verifyBearerToken(request);
    requireAdminClaim(token);

    const db = getAdminDb();
    const [userSnapshot, membershipSnapshot, globalSnapshot] = await Promise.all([
      db.collection("users").limit(USER_LIMIT + 1).get(),
      db.collectionGroup("memberships").get(),
      db.collection("globalTargets").get(),
    ]);

    const truncated = userSnapshot.size > USER_LIMIT;
    const docs = userSnapshot.docs.slice(0, USER_LIMIT).filter((snapshot) => safeId(snapshot.id));
    const uids = docs.map((snapshot) => snapshot.id);
    const known = new Set(uids);

    // A collection-group read returns every user's memberships at once. Walk
    // each document back to users/{uid} rather than trusting a stored field.
    const groupsByUid = new Map<string, AdminUserGroup[]>();
    for (const snapshot of membershipSnapshot.docs) {
      const userRef = snapshot.ref.parent.parent;
      if (!userRef || userRef.parent.id !== "users" || !known.has(userRef.id)) continue;
      if (!safeId(snapshot.id)) continue;
      const data = snapshot.data() ?? {};
      groupsByUid.set(userRef.id, [...(groupsByUid.get(userRef.id) ?? []), {
        groupId: snapshot.id,
        groupName: typeof data.groupName === "string" ? data.groupName : snapshot.id,
        position: validPosition(data.position) ? data.position : "member",
        role: data.role === "leader" ? "leader" : "member",
        active: data.active === true,
      }]);
    }

    const officerByUid = new Map<string, { id: string; displayName: string; title: string }>();
    for (const snapshot of globalSnapshot.docs) {
      const data = snapshot.data() ?? {};
      if (typeof data.linkedUid !== "string" || !safeId(data.linkedUid)) continue;
      officerByUid.set(data.linkedUid, {
        id: snapshot.id,
        displayName: typeof data.displayName === "string" ? data.displayName : "Officer",
        title: typeof data.title === "string" ? data.title : "Officer",
      });
    }

    // Custom claims and sign-in metadata live in Auth, not Firestore, and
    // reading them needs firebaseauth.users.get on the service account. A
    // deployment whose credential lacks it should still get the directory
    // rather than a blank console, so the lookup degrades instead of throwing.
    const chunks: string[][] = [];
    for (let index = 0; index < uids.length; index += AUTH_LOOKUP_CHUNK) {
      chunks.push(uids.slice(index, index + AUTH_LOOKUP_CHUNK));
    }
    const authByUid = new Map<string, UserRecord>();
    let accessUnavailable = false;
    try {
      const authResults = await Promise.all(chunks.map((chunk) =>
        getAdminAuth().getUsers(chunk.map((uid) => ({ uid })))));
      for (const result of authResults) {
        for (const record of result.users) authByUid.set(record.uid, record);
      }
    } catch {
      // Deliberately no detail in the log: the identity values are the thing
      // being protected. The flag tells the console what it cannot show.
      console.error("users route: auth lookup unavailable");
      accessUnavailable = true;
    }

    const users: AdminUserRecord[] = docs.map((snapshot) => {
      const data = snapshot.data() ?? {};
      const auth = authByUid.get(snapshot.id);
      const officer = officerByUid.get(snapshot.id) ?? null;
      return {
        uid: snapshot.id,
        displayName: typeof data.displayName === "string" ? data.displayName : "Member",
        email: typeof data.email === "string" ? data.email : auth?.email ?? "",
        admin: hasAdminClaims(auth?.customClaims),
        // A Firestore profile without an Auth record means the account was
        // deleted from Auth; surface it rather than hiding a dangling row.
        signedInEver: Boolean(auth),
        lastSignInAt: isoOrNull(auth?.metadata.lastSignInTime),
        groups: (groupsByUid.get(snapshot.id) ?? []).sort((left, right) =>
          left.groupName.localeCompare(right.groupName)),
        globalTargetId: officer?.id ?? null,
        globalTargetTitle: officer?.title ?? null,
      };
    }).sort((left, right) => left.displayName.localeCompare(right.displayName, undefined, { sensitivity: "base" }) ||
      left.uid.localeCompare(right.uid));

    const payload: AdminUserList = { users, truncated, accessUnavailable };
    return NextResponse.json(payload);
  } catch (error) {
    return sendError(error, "users route");
  }
}
