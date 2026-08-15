import posthog from "posthog-js";
import { stripLocationProperties } from "./lib/analytics-privacy";

const token = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN;

if (token) {
  posthog.init(token, {
    api_host: process.env.NEXT_PUBLIC_POSTHOG_HOST || "https://us.i.posthog.com",
    defaults: "2026-05-30",
    // Evaluation data is unusually sensitive. Keep analytics to explicit,
    // coarse product events; never inspect form fields, text, scores, or URLs.
    autocapture: false,
    capture_pageview: false,
    capture_pageleave: false,
    capture_exceptions: false,
    disable_session_recording: true,
    mask_all_text: true,
    mask_all_element_attributes: true,
    person_profiles: "identified_only",
    // PostHog adds browser context even when automatic pageviews are off.
    // Strip every URL/path/referrer/host property so #join invite codes can
    // never leave the browser through an explicit lifecycle event.
    before_send: (event) => stripLocationProperties(event),
  });
}
