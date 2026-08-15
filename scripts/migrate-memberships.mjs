#!/usr/bin/env node

/**
 * Backfill `users/{uid}/memberships/{groupId}` from the retired single-group
 * profile fields, and stamp `committees/{groupId}.campaignId`.
 *
 * Membership used to live on the profile as `committeeId` + `joinCodeId`.
 * Groups are now many-per-member and eligibility is proven by the membership
 * document, so accounts created before that change need this one-time pass or
 * they will sign in and see no groups.
 *
 *   node scripts/migrate-memberships.mjs --dry-run
 *   node scripts/migrate-memberships.mjs
 *
 * Set FIREBASE_ADMIN_CREDENTIALS in .env.local (or configure ADC) first. The
 * script is idempotent: existing memberships and current ownership tallies are
 * preserved.
 */
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { initAdmin } from "./lib/admin-credential.mjs";

const dryRun = process.argv.includes("--dry-run");

try {
  const projectId = initAdmin();
  if (projectId) console.log(`Project: ${projectId}${dryRun ? " (dry run)" : ""}`);
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(2);
}

const db = getFirestore();
const safeId = (value) => typeof value === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(value);

const [users, codes, committees] = await Promise.all([
  db.collection("users").get(),
  db.collection("joinCodes").get(),
  db.collection("committees").get(),
]);

const campaignByCommittee = new Map();
for (const code of codes.docs) {
  const data = code.data() ?? {};
  if (safeId(data.committeeId) && safeId(data.campaignId) && !campaignByCommittee.has(data.committeeId)) {
    campaignByCommittee.set(data.committeeId, data.campaignId);
  }
}
const nameByCommittee = new Map(committees.docs.map((doc) => [doc.id, doc.data()?.name ?? doc.id]));

let created = 0;
let skipped = 0;
let stamped = 0;

for (const committee of committees.docs) {
  const campaignId = campaignByCommittee.get(committee.id);
  if (!campaignId || committee.data()?.campaignId === campaignId) continue;
  stamped += 1;
  if (!dryRun) await committee.ref.set({ campaignId }, { merge: true });
}

for (const user of users.docs) {
  const profile = user.data() ?? {};
  if (profile.role !== "member" || !safeId(profile.committeeId)) {
    skipped += 1;
    continue;
  }
  const groupId = profile.committeeId;
  const campaignId = campaignByCommittee.get(groupId);
  if (!campaignId) {
    console.warn(`No campaign found for group ${groupId}; skipping ${user.id.slice(0, 6)}…`);
    skipped += 1;
    continue;
  }

  const membershipRef = db.doc(`users/${user.id}/memberships/${groupId}`);
  const [membership, roster] = await Promise.all([
    membershipRef.get(),
    db.doc(`committees/${groupId}/members/${user.id}`).get(),
  ]);
  if (membership.exists) {
    skipped += 1;
    continue;
  }

  created += 1;
  if (dryRun) continue;
  await membershipRef.set({
    groupId,
    groupName: nameByCommittee.get(groupId) ?? groupId,
    campaignId,
    position: roster.data()?.position ?? "member",
    role: "member",
    joinedByCodeId: profile.joinCodeId ?? "",
    active: roster.exists ? roster.data()?.active !== false : true,
    joinedAt: roster.data()?.joinedAt ?? FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });
}

// The per-leader group cap counts through groupOwners/{uid}. A leader whose
// groups predate that counter would otherwise start again from zero and be
// able to create a second full allowance.
const ownedByLeader = new Map();
for (const committee of committees.docs) {
  const ownerUid = committee.data()?.ownerUid;
  if (!safeId(ownerUid)) continue;
  ownedByLeader.set(ownerUid, (ownedByLeader.get(ownerUid) ?? 0) + 1);
}

let tallied = 0;
for (const [ownerUid, count] of ownedByLeader) {
  const tallyRef = db.doc(`groupOwners/${ownerUid}`);
  if (dryRun) {
    const existing = await tallyRef.get();
    if (!Number.isInteger(existing.data()?.count) || Number(existing.data()?.count) < count) {
      tallied += 1;
    }
    continue;
  }
  await db.runTransaction(async (transaction) => {
    const existing = await transaction.get(tallyRef);
    if (Number.isInteger(existing.data()?.count) && Number(existing.data()?.count) >= count) return;
    tallied += 1;
    transaction.set(tallyRef, {
      count,
      updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });
  });
}

console.log(`${dryRun ? "Would create" : "Created"} ${created} membership document(s), ` +
  `${dryRun ? "would stamp" : "stamped"} ${stamped} group campaign link(s), ` +
  `${dryRun ? "would set" : "set"} ${tallied} ownership tally document(s), skipped ${skipped} user(s).`);
console.log("Group leaders are not inferred: set committees/{groupId}.ownerUid by hand for existing groups.");
