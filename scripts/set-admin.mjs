#!/usr/bin/env node

/**
 * Trusted operator utility. Run only in a CI/ops shell with
 * GOOGLE_APPLICATION_CREDENTIALS (or another Application Default Credential)
 * configured. Never bundle this file into the browser.
 *
 *   node scripts/set-admin.mjs --uid AUTH_UID
 *   node scripts/set-admin.mjs --uid AUTH_UID --revoke
 */
import { applicationDefault, getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";

function readFlag(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

const uid = readFlag("--uid");
const revoke = process.argv.includes("--revoke");

if (!uid || !/^[A-Za-z0-9_-]{1,128}$/.test(uid)) {
  console.error("Usage: node scripts/set-admin.mjs --uid AUTH_UID [--revoke]");
  process.exitCode = 2;
} else {
  if (getApps().length === 0) {
    initializeApp({
      credential: applicationDefault(),
      projectId: process.env.FIREBASE_PROJECT_ID || undefined,
    });
  }

  const auth = getAuth();
  const user = await auth.getUser(uid);
  const existing = user.customClaims ?? {};
  const nextClaims = { ...existing };
  if (revoke) {
    delete nextClaims.role;
    delete nextClaims.admin;
  } else {
    nextClaims.role = "admin";
    nextClaims.admin = true;
  }
  await auth.setCustomUserClaims(uid, nextClaims);
  console.log(`${revoke ? "Revoked admin" : "Granted admin"} claim for ${uid}. Ask the user to refresh their ID token.`);
}

