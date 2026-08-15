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
/** Firebase Auth returns at most 1000 accounts per listing page. */
const AUTH_PAGE_SIZE = 1000;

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

    // Auth is the roll of who exists, not Firestore. A profile document is
    // only written when somebody joins a group, so listing profiles hides
    // everyone who signed in and stopped there — exactly the people an
    // administrator is looking for when they ask why someone is missing.
    const profileById = new Map(userSnapshot.docs
      .filter((snapshot) => safeId(snapshot.id))
      .map((snapshot) => [snapshot.id, snapshot.data() ?? {}]));
    const authById = new Map<string, UserRecord>();
    let accessUnavailable = false;
    let accessErrorCode = "";
    try {
      let pageToken: string | undefined;
      do {
        const page = await getAdminAuth().listUsers(AUTH_PAGE_SIZE, pageToken);
        for (const record of page.users) {
          if (safeId(record.uid)) authById.set(record.uid, record);
        }
        pageToken = page.pageToken;
      } while (pageToken && authById.size < USER_LIMIT);
    } catch (error) {
      // The error code says why (a missing IAM role reads as
      // auth/insufficient-permission) and names nobody, so it is safe to
      // report. Without it an administrator is told only that something is
      // wrong, which is the position this route was in.
      accessErrorCode = typeof (error as { code?: unknown })?.code === "string"
        ? (error as { code: string }).code
        : "unknown";
      console.error(`users route: auth listing unavailable (${accessErrorCode})`);
      accessUnavailable = true;
    }

    const uids = accessUnavailable
      ? [...profileById.keys()]
      : [...new Set([...authById.keys(), ...profileById.keys()])];
    const truncated = uids.length > USER_LIMIT;
    const known = new Set(uids.slice(0, USER_LIMIT));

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

    const users: AdminUserRecord[] = [...known].map((uid) => {
      const profile = profileById.get(uid) ?? {};
      const auth = authById.get(uid);
      const officer = officerByUid.get(uid) ?? null;
      // The Google display name stands in until someone sets their own, so an
      // account with no profile is still a name rather than a bare UID.
      const displayName = typeof profile.displayName === "string" && profile.displayName.length > 0
        ? profile.displayName
        : auth?.displayName ?? "";
      return {
        uid,
        displayName: displayName || auth?.email || "Unknown",
        email: typeof profile.email === "string" ? profile.email : auth?.email ?? "",
        admin: hasAdminClaims(auth?.customClaims),
        signedInEver: Boolean(auth),
        // Someone with an account but no profile has signed in and gone no
        // further; they cannot be scored or score until they finish joining.
        onboarded: profileById.has(uid),
        lastSignInAt: isoOrNull(auth?.metadata.lastSignInTime),
        groups: (groupsByUid.get(uid) ?? []).sort((left, right) =>
          left.groupName.localeCompare(right.groupName)),
        globalTargetId: officer?.id ?? null,
        globalTargetTitle: officer?.title ?? null,
      };
    }).sort((left, right) => left.displayName.localeCompare(right.displayName, undefined, { sensitivity: "base" }) ||
      left.uid.localeCompare(right.uid));

    const payload: AdminUserList = { users, truncated, accessUnavailable,
      ...(accessErrorCode ? { accessErrorCode } : {}) };
    return NextResponse.json(payload);
  } catch (error) {
    return sendError(error, "users route");
  }
}
