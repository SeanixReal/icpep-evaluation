#!/usr/bin/env node

/**
 * Remove membership documents that belong to nobody.
 *
 * Two bugs wrote them, both fixed:
 *
 *   A fan-out walked a group's whole roster and wrote a membership per row,
 *   including rows added before their person had signed in. Those IDs are
 *   roster IDs, not Auth UIDs, so users/{placeholderId} is a tree for an
 *   account that cannot exist.
 *
 *   Handing a group over demoted the outgoing leader with a merging set, which
 *   creates the document when there is none. An administrator who led a group
 *   without joining it came away with a fragment carrying `role` and nothing
 *   else, and that was enough to put the group in their own sidebar.
 *
 * Deliberately narrow. A membership whose owner simply deleted their Google
 * account is left alone: it is somebody's real history, it is already inactive,
 * and nothing is served by dropping it.
 *
 *   node scripts/cleanup-orphan-memberships.mjs            # dry run
 *   node scripts/cleanup-orphan-memberships.mjs --apply    # delete
 */
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { initAdmin } from "./lib/admin-credential.mjs";

const apply = process.argv.includes("--apply");

initAdmin();
const db = getFirestore();

/** A real membership names the group and the campaign it belongs to. */
const REAL_FIELDS = ["groupId", "campaignId", "position", "joinedByCodeId"];

const snapshot = await db.collectionGroup("memberships").get();
const rows = [];
for (const doc of snapshot.docs) {
  const parent = doc.ref.parent.parent;
  if (!parent || parent.parent.id !== "users") continue;
  rows.push({ ref: doc.ref, uid: parent.id, groupId: doc.id, data: doc.data() ?? {} });
}

const uids = [...new Set(rows.map((row) => row.uid))];
const hasAccount = new Map();
for (let index = 0; index < uids.length; index += 100) {
  const batch = uids.slice(index, index + 100);
  const found = await getAuth().getUsers(batch.map((uid) => ({ uid })));
  found.users.forEach((user) => hasAccount.set(user.uid, true));
  batch.forEach((uid) => { if (!hasAccount.has(uid)) hasAccount.set(uid, false); });
}

const doomed = [];
const kept = [];
for (const row of rows) {
  const fragment = REAL_FIELDS.every((field) => !(field in row.data));
  if (fragment) { doomed.push({ ...row, why: "fragment: no group, no campaign, never a membership" }); continue; }
  if (hasAccount.get(row.uid)) continue;
  // No account. Is this ID a placeholder roster row, or a deleted person?
  const roster = await db.doc(`committees/${row.groupId}/members/${row.uid}`).get();
  if (roster.exists && roster.data()?.placeholder === true) {
    doomed.push({ ...row, why: "placeholder roster ID; no account can ever own this" });
  } else {
    kept.push({ ...row, why: "account deleted; real history, left alone" });
  }
}

console.log(`memberships scanned: ${rows.length}`);
console.log(`to remove:           ${doomed.length}`);
console.log(`orphaned but kept:   ${kept.length}\n`);

for (const row of doomed) console.log(`  REMOVE  ${row.ref.path}\n          ${row.why}`);
if (kept.length) {
  console.log();
  for (const row of kept) console.log(`  KEEP    ${row.ref.path}\n          ${row.why}`);
}

if (doomed.length === 0) {
  console.log("\nNothing to do.");
} else if (!apply) {
  console.log(`\nDry run. Re-run with --apply to delete ${doomed.length} document(s).`);
} else {
  const writer = db.bulkWriter();
  const writes = doomed.map((row) => writer.delete(row.ref));
  await writer.close();
  await Promise.all(writes);
  console.log(`\nDeleted ${doomed.length} document(s).`);
}
