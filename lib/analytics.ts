"use client";

import posthog from "posthog-js";

export type AnalyticsEvent =
  | "signed_in"
  | "signed_out"
  | "group_created"
  | "group_joined"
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
  | "join_code_paused"
  | "join_code_resumed";

function enabled(): boolean {
  return Boolean(process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN);
}

/** Capture only a fixed event name—never answers, identity text, codes, or IDs. */
export function captureAnalytics(event: AnalyticsEvent): void {
  if (enabled()) posthog.capture(event);
}

/** Firebase UID is stable and opaque; names and emails deliberately stay out. */
export function identifyAnalytics(uid: string): void {
  if (enabled() && uid) posthog.identify(uid);
}

export function resetAnalytics(): void {
  if (enabled()) posthog.reset();
}
