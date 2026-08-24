/**
 * Raise old campaign thresholds to the three-respondent privacy floor.
 *
 * Result routes already enforce the floor at read time. This optional repair
 * makes stored campaign policy agree with that boundary for audits and future
 * tooling. Thresholds above three are deliberately preserved.
 *
 * Usage:
 *   node scripts/enforce-min-respondents.mjs            # report only
 *   node scripts/enforce-min-respondents.mjs --apply    # write the change
 */

import { getFirestore } from "firebase-admin/firestore";
import { initAdmin } from "./lib/admin-credential.mjs";

const apply = process.argv.includes("--apply");
const projectId = initAdmin();
const db = getFirestore();
console.log(`project: ${projectId}`);

const snapshot = await db.collection("campaigns").get();
const stale = snapshot.docs.filter((campaign) =>
  !Number.isInteger(campaign.data()?.minRespondents) || Number(campaign.data()?.minRespondents) < 3);

console.log(`campaigns: ${snapshot.size}`);
console.log(`below the privacy floor of 3: ${stale.length}`);
for (const campaign of stale) {
  const data = campaign.data() ?? {};
  console.log(`  ${campaign.id}  ${data.title ?? "(untitled)"}  status=${data.status ?? "?"}`);
}

if (!apply) {
  console.log(stale.length ? "\nrun again with --apply to raise these to 3" : "\nnothing to change");
  process.exit(0);
}

const writer = db.bulkWriter();
const writes = stale.map((campaign) => writer.update(campaign.ref, { minRespondents: 3 }));
await writer.close();
await Promise.all(writes);
console.log(`\nraised ${stale.length} ${stale.length === 1 ? "campaign" : "campaigns"} to 3`);
