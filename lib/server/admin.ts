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

let app: App | undefined;

export function getAdminApp(): App {
  if (app) return app;
  const existing = getApps()[0];
  if (existing) {
    app = existing;
    return app;
  }
  app = initializeApp({ credential: cert(parseCredentials()) });
  return app;
}

export function getAdminAuth(): Auth {
  return getAuth(getAdminApp());
}

export function getAdminDb(): Firestore {
  return getFirestore(getAdminApp());
}
