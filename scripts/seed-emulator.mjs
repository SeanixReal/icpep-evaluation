/**
 * Fill a local emulator with enough of a chapter to actually work on.
 *
 * A contributor who starts the emulator gets an empty database, an empty Auth,
 * and a sign-in screen that leads nowhere: no group to open, nobody to score,
 * and no way to reach the admin console. This creates the accounts and the
 * data, so the first thing after `npm run dev` is a working app rather than a
 * setup problem.
 *
 * The accounts are created as google.com identities on purpose. The Auth
 * emulator's sign-in widget lists them under "Sign-in with Google.com", so the
 * real button in the real app reaches a real chooser -- the same flow that
 * ships, with the Google half faked locally.
 *
 * Refuses to run against anything but an emulator. See the guard below.
 */
import { FieldValue } from "firebase-admin/firestore";
import { getAuth } from "firebase-admin/auth";
import { initAdmin } from "./lib/admin-credential.mjs";
import { getFirestore } from "firebase-admin/firestore";
import { DEFAULT_RUBRIC_CRITERIA } from "../lib/evaluation.ts";

// A seed writes fabricated people and scores. Against a real project that is
// data corruption, so this is a refusal rather than a warning.
if (!process.env.FIRESTORE_EMULATOR_HOST?.trim()) {
  console.error(
    "seed-emulator refuses to run without FIRESTORE_EMULATOR_HOST.\n" +
    "It writes invented people and scores, which do not belong in a real project.\n" +
    "Start the emulator first:  npm run emulators",
  );
  process.exit(2);
}

const projectId = initAdmin();
const db = getFirestore();
const auth = getAuth();

const GROUP_ID = "research-and-development";
const GROUP_NAME = "Research and Development Committee";
const JOIN_CODE = "DEMO2026";
const CAMPAIGN_ID = "demo-general-assembly";
const EVENT_ID = "demo-event-general-assembly";

/** Everyone the contributor can sign in as. */
const PEOPLE = [
  { uid: "demo-admin", email: "admin@example.test", displayName: "Ana Admin", admin: true, leader: true },
  { uid: "demo-member-bea", email: "bea@example.test", displayName: "Bea Ocampo", admin: false, leader: false },
  { uid: "demo-member-carlo", email: "carlo@example.test", displayName: "Carlo Mendoza", admin: false, leader: false },
];

/** Officers everyone scores, on top of their own group's roster. */
const OFFICERS = [
  { id: "demo-officer-president", displayName: "Maya Santos", title: "Chapter President", position: "president" },
  { id: "demo-officer-vp", displayName: "Noel Bautista", title: "Vice President", position: "execom" },
];

async function seedAccounts() {
  // importUsers rather than createUser: it is the only one that attaches a
  // google.com identity, which is what puts these in the emulator's Google
  // account chooser instead of behind an email-and-password form.
  await auth.importUsers(
    PEOPLE.map(({ uid, email, displayName }) => ({
      uid,
      email,
      displayName,
      emailVerified: true,
      providerData: [{ uid: email, providerId: "google.com", email, displayName }],
    })),
    // Existing accounts are overwritten, so re-running this is safe.
  ).catch((error) => {
    if (!/already exists/i.test(String(error?.message))) throw error;
  });

  for (const person of PEOPLE) {
    if (person.admin) await auth.setCustomUserClaims(person.uid, { admin: true });
  }
}

async function seedData() {
  const batch = db.batch();
  const now = FieldValue.serverTimestamp();
  const leader = PEOPLE.find((person) => person.leader);

  batch.set(db.doc(`committees/${GROUP_ID}`), {
    name: GROUP_NAME,
    active: true,
    visibility: "code",
    campaignId: CAMPAIGN_ID,
    ownerUid: leader.uid,
    createdBy: leader.uid,
    updatedAt: now,
  });

  batch.set(db.doc(`joinCodes/${JOIN_CODE}`), {
    committeeId: GROUP_ID,
    campaignId: CAMPAIGN_ID,
    label: `${GROUP_NAME} join code`,
    active: true,
    createdBy: leader.uid,
    updatedAt: now,
  });

  batch.set(db.doc(`events/${EVENT_ID}`), {
    title: "General Assembly 2026",
    active: true,
    createdBy: leader.uid,
    createdAt: now,
    updatedAt: now,
  });

  for (const [order, officer] of OFFICERS.entries()) {
    const { id, ...rest } = officer;
    batch.set(db.doc(`globalTargets/${id}`), {
      ...rest, active: true, order, createdBy: leader.uid, updatedAt: now,
    });
  }

  // Profiles, memberships and roster rows, written the same way the join API
  // writes them so the seeded state is indistinguishable from a real one.
  for (const person of PEOPLE) {
    batch.set(db.doc(`users/${person.uid}`), {
      displayName: person.displayName,
      email: person.email,
      role: "member",
      photoURL: null,
      authProvider: "google.com",
      committeeId: GROUP_ID,
      joinCodeId: JOIN_CODE,
      createdAt: now,
      updatedAt: now,
    });
    batch.set(db.doc(`users/${person.uid}/memberships/${GROUP_ID}`), {
      groupId: GROUP_ID,
      groupName: GROUP_NAME,
      campaignId: CAMPAIGN_ID,
      position: "member",
      joinedByCodeId: JOIN_CODE,
      active: true,
      joinedAt: now,
      updatedAt: now,
    });
    batch.set(db.doc(`committees/${GROUP_ID}/members/${person.uid}`), {
      displayName: person.displayName,
      position: "member",
      active: true,
      joinedAt: now,
      joinedByCodeId: JOIN_CODE,
    });
  }

  // One name typed by the leader for somebody who has not signed in yet, so
  // the claim prompt has something to offer on a fresh clone.
  batch.set(db.doc(`committees/${GROUP_ID}/members/demo-placeholder-dina`), {
    displayName: "Dina Lim",
    position: "member",
    active: true,
    placeholder: true,
    joinedAt: now,
    joinedByCodeId: JOIN_CODE,
  });

  const targets = [
    ...OFFICERS.map((officer, order) => ({
      id: officer.id,
      displayName: officer.displayName,
      role: officer.position,
      order,
      active: true,
      metadata: { positionTitle: officer.title },
    })),
    ...PEOPLE.map((person, index) => ({
      id: person.uid,
      displayName: person.displayName,
      role: "member",
      order: OFFICERS.length + index,
      active: true,
    })),
  ];
  const criteria = DEFAULT_RUBRIC_CRITERIA.map((criterion) => ({ ...criterion }));

  batch.set(db.doc(`campaigns/${CAMPAIGN_ID}`), {
    title: "General Assembly 2026",
    description: "Confidential ICpEP member peer evaluation.",
    eventId: EVENT_ID,
    eligibleCommitteeIds: [GROUP_ID],
    targetIds: targets.map((target) => target.id),
    criterionIds: criteria.map((criterion) => criterion.id),
    expectedScoreKeys: targets.flatMap((target) => criteria.map((c) => `${target.id}__${c.id}`)),
    rubricVersion: 1,
    minRespondents: 1,
    rosterVersion: 1,
    // Left in draft deliberately: opening is the roster freeze, and doing it
    // by hand is the first thing worth seeing work.
    status: "draft",
    manualOverride: null,
    createdBy: leader.uid,
    createdAt: now,
    updatedAt: now,
  });
  for (const { id, ...payload } of targets) {
    batch.set(db.doc(`campaigns/${CAMPAIGN_ID}/targets/${id}`), payload);
  }
  for (const { id, ...payload } of criteria) {
    batch.set(db.doc(`campaigns/${CAMPAIGN_ID}/criteria/${id}`), payload);
  }

  await batch.commit();
  return { targets: targets.length, criteria: criteria.length };
}

await seedAccounts();
const counts = await seedData();

console.log(`Seeded emulator project "${projectId}".

  Group     ${GROUP_NAME}  (join code ${JOIN_CODE})
  Event     General Assembly 2026 — waiting in draft
  Rubric    ${counts.criteria} criteria, ${counts.targets} people to score
  Roster    ${PEOPLE.length} signed-in members + 1 unclaimed placeholder (Dina Lim)

Sign in at http://localhost:3000 with "Continue with Google" and pick:

  admin@example.test   Ana Admin    administrator, and this group's leader
  bea@example.test     Bea Ocampo   ordinary member
  carlo@example.test   Carlo Mendoza ordinary member

As Ana, open the evaluation from the group controls to start scoring.`);
