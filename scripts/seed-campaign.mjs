#!/usr/bin/env node

/**
 * Seed the first live ICpEP campaign with the shared Admin SDK credential.
 *
 *   node scripts/seed-campaign.mjs \
 *     --campaign-id icpep-2026-evaluation \
 *     --committee-id icpep-2026 \
 *     --join-code <private-random-code> \
 *     --ends-at 2026-08-19T23:59:00+08:00
 *
 * Existing campaigns are left untouched (exit 0) unless --force is supplied.
 * Needs the same credential as every other operator script; see
 * scripts/lib/admin-credential.mjs. The target/rubric constants below are
 * intentionally reviewable and can be replaced by JSON through
 * SEED_TARGETS_JSON / SEED_CRITERIA_JSON when needed.
 */
import { FieldValue, Timestamp, getFirestore } from "firebase-admin/firestore";
import { initAdmin } from "./lib/admin-credential.mjs";

// The target roster is intentionally empty at seed time. Opening a campaign
// snapshots every active member from committees/{committeeId}/members into
// campaigns/{campaignId}/targets through the trusted server route.
const DEFAULT_TARGETS = [];

const DEFAULT_CRITERIA = [
  ["attendance", "Attendance", "Attends required activities and is reliably present."],
  ["presentation", "Presentation", "Presents ideas and updates clearly and confidently."],
  ["participation", "Participation", "Participates constructively in committee work."],
  ["respect", "Respect", "Treats fellow members with respect and professionalism."],
  ["deadlines", "Meeting deadlines", "Meets agreed deadlines and communicates risks early."],
  ["project-execution", "Project execution", "Translates plans into organised, effective delivery."],
  ["report-writing", "Report writing", "Produces accurate, clear, and well-structured reports."],
  ["leadership-initiative", "Leadership / initiative", "Takes ownership and starts useful work without being prompted."],
  ["creative-approach", "Creative approach", "Applies practical, creative approaches to challenges."],
  ["project-knowledge", "Project knowledge", "Understands the project goals, responsibilities, and current status."],
];

function flag(name, fallback) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : fallback;
}

function parseTimestamp(value, flagName) {
  if (!value) return undefined;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) throw new Error(`${flagName} must be an ISO timestamp.`);
  return Timestamp.fromDate(date);
}

function parseJsonEnv(name, fallback) {
  if (!process.env[name]) return fallback;
  try {
    const parsed = JSON.parse(process.env[name]);
    if (!Array.isArray(parsed)) throw new Error("must be an array");
    return parsed;
  } catch (error) {
    throw new Error(`${name} must be valid JSON array: ${error instanceof Error ? error.message : "invalid value"}`);
  }
}

const campaignId = flag("--campaign-id", process.env.SEED_CAMPAIGN_ID || "icpep-2026-evaluation");
const title = flag("--title", process.env.SEED_CAMPAIGN_TITLE || "ICpEP member evaluation");
const committeeId = flag("--committee-id", process.env.SEED_COMMITTEE_ID || "icpep-2026");
const committeeName = flag("--committee-name", process.env.SEED_COMMITTEE_NAME || "ICpEP 2026");
// No guessable production join code is committed. The operator must provide
// one explicitly and share it only with eligible voters.
const joinCode = (flag("--join-code", process.env.SEED_JOIN_CODE || "") || "").trim().toUpperCase().replace(/\s+/g, "");
const endsAt = parseTimestamp(flag("--ends-at", process.env.SEED_ENDS_AT), "--ends-at");
const force = process.argv.includes("--force");
const createdBy = process.env.FIREBASE_ADMIN_UID || "seed-script";
const targets = parseJsonEnv("SEED_TARGETS_JSON", DEFAULT_TARGETS);
const criteria = parseJsonEnv("SEED_CRITERIA_JSON", DEFAULT_CRITERIA);

if (!campaignId || !committeeId || !joinCode || criteria.length === 0) {
  console.error("campaign id, committee id, a join code, and at least one criterion are required.");
  process.exit(2);
}
if (process.argv.includes("--starts-at") || process.env.SEED_STARTS_AT) {
  console.error("--starts-at is no longer supported. Open the evaluation explicitly after the roster is ready.");
  process.exit(2);
}
if (endsAt && endsAt.toMillis() <= Date.now()) {
  console.error("--ends-at must be in the future.");
  process.exit(2);
}

try {
  initAdmin();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(2);
}

const db = getFirestore();
const campaignRef = db.doc(`campaigns/${campaignId}`);
const existing = await campaignRef.get();
if (existing.exists && !force) {
  console.log(`Campaign ${campaignId} already exists; leaving it unchanged. Use --force to replace seed data.`);
  process.exit(0);
}
if (existing.exists && force) {
  const [drafts, ballots] = await Promise.all([
    db.collection(`campaigns/${campaignId}/drafts`).limit(1).get(),
    db.collection(`campaigns/${campaignId}/ballots`).limit(1).get(),
  ]);
  if (!drafts.empty || !ballots.empty) {
    console.error(`Refusing to force-reseed ${campaignId}: it already has draft or final ballot data. Use a new campaign ID.`);
    process.exit(2);
  }
}

const targetRecords = targets.map((target, order) => ({
  id: target[0],
  displayName: target[1],
  role: target[2],
  order,
  active: true,
}));
const criterionRecords = criteria.map((criterion, order) => ({
  id: criterion[0],
  label: criterion[1],
  prompt: criterion[2],
  order,
  active: true,
  min: 1,
  max: 10,
}));
if (targetRecords.some((target) =>
  !/^[A-Za-z0-9_-]{1,128}$/.test(String(target.id)) ||
  typeof target.displayName !== "string" || target.displayName.trim().length < 2 ||
  !["member", "president", "execom"].includes(target.role))) {
  console.error("Targets must have unique safe IDs, names, and member/president/execom roles.");
  process.exit(2);
}
if (new Set(targetRecords.map((target) => target.id)).size !== targetRecords.length ||
    criterionRecords.length !== criteria.length ||
    criterionRecords.some((criterion) => !/^[A-Za-z0-9_-]{1,128}$/.test(String(criterion.id)) || !criterion.label || !criterion.prompt) ||
    new Set(criterionRecords.map((criterion) => criterion.id)).size !== criterionRecords.length) {
  console.error("Targets and criteria need unique safe IDs, and every criterion needs a label and a prompt.");
  process.exit(2);
}
const targetIds = targetRecords.map((target) => target.id);
const criterionIds = criterionRecords.map((criterion) => criterion.id);
const expectedScoreKeys = targetIds.flatMap((targetId) => criterionIds.map((criterionId) => `${targetId}__${criterionId}`));
const campaign = {
  title,
  description: "Confidential ICpEP member peer evaluation.",
  eligibleCommitteeIds: [committeeId],
  targetIds,
  criterionIds,
  expectedScoreKeys,
  rubricVersion: 1,
  minRespondents: 3,
  rosterVersion: 1,
  // Opening is the roster freeze, so a seeded evaluation always waits in
  // draft for an explicit open action by its leader or an administrator.
  status: "draft",
  manualOverride: null,
  createdBy,
  createdAt: FieldValue.serverTimestamp(),
  updatedAt: FieldValue.serverTimestamp(),
};
if (endsAt) campaign.endsAt = endsAt;

const batch = db.batch();
batch.set(db.doc(`committees/${committeeId}`), {
  name: committeeName,
  active: true,
  campaignId,
  createdBy,
  updatedAt: FieldValue.serverTimestamp(),
}, { merge: true });
batch.set(db.doc(`joinCodes/${joinCode}`), {
  committeeId,
  campaignId,
  label: `${committeeName} join code`,
  active: true,
  createdBy,
  updatedAt: FieldValue.serverTimestamp(),
}, { merge: true });
batch.set(campaignRef, campaign, { merge: false });
for (const target of targetRecords) {
  const { id, ...payload } = target;
  batch.set(db.doc(`campaigns/${campaignId}/targets/${id}`), payload, { merge: false });
}
for (const criterion of criterionRecords) {
  const { id, ...payload } = criterion;
  batch.set(db.doc(`campaigns/${campaignId}/criteria/${id}`), payload, { merge: false });
}
await batch.commit();
console.log(`${force ? "Replaced" : "Seeded"} campaign ${campaignId} with ${targetIds.length} targets and ${criterionIds.length} criteria.`);
