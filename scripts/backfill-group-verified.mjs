#!/usr/bin/env node

/**
 * Mark the groups that predate verification.
 *
 * `verified` is absent on every group made before the field existed, and absent
 * reads as not verified -- which is the right default for anything new and the
 * wrong one for a chapter's real committees, who would suddenly be unable to
 * pick an event.
 *
 * So the ones an administrator created are verified: that account is the one
 * that would be doing the verifying, and creating a group from the console is
 * already that judgement. Anything created by anybody else is left alone, to be
 * looked at and verified by hand, which is the whole point of the field.
 *
 *   node scripts/backfill-group-verified.mjs           # dry run
 *   node scripts/backfill-group-verified.mjs --apply
 */
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { initAdmin } from "./lib/admin-credential.mjs";

const apply = process.argv.includes("--apply");

initAdmin();
const db = getFirestore();

const groups = await db.collection("committees").get();
const adminCache = new Map();
const isAdmin = async (uid) => {
  if (!uid) return false;
  if (adminCache.has(uid)) return adminCache.get(uid);
  const claims = await getAuth().getUser(uid).then((u) => u.customClaims ?? {}).catch(() => null);
  const admin = claims ? claims.admin === true || claims.role === "admin" : false;
  adminCache.set(uid, admin);
  return admin;
};

const toVerify = [];
const leaveAlone = [];
let already = 0;

for (const group of groups.docs) {
  const data = group.data() ?? {};
  if (data.verified === true) { already += 1; continue; }
  const byAdmin = await isAdmin(data.createdBy);
  (byAdmin ? toVerify : leaveAlone).push({ ref: group.ref, name: data.name ?? group.id, createdBy: data.createdBy });
}

console.log(`groups: ${groups.size}   already verified: ${already}\n`);
for (const g of toVerify) console.log(`  VERIFY  ${g.name}`);
for (const g of leaveAlone) console.log(`  LEAVE   ${g.name}   (created by ${g.createdBy ?? "unknown"}, not an administrator)`);

if (toVerify.length === 0) {
  console.log("\nNothing to verify.");
} else if (!apply) {
  console.log(`\nDry run. Re-run with --apply to verify ${toVerify.length} group(s).`);
} else {
  const writer = db.bulkWriter();
  const writes = toVerify.map((g) => writer.update(g.ref, { verified: true }));
  await writer.close();
  await Promise.all(writes);
  console.log(`\nVerified ${toVerify.length} group(s).`);
}
if (leaveAlone.length) {
  console.log("\nThe ones left alone need a look before they can run a chapter event.");
}
