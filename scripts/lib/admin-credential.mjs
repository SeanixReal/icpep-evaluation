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
import { cert, applicationDefault, getApps, initializeApp } from "firebase-admin/app";

function loadLocalEnv() {
  if (typeof process.loadEnvFile !== "function") return;
  try {
    process.loadEnvFile(".env.local");
  } catch {
    // No .env.local here; ADC or a preset variable can still work.
  }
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

/** Initialise firebase-admin once and return the resolved project ID. */
export function initAdmin() {
  loadLocalEnv();
  if (getApps().length > 0) return process.env.FIREBASE_PROJECT_ID ?? "";

  const raw = process.env.FIREBASE_ADMIN_CREDENTIALS?.trim();
  if (raw) {
    const serviceAccount = parseServiceAccount(raw);
    initializeApp({ credential: cert(serviceAccount), projectId: serviceAccount.project_id });
    return serviceAccount.project_id;
  }

  const projectId = process.env.FIREBASE_PROJECT_ID?.trim() ||
    process.env.GOOGLE_CLOUD_PROJECT?.trim() || undefined;
  if (!process.env.GOOGLE_APPLICATION_CREDENTIALS && !projectId) {
    throw new Error(
      "No Admin SDK credential found.\n" +
      "Set FIREBASE_ADMIN_CREDENTIALS in .env.local to the service-account JSON " +
      "(Firebase console: Project settings -> Service accounts -> Generate new private key), " +
      "or point GOOGLE_APPLICATION_CREDENTIALS at that file.\n" +
      "Note: `firebase login` authenticates the CLI, not the Admin SDK.",
    );
  }
  initializeApp({ credential: applicationDefault(), projectId });
  return projectId ?? "";
}
