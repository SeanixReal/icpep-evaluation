import { FieldValue } from "firebase-admin/firestore";
import type { Auth } from "firebase-admin/auth";
import type { Firestore } from "firebase-admin/firestore";
import { ApiError } from "./http";

/**
 * Attaching a club-wide officer to the Google account that is them.
 *
 * A link is what merges an officer who is also a group member into one roster
 * row instead of two, so it is worth setting up before an evaluation opens --
 * which is exactly when the officer may not have opened the app yet. So a link
 * has two stages rather than one:
 *
 *   linkedEmail, no linkedUid   the account has not signed in; pending
 *   linkedEmail + linkedUid     resolved, and the merge will happen
 *
 * The email is never copied into a campaign target or a group roster. It lives
 * on the officer record, which only an administrator can read, and is used to
 * recognise the account when it first appears.
 */

/** A pending or resolved link, as the routes hand it around. */
export interface OfficerLink {
  linkedEmail: string;
  linkedUid?: string;
}

/** Firebase says this precisely; anything else is our problem, not theirs. */
export function isMissingAccount(error: unknown): boolean {
  const code = typeof (error as { code?: unknown })?.code === "string" ? (error as { code: string }).code : "";
  return code === "auth/user-not-found" || code === "auth/email-already-exists";
}

/** Names the deployment fault, and what fixes it, without leaking anything. */
export function authUnavailable(error: unknown): ApiError {
  const code = typeof (error as { code?: unknown })?.code === "string" ? (error as { code: string }).code : "unknown";
  return new ApiError(503,
    "This deployment cannot read Firebase Authentication, so accounts cannot be looked up or linked. "
    + `Grant its service account the Firebase Authentication Admin role. (${code})`);
}

export function normaliseLinkEmail(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  if (email.length === 0 || email.length > 254) return null;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}

/**
 * The UID behind an email, when there is one.
 *
 * A missing account is not an error here -- that is the whole point of a
 * pending link. An account that exists but is not a verified Google sign-in
 * is, because linking one would attach an officer to an identity this app
 * never authenticates.
 */
export async function resolveLinkUid(auth: Auth, email: string): Promise<string | null> {
  const user = await auth.getUserByEmail(email).catch((error: unknown) => {
    // "No such account" is the answer that means pending. Anything else --
    // above all a service account that cannot read Auth -- is a fault at this
    // end, and saying "they must sign in first" about somebody who already has
    // sends an administrator looking in the wrong place.
    if (isMissingAccount(error)) return null;
    throw authUnavailable(error);
  });
  if (!user) return null;
  const google = user.providerData.some((provider) => provider.providerId === "google.com");
  if (!google || !user.emailVerified) {
    throw new ApiError(409, "That account exists but is not a verified Google sign-in, so it cannot be linked.");
  }
  return user.uid;
}

/**
 * One account, one officer record -- at both stages.
 *
 * Uniqueness has to cover the pending email as well as the resolved UID, or
 * two records can be given the same address today and both resolve onto the
 * same person the moment they sign in, each trying to claim their roster row.
 */
export async function assertLinkAvailable(db: Firestore, options: {
  email: string;
  uid?: string | null;
  exceptTargetId?: string;
}): Promise<void> {
  const { email, uid, exceptTargetId } = options;
  const [byEmail, byUid] = await Promise.all([
    db.collection("globalTargets").where("linkedEmail", "==", email).get(),
    uid
      ? db.collection("globalTargets").where("linkedUid", "==", uid).get()
      : Promise.resolve(null),
  ]);
  const clash = [...byEmail.docs, ...(byUid?.docs ?? [])]
    .find((snapshot) => snapshot.id !== exceptTargetId);
  if (!clash) return;
  const name = clash.data()?.displayName;
  throw new ApiError(409, `That account is already linked to ${typeof name === "string" ? name : "another club-wide person"}.`);
}

/**
 * Turn a pending link into a resolved one, the first time its person appears.
 *
 * Called from the paths that have a server-verified Google identity, so the
 * address is one Firebase vouched for rather than one somebody typed. Silent
 * and best-effort by design: an officer record that cannot be reconciled must
 * never stop somebody creating their profile or joining a group.
 *
 * A record already carrying a different UID is left alone. That is an
 * administrator's deliberate link, and an email collision should not quietly
 * move an officer seat from one account to another.
 */
export async function reconcilePendingOfficerLink(db: Firestore, identity: {
  uid: string;
  email: string;
}): Promise<string | null> {
  try {
    const pending = await db.collection("globalTargets")
      .where("linkedEmail", "==", identity.email)
      .limit(2)
      .get();
    const target = pending.docs.find((snapshot) => {
      const linkedUid = snapshot.data()?.linkedUid;
      return typeof linkedUid !== "string" || linkedUid.length === 0;
    });
    if (!target) return null;
    // Another record may already hold this UID from an earlier resolution.
    const held = await db.collection("globalTargets").where("linkedUid", "==", identity.uid).limit(1).get();
    if (!held.empty && held.docs[0].id !== target.id) return null;
    await target.ref.update({
      linkedUid: identity.uid,
      updatedAt: FieldValue.serverTimestamp(),
    });
    return target.id;
  } catch {
    // The officer merge is a convenience; onboarding is not.
    return null;
  }
}
