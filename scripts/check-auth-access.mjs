#!/usr/bin/env node

/**
 * Read-only. Can this credential actually read Firebase Authentication?
 *
 * The console reports "sign-in details are unavailable", Make admin greys out,
 * and linking an officer claims the account has never signed in -- three
 * symptoms of one missing IAM role, and none of them says which. This asks the
 * question directly and separates the read permission from the write one,
 * because the app needs both: listing and lookup to show the directory and
 * link an officer, custom claims and token revocation to grant admin.
 *
 *   node scripts/check-auth-access.mjs
 *
 * Writes nothing. The write check is a dry run against a UID that cannot
 * exist, so a permission answer comes back without touching an account.
 */
import { getAuth } from "firebase-admin/auth";
import { initAdmin } from "./lib/admin-credential.mjs";

initAdmin();
const auth = getAuth();

const code = (error) =>
  typeof error?.code === "string" ? error.code : error?.errorInfo?.code ?? "unknown";
const denied = (error) => /permission|insufficient|PERMISSION_DENIED|forbidden/i.test(
  `${code(error)} ${error?.message ?? ""}`);

let readable = false;
console.log("Reading Firebase Authentication");
try {
  const page = await auth.listUsers(3);
  readable = true;
  console.log(`  listUsers            OK   ${page.users.length} account(s) returned`);
} catch (error) {
  console.log(`  listUsers            FAIL ${code(error)}`);
  console.log(`                       ${denied(error) ? "permission denied" : error?.message ?? ""}`);
}

if (readable) {
  try {
    await auth.getUserByEmail("definitely-not-a-real-account@example.invalid");
    console.log("  getUserByEmail       OK");
  } catch (error) {
    const missing = code(error) === "auth/user-not-found";
    console.log(`  getUserByEmail       ${missing ? "OK   (user-not-found, which is the read working)" : `FAIL ${code(error)}`}`);
  }
}

console.log("\nWriting to Firebase Authentication (claims, used by Make admin)");
try {
  // A UID that cannot exist. Permission is checked before existence, so a
  // "user not found" here means the write would have been allowed.
  await auth.setCustomUserClaims("zzzz-not-a-real-uid-zzzz", { probe: true });
  console.log("  setCustomUserClaims  OK   (unexpectedly succeeded)");
} catch (error) {
  if (code(error) === "auth/user-not-found") {
    console.log("  setCustomUserClaims  OK   (reached the account lookup, so permitted)");
  } else if (denied(error)) {
    console.log(`  setCustomUserClaims  FAIL permission denied (${code(error)})`);
  } else {
    console.log(`  setCustomUserClaims  ?    ${code(error)}`);
  }
}

console.log("\nNote: this checks whichever credential this shell uses. The");
console.log("deployment uses vercel-icpep-api@..., so if that is a different");
console.log("identity, confirm in the admin console instead: the banner clears,");
console.log("Make admin becomes clickable, and linking stops blaming the person.");
