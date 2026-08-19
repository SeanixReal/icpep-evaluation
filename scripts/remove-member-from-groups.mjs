#!/usr/bin/env node

/**
 * Take one account off every group roster it is on.
 *
 * The console does this a group at a time, which is right for a leader tidying
 * their own roster and wrong for an officer who joined nine committees to look
 * around and is now a voter in all of them.
 *
 * Deactivation, never deletion, and both halves move together: the member's own
 * users/{uid}/memberships/{groupId} and the group's PII-free roster copy. Rules
 * read both, so leaving one behind produces an account that is half in the
 * group. Restoring is the same operation with --restore.
 *
 * What it deliberately does not touch: the frozen target list of any evaluation
 * already open. Somebody removed mid-evaluation stops being able to submit but
 * stays on the list everybody else is scoring, because that list is what the
 * scores already given are about. A club-wide officer record is untouched too,
 * so a president stops voting in committees and goes on being evaluated by all
 * of them.
 *
 *   node scripts/remove-member-from-groups.mjs --uid UID           # dry run
 *   node scripts/remove-member-from-groups.mjs --uid UID --apply
 *   node scripts/remove-member-from-groups.mjs --uid UID --apply --restore
 */
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { initAdmin } from "./lib/admin-credential.mjs";

const flag = (name) => {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
};
const uid = flag("--uid");
const apply = process.argv.includes("--apply");
const restore = process.argv.includes("--restore");
const active = restore;

if (!uid || !/^[A-Za-z0-9_-]{1,128}$/.test(uid)) {
  console.error("Usage: node scripts/remove-member-from-groups.mjs --uid UID [--apply] [--restore]");
  process.exit(2);
}

initAdmin();
const db = getFirestore();

const groups = await db.collection("committees").get();
const targets = [];
let leads = 0;

for (const group of groups.docs) {
  const data = group.data() ?? {};
  const roster = await group.ref.collection("members").doc(uid).get();
  const membership = await db.doc(`users/${uid}/memberships/${group.id}`).get();
  if (!roster.exists && !membership.exists) continue;
  const currentlyActive = roster.data()?.active === true || membership.data()?.active === true;
  if (currentlyActive === active) continue;
  if (data.ownerUid === uid) { leads += 1; continue; }
  targets.push({ id: group.id, name: data.name ?? group.id, roster, membership });
}

console.log(`${restore ? "Restoring" : "Removing"} ${uid}\n`);
for (const target of targets) console.log(`  ${restore ? "RESTORE" : "REMOVE "}  ${target.name}`);
if (leads > 0) {
  console.log(`\n  SKIPPED ${leads} group(s) this account leads. Hand those over first,`);
  console.log("          or a group is left with nobody able to open or close it.");
}
if (targets.length === 0) {
  console.log("  nothing to do");
  process.exit(0);
}

if (!apply) {
  console.log(`\nDry run. Re-run with --apply to change ${targets.length} group(s).`);
  process.exit(0);
}

const writer = db.bulkWriter();
const writes = [];
for (const target of targets) {
  if (target.membership.exists) {
    writes.push(writer.update(target.membership.ref, { active, updatedAt: FieldValue.serverTimestamp() }));
  }
  if (target.roster.exists) writes.push(writer.update(target.roster.ref, { active }));
}
await writer.close();
await Promise.all(writes);
console.log(`\n${restore ? "Restored to" : "Removed from"} ${targets.length} group(s).`);
