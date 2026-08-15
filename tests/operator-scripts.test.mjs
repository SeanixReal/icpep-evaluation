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

test("the shared credential helper permits well-known Application Default Credentials", async () => {
  const helper = await source("scripts/lib/admin-credential.mjs");
  assert.match(helper, /credential: applicationDefault\(\)/);
  assert.doesNotMatch(helper, /!process\.env\.GOOGLE_APPLICATION_CREDENTIALS && !projectId/);
});

test("opening a campaign clears the override and preserves the closing deadline", async () => {
  const route = await source("app/api/campaigns/[campaignId]/state/route.ts");
  const rules = await source("firestore.rules");
  const client = await source("lib/firebase.ts");
  assert.match(route, /needsFreeze && !rosterConfirmed/);
  assert.match(route, /rosterConfirmedByRole: isAdmin\(token\) \? "admin" : "leader"/);
  assert.match(route, /rosterConfirmedAt: FieldValue\.serverTimestamp\(\)/);
  assert.match(client, /options\.rosterConfirmed \? \{ rosterConfirmed: true \}/);
  assert.match(route, /manualOverride: state === "open" \? null : state/);
  assert.match(route, /startsAt: FieldValue\.delete\(\)/);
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
  assert.match(state, /Select an event before opening this evaluation/);
  assert.match(state, /positionTitle/);
});

test("rename routes update reusable records without rewriting frozen targets", async () => {
  const profile = await source("app/api/profile/route.ts");
  const group = await source("app/api/groups/[groupId]/route.ts");
  assert.match(profile, /users\/\$\{token\.uid\}/);
  assert.match(profile, /committees\/\$\{groupId\}\/members\/\$\{token\.uid\}/);
  assert.doesNotMatch(profile, /campaigns\//);
  assert.match(group, /requireAdminOrGroupOwner/);
  assert.match(group, /groupName: name/);
  assert.doesNotMatch(group, /targets/);
});

test("PostHog is limited to explicit privacy-safe lifecycle events", async () => {
  const instrumentation = await source("instrumentation-client.ts");
  const analytics = await source("lib/analytics.ts");
  assert.match(instrumentation, /autocapture: false/);
  assert.match(instrumentation, /capture_pageview: false/);
  assert.match(instrumentation, /disable_session_recording: true/);
  assert.match(instrumentation, /mask_all_text: true/);
  assert.match(analytics, /posthog\.identify\(uid\)/);
  assert.match(analytics, /posthog\.capture\(event\)/);
  assert.doesNotMatch(analytics, /posthog\.capture\(event,\s*\{/);
  assert.doesNotMatch(analytics, /posthog\.identify\(uid,/);
});
