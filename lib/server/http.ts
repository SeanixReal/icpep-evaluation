import { NextResponse } from "next/server";
import type { DecodedIdToken } from "firebase-admin/auth";
import { Timestamp } from "firebase-admin/firestore";
import { getAdminAuth } from "./admin";
import { timestampMillis } from "./domain";

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message = "Request cannot be completed.") {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

export function badRequest(): never {
  throw new ApiError(400, "Invalid request.");
}

export function notFound(): never {
  throw new ApiError(404, "Resource not found.");
}

export function conflict(): never {
  throw new ApiError(409, "Request cannot be completed.");
}

/**
 * A moment the caller may or may not have sent.
 *
 * Absent, null, and empty all read as "no time given" and return null, which is
 * what lets one field both set a deadline and take it off again. Anything else
 * has to parse: a deadline the server silently dropped would leave an
 * evaluation open that its admin believes is scheduled to close.
 */
export function optionalTimestamp(value: unknown): Timestamp | null {
  if (value === undefined || value === null || value === "") return null;
  const millis = timestampMillis(value);
  if (millis == null) badRequest();
  return Timestamp.fromMillis(millis);
}

export function requireBearerToken(request: Request): string {
  const value = request.headers.get("authorization") ?? "";
  const match = /^Bearer\s+([^\s]+)$/i.exec(value.trim());
  if (!match) throw new ApiError(401, "Authentication required.");
  return match[1];
}

export async function verifyBearerToken(request: Request): Promise<DecodedIdToken> {
  const token = requireBearerToken(request);
  try {
    return await getAdminAuth().verifyIdToken(token);
  } catch {
    throw new ApiError(401, "Authentication required.");
  }
}

/** Google is the only supported identity provider for member routes. */
export function requireGoogleIdentity(token: DecodedIdToken): string {
  const provider = token.firebase?.sign_in_provider;
  if (provider !== "google.com" || typeof token.email !== "string" ||
      token.email.length === 0 || token.email_verified !== true) {
    throw new ApiError(403, "A verified Google account is required.");
  }
  return token.email.trim().toLowerCase();
}

/** The claim shape written by scripts/set-admin.mjs and the users route. */
export function hasAdminClaims(claims: Record<string, unknown> | undefined): boolean {
  return claims?.role === "admin" || claims?.admin === true;
}

export function isAdmin(token: DecodedIdToken): boolean {
  return hasAdminClaims(token as unknown as Record<string, unknown>);
}

export function requireAdminClaim(token: DecodedIdToken): void {
  if (!isAdmin(token)) {
    throw new ApiError(403, "Administrator access is required.");
  }
}

/**
 * A group leader runs their own group without waiting for an administrator.
 * Leadership is `committees/{groupId}.ownerUid`, set when the group is created;
 * an admin claim still passes for every group.
 */
export function requireAdminOrGroupOwner(token: DecodedIdToken, ownerUid: unknown): void {
  if (isAdmin(token)) return;
  if (typeof ownerUid === "string" && ownerUid.length > 0 && ownerUid === token.uid) return;
  throw new ApiError(403, "Only this group's leader or an administrator can do that.");
}

export function sendError(error: unknown, context = "API route"): NextResponse {
  if (error instanceof ApiError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  // Deliberately do not include error details, request bodies, tokens, or
  // identity values. The server log only records a stable route label.
  console.error(`${context} failed`);
  return NextResponse.json({ error: "Request failed." }, { status: 500 });
}

export async function readJsonObject(request: Request): Promise<Record<string, unknown>> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    badRequest();
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) badRequest();
  return body as Record<string, unknown>;
}
