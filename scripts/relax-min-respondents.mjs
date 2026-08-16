/**
 * Lower the stored suppression threshold on existing campaigns.
 *
 * The five-respondent floor was removed from the code, but every campaign
 * created before that still carries `minRespondents: 5` in Firestore, and the
 * results routes read the campaign's own value. Until this runs, a group that
 * has finished still reports "Hidden" for every person.
 *
 * Five was never a decision anybody made here; it was the old imposed floor.
 * Only that exact value is lowered, so a threshold somebody deliberately set
 * to something else is left alone.
 *
 * Usage:
 *   node scripts/relax-min-respondents.mjs            # report only
 *   node scripts/relax-min-respondents.mjs --apply    # write the change
 */

import { getFirestore } from "firebase-admin/firestore";
import { initAdmin } from "./lib/admin-credential.mjs";

const apply = process.argv.includes("--apply");
const projectId = initAdmin();
const db = getFirestore();
console.log(`project: ${projectId}`);

const snapshot = await db.collection("campaigns").get();
const stale = snapshot.docs.filter((campaign) => campaign.data()?.minRespondents === 5);

console.log(`campaigns: ${snapshot.size}`);
console.log(`carrying the old floor of 5: ${stale.length}`);
for (const campaign of stale) {
  const data = campaign.data() ?? {};
  console.log(`  ${campaign.id}  ${data.title ?? "(untitled)"}  status=${data.status ?? "?"}`);
}

if (!apply) {
  console.log(stale.length ? "\nrun again with --apply to lower these to 1" : "\nnothing to change");
  process.exit(0);
}

const writer = db.bulkWriter();
const writes = stale.map((campaign) => writer.update(campaign.ref, { minRespondents: 1 }));
await writer.close();
await Promise.all(writes);
console.log(`\nlowered ${stale.length} ${stale.length === 1 ? "campaign" : "campaigns"} to 1`);
