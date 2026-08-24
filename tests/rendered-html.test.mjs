import assert from "node:assert/strict";
import { access, readFile, readdir } from "node:fs/promises";
import test from "node:test";

const templateRoot = new URL("../", import.meta.url);

async function render() {
  const html = await readFile(new URL("../.next/server/app/index.html", import.meta.url), "utf8");
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } });
}

/** Every client source under app/, so assertions survive component splits. */
async function appSource() {
  const parts = [];
  const walk = async (dir) => {
    for (const entry of await readdir(new URL(dir, templateRoot), { withFileTypes: true })) {
      if (entry.isDirectory()) await walk(`${dir}${entry.name}/`);
      else if (entry.name.endsWith(".tsx")) parts.push(await readFile(new URL(`${dir}${entry.name}`, templateRoot), "utf8"));
    }
  };
  await walk("app/");
  return parts.join("\n");
}

test("the signed-out page is a Google-only door with no member or admin surface", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);

  const html = await response.text();
  assert.match(html, /<title>ICpEP Member Evaluation<\/title>/i);
  assert.match(html, /Continue with Google/i);
  assert.doesNotMatch(html, /Are you an admin\?/i);
  assert.match(html, /\/brand\/icpeplogo\.jpg/i);

  // No email/password affordance and no registration form.
  assert.doesNotMatch(html, /Email address/i);
  assert.doesNotMatch(html, /Password/i);
  assert.doesNotMatch(html, /Create an account|Register|Sign in with email/i);

  // The old top-level tabs are gone: signed-out visitors see no member or
  // admin destinations, only the sign-in door.
  assert.doesNotMatch(html, /Group workbook/i);
  assert.doesNotMatch(html, />Admin console</i);
  assert.doesNotMatch(html, /Your groups/i);

  assert.doesNotMatch(html, /Your site is taking shape|Building your site|codex-preview|Starter Project/i);
  assert.doesNotMatch(html, /cpeheader\.png/i);
});

test("groups, scoring, and admin controls exist in the client surface", async () => {
  const source = await appSource();
  assert.match(source, /Continue with Google/i);
  assert.doesNotMatch(source, /registerWithEmail|signInWithEmail/i);

  // Multi-group shell.
  assert.match(source, /Join a group/i);
  assert.match(source, /Your groups/i);
  assert.match(source, />Group code</i);
  assert.match(source, />Your full name</i);
  assert.match(source, /First and last name/i);

  // Scoring.
  // "Ballot" means electing someone; this is peer assessment against a rubric.
  // The internal collection keeps its name, so only visible copy is asserted.
  assert.match(source, /Submit evaluation/i);
  // The confirmation is a panel on the group page, not a page of its own, so
  // the roster and the member's own event history survive submitting.
  assert.match(source, /<h2>Evaluation submitted<\/h2>/i);
  assert.match(source, /<h2>Your evaluations<\/h2>/i);
  assert.match(source, /You submitted on/i);
  // The sheet no longer counts what you changed, in the tabs or the header:
  // it is a scale you set, not a diff against a starting number.
  assert.doesNotMatch(source, /changed from|\$\{count\} changed|changedHere/);

  // A group leader runs their own group without an administrator. Creating a
  // group is the exception behind a link, not a step every member is asked for.
  assert.match(source, /You lead this group/i);
  assert.match(source, /No code\? Create a group/i);
  assert.match(source, /Research and Development Committee/i);
  assert.doesNotMatch(source, /Publicity Committee/i);
  assert.match(source, /Copy invite link/i);
  assert.match(source, /Invite link ready/i);
  assert.match(source, /Leave group/i);
  assert.match(source, /Use a different code/i);
  assert.match(source, /Confirm the roster/i);
  assert.match(source, /I confirm everyone in this group who should participate has joined/i);
  assert.match(source, /Confirm and open/i);
  // Scores are picked from a radio group now, not swiped on a spinbutton.
  assert.match(source, /role="radiogroup"/i);
  assert.match(source, /aria-checked/i);
  assert.doesNotMatch(source, /Set score|picker-title/i);
  assert.match(source, /label="Full name"/i);
  assert.match(source, /label="Group name"/i);
  assert.match(source, /is ready/i);
  assert.match(source, /submitted/i);

  // Admin, including the club-wide roster that joins every group.
  assert.match(source, /Admin console/i);
  assert.match(source, /Club-wide people/i);
  assert.match(source, /Global officer results/i);
  assert.match(source, /Ex-President/i);
  assert.match(source, /Google email/i);
  assert.match(source, /Create event/i);
  assert.match(source, /Evaluation event/i);
  assert.match(source, /Create group/i);
  assert.match(source, /Open|Pause|Close/);

  // Light and dark are both real.
  assert.match(source, /Light mode|Dark mode/i);
});

test("no fixture, environment, or developer-note copy ships", async () => {
  await assert.rejects(access(new URL("app/_sites-preview", templateRoot)));
  await assert.rejects(access(new URL("app/layout-check", templateRoot)));
  const source = await appSource();
  assert.doesNotMatch(source, /THESIS:|OWN-WORLD:|FIRST VIEWPORT:|directionContract/);
  assert.doesNotMatch(source, /demo data|fixture|localhost|Live Firebase/i);
});

test("every dialog traps the keyboard it opens", async () => {
  const source = await appSource();
  const dialogs = source.match(/^.*role="dialog".*$/gm) ?? [];
  assert.ok(dialogs.length >= 5, "expected the app's modal dialogs to be found");

  // A dialog claiming aria-modal owes the keyboard the same contract: focus
  // moves in, cycles inside, and returns. One shared hook, wired to every one
  // of them, so no dialog can ship with a hand-rolled subset again.
  for (const dialog of dialogs) {
    assert.match(dialog, /ref=\{dialogRef\}/, `dialog is not wired to the focus trap: ${dialog.trim()}`);
    assert.match(dialog, /tabIndex=\{-1\}/, `dialog cannot hold focus itself: ${dialog.trim()}`);
    assert.match(dialog, /aria-labelledby=/, `dialog has no accessible name: ${dialog.trim()}`);
  }

  const hook = await readFile(new URL("app/components/use-modal-dialog.ts", templateRoot), "utf8");
  assert.match(hook, /previouslyFocused\?\.isConnected/, "focus has to go back where it came from");
  assert.match(hook, /event\.key === "Escape"/);
  assert.match(hook, /event\.key !== "Tab"/);
  assert.match(hook, /busyRef\.current/, "a dialog mid-write must not close under Escape");
});

test("a dialog taller than the phone keeps its buttons reachable", async () => {
  // Comments explain these rules at length; assert on the declarations only.
  const css = (await readFile(new URL("app/globals.css", templateRoot), "utf8"))
    .replace(/\/\*[\s\S]*?\*\//g, "");
  const backdrop = css.match(/\.dialog-backdrop \{[^}]*\}/)?.[0] ?? "";
  const dialog = css.match(/\.dialog \{[^}]*\}/)?.[0] ?? "";
  const body = css.match(/\.dialog-body \{[^}]*\}/)?.[0] ?? "";

  // A centred grid child that outgrows the viewport overflows past the top
  // edge unreachably. Auto margins in a scrollable flex parent do not.
  assert.doesNotMatch(backdrop, /place-items: center/);
  assert.match(backdrop, /overflow-y: auto/);
  assert.match(dialog, /margin: auto/);
  assert.match(dialog, /max-height: calc\(100dvh/);
  assert.match(body, /overflow-y: auto/);
  assert.match(body, /min-height: 0/, "a flex child needs this before it will scroll");
});

test("desktop admin dialogs leave the persistent sidebar visually stable", async () => {
  const admin = await readFile(new URL("app/components/admin.tsx", templateRoot), "utf8");
  const css = await readFile(new URL("app/globals.css", templateRoot), "utf8");

  assert.match(admin, /dialog-backdrop dialog-backdrop--workspace/);
  assert.match(css, /\.dialog-backdrop--workspace \{ left: 272px; \}/);
  assert.match(css, /\.dialog-backdrop--workspace::before[\s\S]*?width: 272px/);
  assert.match(css, /@media \(max-width: 900px\)[\s\S]*?\.dialog-backdrop--workspace \{ left: 0; \}/);
});

test("a score cannot exceed the ceiling its own criterion set", async () => {
  const page = await readFile(new URL("app/page.tsx", templateRoot), "utf8");
  const setScore = page.match(/const setScore = [^;]*;[\s\S]{0,300}?const safe = [^;]*;/)?.[0] ?? "";
  assert.ok(setScore, "setScore should still clamp what it writes");
  // Open campaigns keep the scale they froze, so the ceiling is per criterion.
  assert.match(setScore, /criterion\.id === criterionId\)\?\.max/);
  assert.doesNotMatch(setScore, /Math\.min\(10,/, "a hard-coded ceiling ignores the campaign's own rubric");
});

test("glass is chrome only, and nothing unreadable sits on it", async () => {
  const css = (await readFile(new URL("app/globals.css", templateRoot), "utf8"))
    .replace(/\/\*[\s\S]*?\*\//g, "");

  // Only the two surfaces the page scrolls underneath.
  const blurred = [...css.matchAll(/([^{}]+)\{[^}]*backdrop-filter:\s*blur/g)].map(m => m[1].trim());
  for (const selector of blurred) {
    assert.match(selector, /\.bottom-nav|\.topbar/, `glass on an unexpected surface: ${selector}`);
  }
  assert.match(css, /-webkit-backdrop-filter: blur\(20px\) saturate\(180%\)/, "Safari needs the prefix");

  // Nothing fills the current tab: a chip is a hole in the glass. The state is
  // carried by the icon lifting and a dot, so the label sits on bare glass --
  // which is why it is --text and not the accent. Accent on glass measured
  // 3.2:1 over a blue score button; --text holds 10.17:1.
  const current = css.match(/\.bottom-nav-item\[aria-current="page"\] \{[^}]*\}/)?.[0] ?? "";
  assert.match(current, /color: var\(--text\)/);
  assert.doesNotMatch(current, /background:/, "a filled chip would punch through the glass");
  assert.match(css, /\.bottom-nav-item\[aria-current="page"\] svg \{[^}]*translateY\(-2px\) scale\(1\.1\)/s);
  // The dot is the non-colour half of "which tab is this".
  assert.match(css, /\.bottom-nav-item\[aria-current="page"\] \.bottom-nav-dot \{ opacity: 1; \}/);

  // Glass is a preference and a capability, so it needs both escapes.
  assert.match(css, /@supports not \(\(backdrop-filter: blur\(1px\)\) or \(-webkit-backdrop-filter: blur\(1px\)\)\)/);
  assert.match(css, /@media \(prefers-reduced-transparency: reduce\)/);

  // The bar cannot be widened by content overflowing the page.
  assert.match(css, /html \{ min-width: 320px; overflow-x: clip; \}/);
});

test("a results table too wide for the phone pans instead of being cropped", async () => {
  const css = (await readFile(new URL("app/globals.css", templateRoot), "utf8"))
    .replace(/\/\*[\s\S]*?\*\//g, "");
  const admin = await readFile(new URL("app/components/admin.tsx", templateRoot), "utf8");

  // The scroller is the wrapper, never the table. A table carrying its own
  // min-width cannot also be the box that scrolls it -- min-width beats
  // max-width, so the table simply grew to 640px inside a 313px panel and the
  // panel, which hides its overflow, cropped the average column off the side
  // of the phone with no way to reach it.
  const results = admin.match(/<div className="panel-scroll">\s*<table className="table table--results"/);
  assert.ok(results, "the officer results table needs a scroller around it");
  assert.match(admin, /<div className="panel-scroll">\s*<table className="table table--results table--results-wide"/);

  // Its min-widths stay, because they are the floor for the content inside the
  // scroller -- which is what gives the wrapper something to scroll.
  assert.match(css, /\.panel-scroll > \.table--results \{ min-width: 640px; \}/);
  assert.match(css, /\.panel-scroll > \.table--results-wide \{ min-width: 760px; \}/);

  // A bare table made into a scroller needs the ceiling as well as the
  // overflow, or it grows to its content and scrolls nothing at all.
  assert.match(css, /\.table:not\(\.score-table\) \{ display: block; overflow-x: auto; max-width: 100%; \}/);

  // And a table already inside a scroller is the content, not a second
  // scroller: left as a block it loses table-layout: fixed with it.
  assert.match(css, /\.panel-scroll > \.table:not\(\.table--stack\) \{\s*display: table; overflow-x: visible; max-width: none;\s*\}/);

  // Panning a table whose first column is a person's name would lose the name,
  // which is the one cell every other cell is about.
  assert.match(css, /\.table--results > tbody > tr:not\(\.detail-row\) > :first-child \{\s*position: sticky; left: 0; z-index: 1;\s*\}|position: sticky; left: 0; z-index: 1;/);
  // Not the disclosure underneath a person: that row is one cell spanning every
  // column, so pinning it gave the criteria panel a column's background and an
  // edge down the middle of nothing.
  assert.match(css, /tbody > tr:not\(\.detail-row\) > :first-child \{ background: var\(--surface\); \}/);
  // A pinned column needs an edge, or the numbers slide under it with nothing
  // to say they went behind something rather than ran out.
  assert.match(css, /\.table--results > tbody > tr:not\(\.detail-row\) > :first-child::after/);
});

test("spacing and separation come from the system, not from call sites", async () => {
  const css = (await readFile(new URL("app/globals.css", templateRoot), "utf8"))
    .replace(/\/\*[\s\S]*?\*\//g, "");
  const source = await appSource();

  // One scrim behind everything that floats. The dialog and the mobile rail
  // had drifted to 0.55 and 0.5 for no reason anyone could reconstruct.
  assert.match(css, /--scrim:/);
  assert.doesNotMatch(css, /background: rgba\(9, 12, 18/, "scrims should reference the token");

  // Eleven call sites were writing a hairline inline. It is a named role now.
  assert.match(css, /\.panel-body--rule-above \{ border-top: 1px solid var\(--line\); \}/);
  assert.match(css, /\.panel-body--rule-below \{ border-bottom: 1px solid var\(--line\); \}/);
  assert.doesNotMatch(source, /style=\{\{ border(Top|Bottom): "1px solid var\(--line\)" \}\}/);

  // A notice needs air on both sides; only the lower half existed.
  assert.match(css, /\.notice \+ \* \{ margin-top: 12px; \}/);
  assert.match(css, /\.access-card > \* \+ \.notice \{ margin-top: 16px; \}/);
});

test("draft writes coalesce, and every exit flushes them", async () => {
  const page = await readFile(new URL("app/page.tsx", templateRoot), "utf8");

  // A tap schedules; it no longer writes on its own.
  assert.match(page, /scheduleDraft\(nextAnswers, nextChanged\)/);
  assert.doesNotMatch(page, /void persistDraft\(nextAnswers, nextChanged\)/);
  assert.match(page, /DRAFT_COALESCE_MS = \d+/);

  // Coalescing is only safe because nothing can strand a score on the timer:
  // backgrounding, closing, moving to the next person, and submitting all
  // settle what is pending first.
  assert.match(page, /visibilitychange/);
  assert.match(page, /pagehide/);
  const goToTarget = page.match(/const goToTarget = [\s\S]*?\n {2}\};/)?.[0] ?? "";
  assert.match(goToTarget, /flushDraft\(\)/, "changing person must settle the last score");
  const submit = page.match(/const handleSubmit = [\s\S]*?setSubmitting\(true\)/)?.[0] ?? "";
  assert.match(submit, /flushDraft\(\)/, "a failed submit must still leave the scores saved");
});

test("analytics loads after the page, never as part of it", async () => {
  const instrumentation = await readFile(new URL("instrumentation-client.ts", templateRoot), "utf8");
  const analytics = await readFile(new URL("lib/analytics.ts", templateRoot), "utf8");

  // A static import puts the whole library in the first payload, on a screen
  // whose only job is a Google button.
  assert.doesNotMatch(instrumentation, /^import posthog from "posthog-js"/m);
  assert.doesNotMatch(analytics, /^import posthog from "posthog-js"/m);
  assert.match(instrumentation, /import\("posthog-js"\)/);
  assert.match(instrumentation, /requestIdleCallback|setTimeout/);
  // Events raised before the library lands are queued, not dropped.
  assert.match(analytics, /pending\.splice\(0\)/);
  assert.match(instrumentation, /adoptAnalyticsClient\(posthog\)/);
});

test("a thumb gets 44px; a cursor keeps its density", async () => {
  const css = (await readFile(new URL("app/globals.css", templateRoot), "utf8"))
    .replace(/\/\*[\s\S]*?\*\//g, "");
  const coarse = css.match(/@media \(pointer: coarse\) \{[\s\S]*?\n\}/)?.[0] ?? "";
  assert.ok(coarse, "touch sizing should key off the pointer, not a breakpoint");

  // Keyed to the input device on purpose: a touchscreen laptop needs a
  // thumb-sized target at full width, and a mouse stays precise on a phone.
  for (const selector of [".btn--sm", ".segmented button", ".page-back", ".check-inline"]) {
    const rule = coarse.match(new RegExp(`${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\{[^}]*\\}`))?.[0] ?? "";
    assert.ok(/min-height: 44px|padding-block: 12px/.test(rule), `${selector} needs a 44px touch target`);
  }
  // The dense sizing has to survive for pointer users, so the base rule stands.
  assert.match(css, /\.btn--sm \{ min-height: 36px/);

  // Five options share a row with their criterion; widening them wraps the
  // label or pushes the fifth criterion off screen. The height is the axis a
  // thumb misses on, and ::after carries it without moving the layout.
  assert.doesNotMatch(coarse, /\.score-choice-option/);
  assert.match(css, /\.score-choice-option::after \{ content: ""; position: absolute; inset: -2px -1px; \}/);
});

test("reduced motion removes travel, not feedback", async () => {
  const css = (await readFile(new URL("app/globals.css", templateRoot), "utf8"))
    .replace(/\/\*[\s\S]*?\*\//g, "");
  const reduced = css.match(/@media \(prefers-reduced-motion: reduce\) \{[\s\S]*?\n\}/)?.[0] ?? "";
  assert.ok(reduced, "the stylesheet should still answer a reduced-motion preference");

  // A blanket kill takes the 120-140ms colour transitions with it, which is
  // how a control acknowledges a tap. Those are not what anyone means by less
  // motion, so nothing here may reach for every element at once.
  assert.doesNotMatch(reduced, /\*\s*,|\*\s*\{/, "no wildcard selector");
  assert.doesNotMatch(reduced, /transition-duration:\s*0?\.01ms/);
  assert.match(reduced, /\.sheet\s*\{[^}]*animation:/, "the sheet should arrive without travelling");
  assert.match(reduced, /\.rail\s*\{[^}]*transition: none/);

  // scrollBy takes its behaviour as a JS option, so CSS cannot reach the one
  // movement that crosses the whole screen.
  const evaluate = await readFile(new URL("app/components/evaluate.tsx", templateRoot), "utf8");
  assert.match(evaluate, /prefersReducedMotion\(\)/);
  assert.match(evaluate, /behavior: glide \? "smooth" : "auto"/);
  const shell = await readFile(new URL("app/components/shell.tsx", templateRoot), "utf8");
  assert.match(shell, /prefers-reduced-motion: reduce/);
});

test("both themes are authored from the same token names", async () => {
  const css = await readFile(new URL("app/globals.css", templateRoot), "utf8");
  assert.match(css, /prefers-color-scheme: dark/);
  assert.match(css, /\[data-theme="dark"\]/);
  assert.match(css, /\[data-theme="light"\]/);
  for (const token of ["--bg", "--surface", "--text", "--muted", "--accent", "--line"]) {
    const declarations = css.match(new RegExp(`${token}:`, "g")) ?? [];
    assert.ok(declarations.length >= 3, `${token} needs a light and a dark value`);
  }
});
