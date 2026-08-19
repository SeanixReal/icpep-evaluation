"use client";

type PostHog = typeof import("posthog-js").default;

/**
 * The library is fetched after first paint, so anything captured before it
 * lands waits here and goes out in order once it does.
 *
 * posthog-js was 77KB gzipped of the 407KB this app asked for before anyone
 * had signed in, on a page whose only job is a Google button. It is now
 * fetched once the browser has nothing better to do (see
 * instrumentation-client.ts, which owns the configuration and hands the
 * initialised client here).
 */
const pending: Array<(posthog: PostHog) => void> = [];
let client: PostHog | null = null;

/** Called by instrumentation-client.ts once init() has run. */
export function adoptAnalyticsClient(posthog: PostHog): void {
  client = posthog;
  for (const queued of pending.splice(0)) queued(posthog);
}

function withClient(run: (posthog: PostHog) => void): void {
  if (!enabled()) return;
  if (client) run(client);
  else pending.push(run);
}

export type AnalyticsEvent =
  | "signed_in"
  | "signed_out"
  | "group_created"
  | "group_joined"
  | "group_left"
  | "group_renamed"
  | "group_listed"
  | "group_unlisted"
  | "member_removed"
  | "leadership_transferred"
  | "profile_renamed"
  | "profile_named"
  | "placeholder_added"
  | "placeholder_claimed"
  | "event_created"
  | "event_renamed"
  | "event_deadline_set"
  | "event_deadline_cleared"
  | "event_archived"
  | "event_selected"
  | "evaluation_opened"
  | "evaluation_paused"
  | "evaluation_closed"
  | "ballot_submitted"
  | "global_officer_added"
  | "officers_reordered"
  | "officer_linked"
  | "officer_unlinked"
  | "admin_granted"
  | "admin_revoked"
  | "group_verified"
  | "group_unverified"
  | "join_code_paused"
  | "join_code_resumed"
  | "redo_requested"
  | "redo_declined"
  | "evaluation_redone";

function enabled(): boolean {
  return Boolean(process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN);
}

/** Capture only a fixed event name—never answers, identity text, codes, or IDs. */
export function captureAnalytics(event: AnalyticsEvent): void {
  withClient((posthog) => posthog.capture(event));
}

/** Firebase UID is stable and opaque; names and emails deliberately stay out. */
export function identifyAnalytics(uid: string): void {
  if (uid) withClient((posthog) => posthog.identify(uid));
}

export function resetAnalytics(): void {
  withClient((posthog) => posthog.reset());
}
