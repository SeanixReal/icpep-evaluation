#!/usr/bin/env node

/**
 * Trusted operator utility. Run only in a CI/ops shell with
 * GOOGLE_APPLICATION_CREDENTIALS (or another Application Default Credential)
 * configured. Never bundle this file into the browser.
 *
 *   node scripts/set-admin.mjs --email person@example.com
 *   node scripts/set-admin.mjs --uid AUTH_UID
 *   node scripts/set-admin.mjs --email person@example.com --revoke
 *
 * The person must have signed in with Google at least once, so that their Auth
 * user exists. Custom claims cannot be set from the Firebase console.
 */
import { applicationDefault, getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";

function readFlag(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

const uid = readFlag("--uid");
const email = readFlag("--email");
const revoke = process.argv.includes("--revoke");

if ((!uid && !email) || (uid && !/^[A-Za-z0-9_-]{1,128}$/.test(uid))) {
  console.error("Usage: node scripts/set-admin.mjs (--email ADDRESS | --uid AUTH_UID) [--revoke]");
  process.exitCode = 2;
} else {
  if (getApps().length === 0) {
    initializeApp({
      credential: applicationDefault(),
      projectId: process.env.FIREBASE_PROJECT_ID || undefined,
    });
  }

  const auth = getAuth();
  const user = uid ? await auth.getUser(uid) : await auth.getUserByEmail(email);
  const existing = user.customClaims ?? {};
  const nextClaims = { ...existing };
  if (revoke) {
    delete nextClaims.role;
    delete nextClaims.admin;
  } else {
    nextClaims.role = "admin";
    nextClaims.admin = true;
  }
  await auth.setCustomUserClaims(user.uid, nextClaims);
  console.log(`${revoke ? "Revoked admin" : "Granted admin"} claim for ${user.uid}. Sign out and back in to pick it up.`);
}

