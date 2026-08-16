/**
 * Move an evaluation that is already open onto the current rubric.
 *
 * Opening freezes the rubric on purpose: people score against those exact
 * criteria on that exact scale, and the answers they gave only mean anything
 * next to them. So this cannot preserve them. Every draft and every submitted
 * ballot on the campaign is deleted, and everyone scores again from empty.
 *
 * The roster is kept. Targets, the frozen member list and the campaign's open
 * state all survive; only the questions and the answers are replaced.
 *
 * This is the destructive path. The safe one is to close the evaluation and
 * select a different event, which builds a fresh campaign with today's rubric
 * and leaves the old one intact to read.
 *
 * Usage:
 *   node scripts/rebuild-open-rubric.mjs                     # report only
 *   node scripts/rebuild-open-rubric.mjs --apply             # every open campaign
 *   node scripts/rebuild-open-rubric.mjs --apply <id> [<id>] # only these
 */

import { getFirestore } from "firebase-admin/firestore";
import { DEFAULT_RUBRIC_CRITERIA, expectedScoreKeysForRubric } from "../lib/evaluation.ts";
import { initAdmin } from "./lib/admin-credential.mjs";

const args = process.argv.slice(2);
const apply = args.includes("--apply");
const only = new Set(args.filter((value) => !value.startsWith("--")));
const projectId = initAdmin();
const db = getFirestore();
console.log(`project: ${projectId}`);

const wanted = DEFAULT_RUBRIC_CRITERIA.map((criterion) => criterion.id).join(",");
const snapshot = await db.collection("campaigns").get();

const candidates = [];
for (const campaign of snapshot.docs) {
  const data = campaign.data() ?? {};
  const state = data.manualOverride ?? data.status;
  if (state !== "open") continue;
  if (only.size > 0 && !only.has(campaign.id)) continue;
  const [drafts, ballots, criteria] = await Promise.all([
    campaign.ref.collection("drafts").get(),
    campaign.ref.collection("ballots").get(),
    campaign.ref.collection("criteria").get(),
  ]);
  // The pointer and the documents can disagree -- an interrupted run leaves
  // criterionIds updated and the criteria themselves missing -- so both have
  // to match before a campaign counts as already done.
  const listed = Array.isArray(data.criterionIds) ? data.criterionIds.join(",") : "";
  const present = criteria.docs.map((doc) => doc.id).sort().join(",");
  const wantedSorted = DEFAULT_RUBRIC_CRITERIA.map((criterion) => criterion.id).sort().join(",");
  if (listed === wanted && present === wantedSorted) continue;
  candidates.push({ campaign, data, drafts, ballots });
}

console.log(`open campaigns on an older rubric: ${candidates.length}`);
for (const { campaign, data, drafts, ballots } of candidates) {
  const count = Array.isArray(data.criterionIds) ? data.criterionIds.length : 0;
  console.log(`  ${campaign.id}  ${data.title ?? "(untitled)"}`);
  console.log(`    ${count} criteria -> ${DEFAULT_RUBRIC_CRITERIA.length}`);
  console.log(`    deletes ${drafts.size} in-progress and ${ballots.size} submitted`);
}

if (!apply) {
  console.log(candidates.length
    ? "\nrun again with --apply to rebuild these. Scores already given will be deleted."
    : "\nnothing to change");
  process.exit(0);
}

for (const { campaign, drafts, ballots } of candidates) {
  const targetSnapshot = await campaign.ref.collection("targets").get();
  const targets = targetSnapshot.docs
    .map((target) => ({ id: target.id, ...target.data() }))
    .filter((target) => target.active === true)
    .sort((left, right) => (left.order ?? 0) - (right.order ?? 0));

  // Two passes, because the old rubric and the new one share criterion IDs --
  // attendance, respect and the rest survived the cut. Queued together, a
  // BulkWriter gives no ordering between a delete and a write of the same
  // document, and the delete can land last and leave nothing behind.
  const keep = new Set(DEFAULT_RUBRIC_CRITERIA.map((criterion) => criterion.id));
  const existing = await campaign.ref.collection("criteria").get();
  const removing = db.bulkWriter();
  const removals = [];
  for (const doc of [...drafts.docs, ...ballots.docs]) removals.push(removing.delete(doc.ref));
  for (const doc of existing.docs) {
    if (!keep.has(doc.id)) removals.push(removing.delete(doc.ref));
  }
  await removing.close();
  await Promise.all(removals);

  const writer = db.bulkWriter();
  const writes = [];
  for (const criterion of DEFAULT_RUBRIC_CRITERIA) {
    const { id, ...payload } = criterion;
    writes.push(writer.set(campaign.ref.collection("criteria").doc(id), payload));
  }
  writes.push(writer.update(campaign.ref, {
    criterionIds: DEFAULT_RUBRIC_CRITERIA.map((criterion) => criterion.id),
    expectedScoreKeys: expectedScoreKeysForRubric(targets, DEFAULT_RUBRIC_CRITERIA),
  }));
  await writer.close();
  await Promise.all(writes);
  console.log(`  rebuilt ${campaign.id} (${targets.length} people kept, answers cleared)`);
}
console.log(`\nrebuilt ${candidates.length} ${candidates.length === 1 ? "campaign" : "campaigns"}`);
