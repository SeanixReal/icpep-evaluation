import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const firebaseSource = new URL("../lib/firebase.ts", import.meta.url);

test("Google popup auth avoids IndexedDB persistence", async () => {
  const source = await readFile(firebaseSource, "utf8");
  const initializer = source.match(
    /function getBrowserAuth\(app: FirebaseApp\): Auth \{[\s\S]*?\r?\n\}\r?\n\r?\nexport function getFirebaseServices/,
  )?.[0] ?? "";
  const services = source.match(
    /export function getFirebaseServices\(\): FirebaseServices \{[\s\S]*?\r?\n\}\r?\n\r?\nexport function resetFirebaseServicesForTests/,
  )?.[0] ?? "";

  assert.ok(initializer, "browser auth should be initialized explicitly");
  assert.match(initializer, /initializeAuth\(app,/);
  assert.match(initializer, /persistence:\s*\[browserLocalPersistence, browserSessionPersistence\]/);
  assert.match(initializer, /popupRedirectResolver:\s*browserPopupRedirectResolver/);
  assert.doesNotMatch(initializer, /indexedDBLocalPersistence/);

  assert.ok(services, "Firebase services should keep using the explicit browser auth initializer");
  assert.match(services, /const auth = getBrowserAuth\(app\);/);
  assert.doesNotMatch(services, /const auth = getAuth\(app\);/);
});
