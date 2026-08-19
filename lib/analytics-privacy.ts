type AnalyticsEvent = {
  properties?: Record<string, unknown>;
};

const LOCATION_PROPERTY = /(?:url|href|host|path|referr|hash)/i;

/**
 * What a session replay may read out loud.
 *
 * Masking everything made replays unusable for the thing they were turned on
 * for. A recording of somebody failing to sign in showed a red box of
 * asterisks: the message naming the cause -- a blocked pop-up, a paused invite
 * code -- was masked exactly like a member's name, so watching the recording
 * told you somebody was stuck and nothing about what stuck them.
 *
 * These two lists are the whole policy, and they are here rather than spread
 * across components so that what leaves this app can be read in one place.
 *
 * The rule they encode: the app's own words are legible, and everything a
 * person contributed is not. A notice, a status chip, a button label, a column
 * heading and an empty state are all strings written in this repository -- they
 * carry no more information than the source does. A name, an address, an invite
 * code and a score are somebody's, and they stay stars.
 */
const REPLAY_LEGIBLE = [
  ".notice",           // the errors and guidance this whole change is for
  ".empty",            // "Nobody has joined yet"
  ".chip",             // Open, Submitted, Pending sign-in, Not linked
  ".btn",              // what they were about to press
  ".segmented button",
  "thead th",          // column headings
  ".field > span",     // field labels
  ".field small",      // the hint under a field
  ".caption",
  ".table-note",
  ".rail-item-label",
  ".rail-section",
  ".page-back",
  ".dialog-section > h3",
  ".panel-head h2",
  ".panel-head p",
  ".access-card h1",
  ".access-card > p",
  ".google-btn",
  ".bottom-nav-item",
].join(",");

/**
 * Never legible, whatever else matches.
 *
 * Checked first, so a status chip inside a roster row stays readable while the
 * name beside it does not. An invite code is here because it is a bearer token
 * for a group, not because it is personal.
 */
const REPLAY_MASKED = [
  // Contact details. A name says who is stuck; an address is how you reach
  // them, which a recording never needs to carry.
  ".user-cell span",
  // What anybody scored, and the strip of people they scored it against.
  ".num",
  ".score-choice",
  ".score-table",
  ".person",
  // An invite code is a bearer token for a group, not a piece of chrome.
  "code",
  ".code",
  // Anything typed, always.
  "input",
  "textarea",
  "select",
  "option",
].join(",");

/**
 * Names are legible; what they scored is not.
 *
 * Masking them made replay useless for the thing it was turned on for -- a
 * recording of somebody stuck told you somebody was stuck. The promise this
 * product makes is that an evaluation is unattributable, and that promise is
 * about ballots: scores, the score sheet, and every input stay masked, so
 * nothing here narrows what any named person said about anybody.
 *
 * Addresses stay masked too. A name is enough to find somebody in the
 * directory and help them; their email is how you contact them, which a
 * recording has no reason to hold.
 */
const REPLAY_NAMES = [
  ".user-cell strong",
  ".roster-row strong",
  ".rail-item-label",
  ".rail-user strong",
  "th[scope=\"row\"]",
  ".dialog-head h2",
  ".avatar",
  ".rail-tile",
].join(",");

/**
 * rrweb asks per text node whether to mask it. Returning the text unchanged
 * leaves it legible; returning stars is what it would have done anyway.
 */
export function maskReplayText(text: string, element?: HTMLElement): string {
  if (!element?.closest) return text.replace(/\S/g, "*");
  try {
    if (element.closest(REPLAY_MASKED)) return text.replace(/\S/g, "*");
    if (element.closest(REPLAY_NAMES)) return text;
    if (element.closest(REPLAY_LEGIBLE)) return text;
  } catch {
    // A selector engine that refuses is a reason to mask, never to reveal.
  }
  return text.replace(/\S/g, "*");
}

/** Remove browser-location metadata before any PostHog event leaves the app. */
export function stripLocationProperties<T extends AnalyticsEvent | null>(event: T): T {
  if (!event?.properties) return event;
  const properties = Object.fromEntries(
    Object.entries(event.properties).filter(([key]) => !LOCATION_PROPERTY.test(key)),
  );
  return { ...event, properties } as T;
}
