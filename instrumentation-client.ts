import { adoptAnalyticsClient } from "./lib/analytics";
import { maskReplayText, stripLocationProperties } from "./lib/analytics-privacy";

const token = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN;

/**
 * Fetched after first paint rather than as part of it.
 *
 * Statically imported, posthog-js was 77KB gzipped of the 407KB this app
 * downloaded before anyone had signed in -- a fifth of the payload, on a page
 * whose only job is a Google button, for students who are frequently on
 * campus data. Nothing on screen renders from analytics, so it waits for an
 * idle moment and the sign-in screen arrives without it.
 *
 * The cost is that a session recording starts a beat late. Everything before
 * the library lands is queued in lib/analytics.ts rather than dropped.
 */
function startAnalytics(): void {
  if (!token) return;
  void import("posthog-js").then(({ default: posthog }) => {
    posthog.init(token, {
      api_host: process.env.NEXT_PUBLIC_POSTHOG_HOST || "https://us.i.posthog.com",
      defaults: "2026-05-30",
      // Evaluation data is unusually sensitive. Keep analytics to explicit,
      // coarse product events; never inspect form fields, text, scores, or URLs.
      autocapture: false,
      capture_pageview: false,
      capture_pageleave: false,
      capture_exceptions: false,
      // Session replay is on by the project owner's decision, so recordings can
      // be watched to see where people get stuck. What it may show is still
      // constrained: every text node is a candidate for masking and maskReplayText
      // decides, so a replay carries this app's own words -- the error that
      // stopped somebody, the state they were in -- and none of the names,
      // addresses, invite codes or scores on the same screen. Inputs are never
      // recorded, which keeps the score a member typed out of the recording.
      disable_session_recording: false,
      mask_all_text: true,
      mask_all_element_attributes: true,
      session_recording: {
        maskAllInputs: true,
        maskTextSelector: "*",
        maskTextFn: maskReplayText,
      },
      person_profiles: "identified_only",
      // PostHog adds browser context even when automatic pageviews are off.
      // Strip every URL/path/referrer/host property so #join invite codes can
      // never leave the browser through an explicit lifecycle event.
      before_send: (event) => stripLocationProperties(event),
    });
    // Anything captured while the library was in flight goes out now.
    adoptAnalyticsClient(posthog);
  }).catch(() => {
    // Analytics is never worth breaking a page for. A blocked or failed fetch
    // leaves the queue unflushed and the app entirely unaffected.
  });
}

if (typeof window !== "undefined" && token) {
  const idle = (window as Window & {
    requestIdleCallback?: (callback: () => void, options?: { timeout: number }) => number;
  }).requestIdleCallback;
  // Safari only gained requestIdleCallback in 17, and a good number of the
  // phones this runs on are older than that.
  if (idle) idle(() => startAnalytics(), { timeout: 4000 });
  else window.setTimeout(startAnalytics, 1500);
}
