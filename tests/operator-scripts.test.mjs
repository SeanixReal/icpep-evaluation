import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);

async function source(path) {
  return readFile(new URL(path, root), "utf8");
}

test("every operator entry point uses the shared Admin SDK credential helper", async () => {
  for (const path of [
    "scripts/migrate-memberships.mjs",
    "scripts/seed-campaign.mjs",
    "scripts/set-admin.mjs",
  ]) {
    const text = await source(path);
    assert.match(text, /import \{ initAdmin \} from "\.\/lib\/admin-credential\.mjs"/);
    assert.match(text, /initAdmin\(\)/);
  }

  const seed = await source("scripts/seed-campaign.mjs");
  assert.doesNotMatch(seed, /applicationDefault|initializeApp|getApps/);
});

test("the shared credential helper pairs Application Default Credentials with an explicit project", async () => {
  const helper = await source("scripts/lib/admin-credential.mjs");
  assert.match(helper, /credential: applicationDefault\(\)/);
  assert.match(helper, /projects\?\.default/);
  assert.match(helper, /if \(!projectId\)/);
  assert.match(helper, /Application Default Credentials require a Firebase project ID/);
});

test("opening a campaign clears the override and preserves the closing deadline", async () => {
  const route = await source("app/api/campaigns/[campaignId]/state/route.ts");
  const rules = await source("firestore.rules");
  const client = await source("lib/firebase.ts");
  assert.match(route, /needsFreeze && \(!rosterConfirmed \|\| !rosterMemberIds\)/);
  assert.match(route, /rosterConfirmedByRole: isAdmin\(token\) \? "admin" : "leader"/);
  assert.match(route, /rosterConfirmedAt: FieldValue\.serverTimestamp\(\)/);
  assert.match(client, /rosterMemberIds: \[\.\.\.options\.rosterMemberIds\]/);
  assert.match(route, /manualOverride: state === "open" \? null : state/);
  assert.match(route, /startsAt: FieldValue\.delete\(\)/);
  assert.match(route, /committeeSnapshot\.data\(\)\?\.campaignId !== campaignId/);
  assert.match(rules, /get\('eventId', null\) == resource\.data\.get\('eventId', null\)/);
  assert.match(rules, /end == null \|\| request\.time < end/);
  assert.doesNotMatch(rules, /override == 'open' \|\| end == null/);
});

test("ownership tallies are backfilled without lowering a concurrent count", async () => {
  const migration = await source("scripts/migrate-memberships.mjs");
  assert.match(migration, /committee\.data\(\)\?\.ownerUid/);
  assert.match(migration, /groupOwners\/\$\{ownerUid\}/);
  assert.match(migration, /db\.runTransaction/);
  assert.match(migration, /existing\.data\(\)\?\.count[\s\S]*>= count/);
});

test("group creation seeds a missing tally from authoritative groups", async () => {
  const route = await source("app/api/groups/route.ts");
  assert.match(route, /transaction\.get\(db\.collection\("committees"\)/);
  assert.match(route, /\.where\("ownerUid", "==", token\.uid\)/);
  assert.match(route, /count: ownedCount \+ 1/);
});

test("seeded evaluations wait for an explicit roster-freezing open action", async () => {
  const seed = await source("scripts/seed-campaign.mjs");
  assert.match(seed, /--starts-at is no longer supported/);
  assert.match(seed, /status: "draft"/);
  assert.match(seed, /committees\/\$\{committeeId\}`\), \{[\s\S]*campaignId,/);
  assert.doesNotMatch(seed, /status:\s*"scheduled"|status\s*=\s*startsAt/);
});

test("events isolate reusable group campaigns and deduplicate officer ballots by UID", async () => {
  const selection = await source("app/api/groups/[groupId]/events/[eventId]/route.ts");
  const results = await source("app/api/events/[eventId]/results/route.ts");
  const state = await source("app/api/campaigns/[campaignId]/state/route.ts");
  assert.match(selection, /eventCampaignId\(eventId, groupId\)/);
  assert.match(selection, /criterionIds\.length !== 10/);
  assert.match(results, /if \(!unique\.has\(candidate\.uid\)\) unique\.set\(candidate\.uid, candidate\)/);
  assert.match(results, /overallMean/);
  assert.match(results, /minimumRespondents/);
  assert.match(results, /const criterionSuppressed = scores\.length < minimumRespondents/);
  assert.match(results, /respondentCount: criterionSuppressed \? null : scores\.length/);
  assert.match(state, /Select an event before opening this evaluation/);
  assert.match(state, /positionTitle/);
  assert.match(selection, /codeCampaignId/);
  assert.match(selection, /const sourceEndsAt = timestampMillis\(rubricSource\.endsAt\)/);
  assert.match(selection, /sourceEndsAt !== null && sourceEndsAt > Date\.now\(\)/);
});

test("rename routes update reusable records without rewriting frozen targets", async () => {
  const profile = await source("app/api/profile/route.ts");
  const group = await source("app/api/groups/[groupId]/route.ts");
  assert.match(profile, /users\/\$\{token\.uid\}/);
  assert.match(profile, /committees\/\$\{groupId\}\/members\/\$\{token\.uid\}/);
  assert.match(profile, /offset \+= 400/);
  assert.match(profile, /db\.bulkWriter\(\)/);
  assert.ok(profile.indexOf("db.bulkWriter()") > profile.indexOf("db.runTransaction"));
  assert.doesNotMatch(profile, /campaigns\//);
  assert.match(group, /requireAdminOrGroupOwner/);
  assert.match(group, /groupName: name/);
  assert.match(group, /db\.bulkWriter\(\)/);
  assert.ok(group.indexOf("db.bulkWriter()") > group.indexOf("db.runTransaction"));
  assert.doesNotMatch(group, /targets/);
});

test("PostHog is limited to explicit privacy-safe lifecycle events", async () => {
  const instrumentation = await source("instrumentation-client.ts");
  const analytics = await source("lib/analytics.ts");
  assert.match(instrumentation, /autocapture: false/);
  assert.match(instrumentation, /capture_pageview: false/);
  assert.match(instrumentation, /disable_session_recording: true/);
  assert.match(instrumentation, /mask_all_text: true/);
  assert.match(instrumentation, /before_send/);
  assert.match(instrumentation, /stripLocationProperties/);
  assert.match(analytics, /posthog\.identify\(uid\)/);
  assert.match(analytics, /posthog\.capture\(event\)/);
  assert.doesNotMatch(analytics, /posthog\.capture\(event,\s*\{/);
  assert.doesNotMatch(analytics, /posthog\.identify\(uid,/);
});

test("PR review invariants remain enforced across invites, lifecycle, identity, and responsive UI", async () => {
  const page = await source("app/page.tsx");
  const invite = await source("app/api/groups/[groupId]/invite/route.ts");
  const state = await source("app/api/campaigns/[campaignId]/state/route.ts");
  const profile = await source("app/api/profile/route.ts");
  const globals = await source("app/api/global-targets/route.ts");
  const admin = await source("app/components/admin.tsx");
  const evaluate = await source("app/components/evaluate.tsx");

  assert.match(page, /addEventListener\("hashchange", handleInviteHash\)/);
  assert.match(page, /joinCode=\{leaderJoinCode\}/);
  assert.match(invite, /isActiveJoinCode/);
  assert.match(state, /campaign\.status === "closed" \|\| campaign\.manualOverride === "closed"/);
  assert.match(state, /Date\.now\(\) >= endsAt/);
  assert.match(state, /const hasLinkedUid/);
  assert.match(profile, /validateOnboarding/);
  assert.match(globals, /\^\(\?:\(\?:icpep\|chapter\)/);
  assert.match(admin, /eventChoice\?\.groupId === selectedGroup\.id/);
  assert.match(evaluate, /item\.offsetLeft \+ item\.offsetWidth \/ 2 - viewportCenter/);
});

test("event reuse binds roster confirmation and preserves scalable historical eligibility", async () => {
  const page = await source("app/page.tsx");
  const state = await source("app/api/campaigns/[campaignId]/state/route.ts");
  const selection = await source("app/api/groups/[groupId]/events/[eventId]/route.ts");
  const joining = await source("app/api/groups/join/route.ts");
  const results = await source("app/api/campaigns/[campaignId]/results/route.ts");
  const rules = await source("firestore.rules");
  const admin = await source("app/components/admin.tsx");

  assert.match(page, /key=\{inviteCode \|\| "manual"\}/);
  assert.match(page, /loadCampaignWorkspace\(membership\.campaignId\),\s*listEvents\(\)/);
  assert.match(state, /frozenMemberIds[\s\S]*confirmedMemberIds/);
  assert.match(state, /eligibleVoterCount: members\.length/);
  assert.match(state, /legacyNameMatches\.length === 1 \? legacyNameMatches\[0\] : undefined/);
  assert.doesNotMatch(state, /memberByName\.get/);
  assert.match(selection, /status === "archived"/);
  assert.match(selection, /db\.bulkWriter\(\)/);
  assert.match(joining, /safeId\(committee\.campaignId\)/);
  assert.doesNotMatch(results, /membership\.campaignId === campaignId/);
  assert.match(results, /campaign\.eligibleVoterCount/);
  assert.doesNotMatch(rules, /data\.campaignId == campaignId/);
  assert.match(admin, /isJoinCodeUsable\(code\)/);
});
