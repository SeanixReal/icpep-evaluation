import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import test from "node:test";

const templateRoot = new URL("../", import.meta.url);

async function render() {
  const html = await readFile(new URL("../.next/server/app/index.html", import.meta.url), "utf8");
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } });
}

test("server-renders the live Google-only access entry", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);

  const html = await response.text();
  assert.match(html, /<title>ICpEP Member Evaluation<\/title>/i);
  assert.match(html, /Group workbook/i);
  assert.match(html, /Continue with Google/i);
  assert.doesNotMatch(html, /Email address/i);
  assert.doesNotMatch(html, /Password/i);
  assert.doesNotMatch(html, /Create an account|Register|Sign in with email/i);
  assert.match(html, /group code/i);
  assert.match(html, /Admin console/i);
  assert.match(html, /\/brand\/icpeplogo\.jpg/i);
  assert.doesNotMatch(html, /Your site is taking shape|Building your site|codex-preview|Starter Project/i);
  assert.doesNotMatch(html, /cpeheader\.png/i);
});

test("workbook, Google-only access, and admin controls remain in the client surface", async () => {
  const source = await readFile(new URL("app/page.tsx", templateRoot), "utf8");
  assert.match(source, /Continue with Google/i);
  assert.doesNotMatch(source, /registerWithEmail|signInWithEmail/i);
  assert.match(source, />Full name</i);
  assert.match(source, /Enter your first and last name/i);
  assert.doesNotMatch(source, /Live Firebase|Private by design · Demo data is clearly labelled/i);
  assert.match(source, /Group code/i);
  assert.match(source, /shared roster|frozen campaign roster/i);
  assert.match(source, /Every score starts at/i);
  assert.match(source, /Default score: 10/i);
  assert.match(source, /Attendance of meetings/i);
  assert.match(source, /Knowledge and understanding of project/i);
  assert.match(source, /Admin console/i);
  assert.match(source, /Open campaign/i);
  assert.match(source, /Pause campaign/i);
  assert.match(source, /Close campaign/i);
  assert.match(source, /rosterFrozenAt|freezes the active group roster/i);
});

test("starter preview surface is removed and the direction contract remains documented", async () => {
  await assert.rejects(access(new URL("app/_sites-preview", templateRoot)));
  const layout = await readFile(new URL("app/layout.tsx", templateRoot), "utf8");
  assert.match(layout, /THESIS:/);
  assert.match(layout, /7c5f28f8/);
  assert.match(layout, /unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, and DESIGN\.md/);
});
