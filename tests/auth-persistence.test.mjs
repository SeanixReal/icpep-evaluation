import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const firebaseSource = new URL("../lib/firebase.ts", import.meta.url);

test("Google popup auth avoids IndexedDB persistence", async () => {
  const source = await readFile(firebaseSource, "utf8");
  const initializer = source.match(
    /function getBrowserAuth\(app: FirebaseApp\): Auth \{[\s\S]*?\n\}\n\nexport function getFirebaseServices/,
  )?.[0] ?? "";

  assert.ok(initializer, "browser auth should be initialized explicitly");
  assert.match(initializer, /initializeAuth\(app,/);
  assert.match(initializer, /persistence:\s*\[browserLocalPersistence, browserSessionPersistence\]/);
  assert.match(initializer, /popupRedirectResolver:\s*browserPopupRedirectResolver/);
  assert.doesNotMatch(initializer, /indexedDBLocalPersistence/);
});
