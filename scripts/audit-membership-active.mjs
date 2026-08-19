#!/usr/bin/env node

/**
 * Read-only. Membership documents that belong to nobody.
 *
 * Two kinds, from two causes:
 *
 *   no `active` field   A merging set wrote a fragment onto a path where no
 *                       membership existed. The dashboard now asks for
 *                       active === true, so these are already hidden.
 *
 *   placeholder owner   A fan-out walked a group's whole roster and wrote a
 *                       membership per row, including the rows added before
 *                       their person had signed in. Those IDs are roster IDs,
 *                       not Auth UIDs, so `users/{placeholderId}` is a tree
 *                       for an account that cannot exist. Some of these carry
 *                       active: true and are invisible only because nobody can
 *                       ever sign in as them.
 *
 *   node scripts/audit-membership-active.mjs
 *
 * Writes nothing. Pair with backfill-membership-cleanup.mjs to remove them.
 */
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { initAdmin } from "./lib/admin-credential.mjs";

initAdmin();
const db = getFirestore();

const snapshot = await db.collectionGroup("memberships").get();
const rows = [];
for (const doc of snapshot.docs) {
  const parent = doc.ref.parent.parent;
  if (!parent || parent.parent.id !== "users") continue;
  rows.push({ ref: doc.ref, uid: parent.id, groupId: doc.id, data: doc.data() ?? {} });
}

// One Auth lookup per distinct account, not per membership.
const uids = [...new Set(rows.map((row) => row.uid))];
const exists = new Map();
for (let index = 0; index < uids.length; index += 100) {
  const batch = uids.slice(index, index + 100);
  const found = await getAuth().getUsers(batch.map((uid) => ({ uid })));
  found.users.forEach((user) => exists.set(user.uid, true));
  batch.forEach((uid) => { if (!exists.has(uid)) exists.set(uid, false); });
}

const orphaned = [];
const fragments = [];
for (const row of rows) {
  if (!exists.get(row.uid)) { orphaned.push(row); continue; }
  if (row.data.active === undefined) fragments.push(row);
}

const real = rows.length - orphaned.length - fragments.length;
console.log(`memberships scanned:        ${rows.length}`);
console.log(`belong to a real account:   ${real}`);
console.log(`owner has no Auth account:  ${orphaned.length}`);
console.log(`fragment with no active:    ${fragments.length}\n`);

const show = (label, list) => {
  if (list.length === 0) return;
  console.log(label);
  for (const row of list.slice(0, 25)) {
    console.log(`  ${row.ref.path}`);
    console.log(`    active: ${String(row.data.active)}   fields: ${Object.keys(row.data).sort().join(", ")}`);
  }
  if (list.length > 25) console.log(`  ...and ${list.length - 25} more`);
  console.log();
};

show("Owner has no Auth account (placeholder fan-out):", orphaned);
show("Fragment, never a real membership (merging set):", fragments);

if (orphaned.length === 0 && fragments.length === 0) {
  console.log("OK - every membership belongs to an account that exists.");
} else {
  console.log(`${orphaned.length + fragments.length} document(s) belong to nobody.`);
  console.log("None is reachable: a fragment fails the active === true read, and a");
  console.log("placeholder ID has no account that could ever sign in as it.");
}
