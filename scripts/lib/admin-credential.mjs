/**
 * One credential for every operator script.
 *
 * The app already needs `FIREBASE_ADMIN_CREDENTIALS` — the service-account JSON
 * — for its trusted routes, so the scripts read the same value rather than
 * asking for a second mechanism. `.env.local` is loaded when present. Anything
 * else falls back to Application Default Credentials, which is what a CI shell
 * or `gcloud auth application-default login` provides.
 *
 * The Firebase CLI login (`firebase login`) does NOT satisfy this: it
 * authenticates the CLI itself, not the Admin SDK.
 */
import { readFileSync } from "node:fs";
import { cert, applicationDefault, getApps, initializeApp } from "firebase-admin/app";

const CREDENTIAL_KEY = "FIREBASE_ADMIN_CREDENTIALS";

function loadLocalEnv() {
  if (typeof process.loadEnvFile === "function") {
    try {
      process.loadEnvFile(".env.local");
    } catch {
      // No .env.local here; ADC or a preset variable can still work.
    }
  }
  if (!process.env[CREDENTIAL_KEY]?.trim().startsWith("{") ||
      tryParse(process.env[CREDENTIAL_KEY]) === null) {
    const stitched = readMultilineCredential();
    if (stitched) process.env[CREDENTIAL_KEY] = stitched;
  }
}

function tryParse(raw) {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/**
 * A service-account key downloaded from the console is pretty-printed, and a
 * dotenv value ends at the newline, so pasting it straight in leaves `{` behind
 * and everything else adrift. Stitch the object back together by balancing
 * braces rather than making the operator reformat JSON by hand.
 */
function readMultilineCredential() {
  let text;
  try {
    text = readFileSync(".env.local", "utf8");
  } catch {
    return null;
  }
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((line) => line.trimStart().startsWith(`${CREDENTIAL_KEY}=`));
  if (start < 0) return null;
  let value = lines[start].slice(lines[start].indexOf("=") + 1).trim();
  if (!value.startsWith("{")) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = start; index < lines.length; index += 1) {
    const line = index === start ? value : lines[index];
    if (index > start) value += `\n${line}`;
    for (const character of line) {
      if (escaped) { escaped = false; continue; }
      if (character === "\\") { escaped = true; continue; }
      if (character === '"') { inString = !inString; continue; }
      if (inString) continue;
      if (character === "{") depth += 1;
      else if (character === "}") depth -= 1;
    }
    if (depth === 0) return tryParse(value) ? value : null;
  }
  return null;
}

function parseServiceAccount(raw) {
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error("FIREBASE_ADMIN_CREDENTIALS is set but is not valid JSON.");
  }
  if (!parsed || typeof parsed !== "object" || typeof parsed.project_id !== "string" ||
      typeof parsed.client_email !== "string" || typeof parsed.private_key !== "string") {
    throw new Error("FIREBASE_ADMIN_CREDENTIALS is missing project_id, client_email, or private_key.");
  }
  return parsed;
}

function projectFromFirebaseRc() {
  try {
    const config = JSON.parse(readFileSync(".firebaserc", "utf8"));
    const projectId = config?.projects?.default;
    return typeof projectId === "string" && projectId.trim() ? projectId.trim() : undefined;
  } catch {
    return undefined;
  }
}

function configuredProjectId() {
  return process.env.FIREBASE_PROJECT_ID?.trim() ||
    process.env.GOOGLE_CLOUD_PROJECT?.trim() ||
    process.env.GCLOUD_PROJECT?.trim() ||
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID?.trim() ||
    projectFromFirebaseRc();
}

/** Initialise firebase-admin once and return the resolved project ID. */
export function initAdmin() {
  loadLocalEnv();
  if (getApps().length > 0) return getApps()[0].options.projectId ?? configuredProjectId() ?? "";

  // A local emulator answers to any project and rejects real credentials, so
  // the seeding and admin scripts have to skip the service account entirely
  // when pointed at one -- otherwise a contributor's emulator starts empty and
  // stays that way, with nothing to open and nobody to score.
  const emulatorHost = process.env.FIRESTORE_EMULATOR_HOST?.trim();
  if (emulatorHost) {
    const projectId = configuredProjectId() || "demo-icpep";
    initializeApp({ projectId });
    return projectId;
  }

  const raw = process.env.FIREBASE_ADMIN_CREDENTIALS?.trim();
  if (raw) {
    const serviceAccount = parseServiceAccount(raw);
    initializeApp({ credential: cert(serviceAccount), projectId: serviceAccount.project_id });
    return serviceAccount.project_id;
  }

  const projectId = configuredProjectId();
  if (!projectId) {
    throw new Error("Application Default Credentials require a Firebase project ID. Set FIREBASE_PROJECT_ID or configure projects.default in .firebaserc.");
  }
  initializeApp({ credential: applicationDefault(), projectId });
  return projectId;
}
