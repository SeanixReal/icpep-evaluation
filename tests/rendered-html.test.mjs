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
