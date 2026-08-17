import { cert, getApps, initializeApp, type App } from "firebase-admin/app";
import { getAuth, type Auth } from "firebase-admin/auth";
import { getFirestore, type Firestore } from "firebase-admin/firestore";

/**
 * Initialise Firebase Admin lazily for a trusted Next.js server route.
 *
 * Vercel stores the whole service-account object in one server-only variable.
 * Nothing from this module is imported by the browser bundle and credentials
 * are never logged or returned from an API response.
 */
function parseCredentials(): Record<string, unknown> {
  const raw = process.env.FIREBASE_ADMIN_CREDENTIALS?.trim();
  if (!raw) throw new Error("Firebase Admin credentials are not configured.");
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Invalid credentials.");
    const credential = parsed as Record<string, unknown>;
    if (typeof credential.project_id !== "string" || typeof credential.client_email !== "string" ||
        typeof credential.private_key !== "string") {
      throw new Error("Invalid credentials.");
    }
    return credential;
  } catch {
    // Keep the raw JSON and parse details out of logs and client responses.
    throw new Error("Firebase Admin credentials are invalid.");
  }
}

/**
 * The project to talk to when this process is pointed at a local emulator.
 *
 * The emulator answers to any project id and rejects real service-account
 * credentials, so demanding one here is what stopped every API route running
 * locally: a contributor could sign in and score, because that goes straight
 * to Firestore from the browser, but could not create a group or open an
 * evaluation, because those go through a route and the route could not start.
 *
 * Never a way around credentials on a deployed server. It requires
 * FIRESTORE_EMULATOR_HOST, which also redirects every Firestore call to that
 * address -- so a production environment that set it by accident would fail to
 * reach a database at all rather than quietly run unauthenticated. The
 * VERCEL_ENV guard refuses the combination outright.
 */
function emulatorProjectId(): string | null {
  const host = process.env.FIRESTORE_EMULATOR_HOST?.trim();
  if (!host) return null;
  if (process.env.VERCEL_ENV === "production") {
    throw new Error("FIRESTORE_EMULATOR_HOST must not be set in production.");
  }
  return process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID?.trim() || "demo-icpep";
}

let app: App | undefined;

export function getAdminApp(): App {
  if (app) return app;
  const existing = getApps()[0];
  if (existing) {
    app = existing;
    return app;
  }
  const emulated = emulatorProjectId();
  app = emulated
    ? initializeApp({ projectId: emulated })
    : initializeApp({ credential: cert(parseCredentials()) });
  return app;
}

export function getAdminAuth(): Auth {
  return getAuth(getAdminApp());
}

export function getAdminDb(): Firestore {
  return getFirestore(getAdminApp());
}
