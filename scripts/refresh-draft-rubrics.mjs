/**
 * Move campaigns that have not opened onto the rubric the app ships today.
 *
 * The rubric changed twice: ten criteria became five, and the ten-point scale
 * became five options. A campaign carries its own copy, so one created before
 * either change keeps asking the old questions on the old scale.
 *
 * Only drafts are touched, and only drafts with no drafts or ballots under
 * them. An opened campaign froze its rubric deliberately: people scored each
 * other against those criteria, and rewriting them would leave stored answers
 * pointing at questions nobody was asked.
 *
 * Usage:
 *   node scripts/refresh-draft-rubrics.mjs            # report only
 *   node scripts/refresh-draft-rubrics.mjs --apply    # write the change
 */

import { getFirestore } from "firebase-admin/firestore";
import { DEFAULT_RUBRIC_CRITERIA } from "../lib/evaluation.ts";
import { initAdmin } from "./lib/admin-credential.mjs";

const apply = process.argv.includes("--apply");
const projectId = initAdmin();
const db = getFirestore();
console.log(`project: ${projectId}`);

const wanted = DEFAULT_RUBRIC_CRITERIA.map((criterion) => criterion.id).join(",");
const snapshot = await db.collection("campaigns").get();

const candidates = [];
for (const campaign of snapshot.docs) {
  const data = campaign.data() ?? {};
  if (data.status !== "draft" || data.rosterFrozenAt) continue;
  const current = Array.isArray(data.criterionIds) ? data.criterionIds.join(",") : "";
  if (current === wanted) continue;
  const [drafts, ballots] = await Promise.all([
    campaign.ref.collection("drafts").limit(1).get(),
    campaign.ref.collection("ballots").limit(1).get(),
  ]);
  if (!drafts.empty || !ballots.empty) {
    console.log(`  skipped ${campaign.id} (${data.title ?? "untitled"}) — it already holds answers`);
    continue;
  }
  candidates.push(campaign);
}

console.log(`campaigns: ${snapshot.size}`);
console.log(`drafts on an older rubric: ${candidates.length}`);
for (const campaign of candidates) {
  const data = campaign.data() ?? {};
  const count = Array.isArray(data.criterionIds) ? data.criterionIds.length : 0;
  console.log(`  ${campaign.id}  ${data.title ?? "(untitled)"}  ${count} criteria -> ${DEFAULT_RUBRIC_CRITERIA.length}`);
}

if (!apply) {
  console.log(candidates.length ? "\nrun again with --apply to move these onto the current rubric" : "\nnothing to change");
  process.exit(0);
}

for (const campaign of candidates) {
  const existing = await campaign.ref.collection("criteria").get();
  const batch = db.batch();
  for (const criterion of existing.docs) batch.delete(criterion.ref);
  for (const criterion of DEFAULT_RUBRIC_CRITERIA) {
    const { id, ...payload } = criterion;
    batch.set(campaign.ref.collection("criteria").doc(id), payload);
  }
  batch.update(campaign.ref, {
    criterionIds: DEFAULT_RUBRIC_CRITERIA.map((criterion) => criterion.id),
    // Targets are snapshotted at open, so an unopened campaign has none and
    // its expected cells are still empty.
    expectedScoreKeys: [],
  });
  await batch.commit();
  console.log(`  updated ${campaign.id}`);
}
console.log(`\nmoved ${candidates.length} ${candidates.length === 1 ? "campaign" : "campaigns"} onto the current rubric`);
