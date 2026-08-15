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
