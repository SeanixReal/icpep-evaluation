#!/usr/bin/env node

/**
 * Read-only. Membership documents that carry no `active` field.
 *
 * The dashboard asks for `active === true` rather than "not inactive", so that
 * a half-formed document -- one a merging set created without anybody ever
 * joining -- cannot put a group in somebody's sidebar. Every writer in this
 * repository sets the field explicitly, but a record predating them would be
 * hidden by that stricter read, so this says whether any exist before the
 * change goes out, and which kind each one is.
 *
 *   node scripts/audit-membership-active.mjs
 *
 * Writes nothing.
 */
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { initAdmin } from "./lib/admin-credential.mjs";

initAdmin();
const db = getFirestore();

/** What a real membership always carries, whoever wrote it. */
const REAL_FIELDS = ["groupId", "groupName", "campaignId", "position", "joinedByCodeId"];

const snapshot = await db.collectionGroup("memberships").get();
let total = 0;
let missing = 0;
let inactive = 0;
const suspects = [];

for (const doc of snapshot.docs) {
  const parent = doc.ref.parent.parent;
  if (!parent || parent.parent.id !== "users") continue;
  total += 1;
  const data = doc.data() ?? {};
  if (data.active === true) continue;
  if (data.active === false) { inactive += 1; continue; }
  missing += 1;
  suspects.push({ path: doc.ref.path, uid: parent.id, groupId: doc.id, data });
}

console.log(`memberships scanned:      ${total}`);
console.log(`active === true:          ${total - missing - inactive}`);
console.log(`active === false:         ${inactive}   (removed on purpose; unaffected)`);
console.log(`no active field at all:   ${missing}\n`);

for (const suspect of suspects) {
  const keys = Object.keys(suspect.data).sort();
  const carried = REAL_FIELDS.filter((field) => field in suspect.data);
  // A real member has a roster row under the group; a phantom never did.
  const roster = await db.doc(`committees/${suspect.groupId}/members/${suspect.uid}`).get();
  const authed = await getAuth().getUser(suspect.uid).then((user) => user.email ?? "(no email)").catch(() => null);
  const verdict = carried.length === 0
    ? "PHANTOM  - leader-transfer artefact; hiding it is the fix"
    : authed === null
      ? "PHANTOM  - no Auth account behind this ID (placeholder fan-out)"
      : roster.exists
        ? "REAL     - needs active: true backfilled before deploy"
        : "ORPHAN   - has fields but no roster row; hiding it is correct";
  console.log(`${verdict}`);
  console.log(`  ${suspect.path}`);
  console.log(`  auth: ${authed ?? "none"}   roster row: ${roster.exists ? "yes" : "no"}`);
  console.log(`  fields: ${keys.join(", ") || "(none)"}\n`);
}

if (missing === 0) console.log("OK - the stricter dashboard read hides nothing that is real.");
