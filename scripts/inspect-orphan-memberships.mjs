#!/usr/bin/env node

/**
 * Read-only. Everything about each membership a cleanup would remove, so the
 * decision is made on evidence rather than on a classification.
 *
 * For each one: whether an Auth account exists behind the owner ID, whether a
 * profile document exists, the roster row it claims to correspond to, and the
 * document's own contents. A placeholder's roster row carries a real person's
 * name -- the name is real, the account is not, and only the membership
 * document is in question. The roster row itself is never touched.
 *
 *   node scripts/inspect-orphan-memberships.mjs
 */
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { initAdmin } from "./lib/admin-credential.mjs";

initAdmin();
const db = getFirestore();

const REAL_FIELDS = ["groupId", "campaignId", "position", "joinedByCodeId"];

const snapshot = await db.collectionGroup("memberships").get();
const rows = [];
for (const doc of snapshot.docs) {
  const parent = doc.ref.parent.parent;
  if (!parent || parent.parent.id !== "users") continue;
  rows.push({ ref: doc.ref, uid: parent.id, groupId: doc.id, data: doc.data() ?? {} });
}

const uids = [...new Set(rows.map((row) => row.uid))];
const accounts = new Map();
for (let index = 0; index < uids.length; index += 100) {
  const batch = uids.slice(index, index + 100);
  const found = await getAuth().getUsers(batch.map((uid) => ({ uid })));
  found.users.forEach((user) => accounts.set(user.uid, user));
}

const suspect = [];
for (const row of rows) {
  const fragment = REAL_FIELDS.every((field) => !(field in row.data));
  const noAccount = !accounts.has(row.uid);
  if (fragment || noAccount) suspect.push({ ...row, fragment, noAccount });
}

console.log(`${rows.length} memberships scanned; ${suspect.length} worth looking at.\n`);
console.log("=".repeat(78));

for (const row of suspect) {
  const user = accounts.get(row.uid) ?? null;
  const [profile, roster, group] = await Promise.all([
    db.doc(`users/${row.uid}`).get(),
    db.doc(`committees/${row.groupId}/members/${row.uid}`).get(),
    db.doc(`committees/${row.groupId}`).get(),
  ]);

  console.log(`\nDOCUMENT  ${row.ref.path}`);
  console.log(`GROUP     ${group.data()?.name ?? "(group missing)"}`);
  console.log(`\n  Auth account for this ID`);
  if (user) {
    console.log(`    EXISTS   email: ${user.email ?? "(none)"}`);
    console.log(`             name:  ${user.displayName ?? "(none)"}`);
    console.log(`             created: ${user.metadata?.creationTime ?? "?"}`);
    console.log(`             last signed in: ${user.metadata?.lastSignInTime ?? "never"}`);
  } else {
    console.log(`    NONE     no Google account has ever had this ID`);
  }

  console.log(`\n  Profile document users/${row.uid}`);
  console.log(profile.exists
    ? `    EXISTS   ${profile.data()?.displayName ?? "(no name)"} <${profile.data()?.email ?? "no email"}>  role: ${profile.data()?.role ?? "?"}`
    : `    NONE     this ID has never had a profile`);

  console.log(`\n  Roster row committees/${row.groupId}/members/${row.uid}`);
  if (roster.exists) {
    const data = roster.data() ?? {};
    console.log(`    EXISTS   "${data.displayName}"  placeholder: ${data.placeholder === true}  active: ${data.active}`);
    console.log(`             claimedByUid: ${data.claimedByUid ?? "(unclaimed)"}`);
    console.log(`             >> NOT TOUCHED by cleanup. This person stays on the roster,`);
    console.log(`                stays scored, and stays claimable.`);
  } else {
    console.log(`    NONE     no roster row, so this membership points at nothing`);
  }

  console.log(`\n  The membership document itself`);
  for (const [key, value] of Object.entries(row.data).sort()) {
    const shown = value && typeof value === "object" && "toDate" in value
      ? value.toDate().toISOString()
      : JSON.stringify(value);
    console.log(`    ${key}: ${shown}`);
  }

  const verdict = row.fragment
    ? "ARTEFACT - carries no group, no campaign, no position. Never a join."
    : row.noAccount && roster.data()?.placeholder === true
      ? "ARTEFACT - owner ID is a placeholder roster ID, not an Auth UID."
      : "REAL     - a genuine membership whose owner deleted their account.";
  console.log(`\n  VERDICT  ${verdict}`);
  console.log("\n" + "=".repeat(78));
}
