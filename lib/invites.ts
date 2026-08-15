const INVITE_FRAGMENT_KEY = "join";
const SAFE_INVITE_CODE = /^[A-Z0-9_-]{3,64}$/;

function normalizeInviteCode(value: string): string {
  return value.trim().toUpperCase().replace(/\s+/g, "");
}

/** Read a join code from a client-only URL fragment without sending it to the server. */
export function inviteCodeFromHash(hash: string): string {
  const raw = new URLSearchParams(hash.replace(/^#/, "")).get(INVITE_FRAGMENT_KEY) ?? "";
  const code = normalizeInviteCode(raw);
  return SAFE_INVITE_CODE.test(code) ? code : "";
}

/** Build an invite URL whose bearer code stays out of requests, referrers, and server logs. */
export function buildGroupInviteUrl(origin: string, joinCode: string): string {
  const code = normalizeInviteCode(joinCode);
  if (!SAFE_INVITE_CODE.test(code)) throw new Error("A valid group code is required.");
  const url = new URL("/", origin);
  url.hash = new URLSearchParams({ [INVITE_FRAGMENT_KEY]: code }).toString();
  return url.toString();
}

/** Remove a consumed invite fragment while preserving the current path and query string. */
export function locationWithoutInvite(pathname: string, search: string): string {
  return `${pathname}${search}`;
}
