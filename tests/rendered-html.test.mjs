import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import test from "node:test";

const templateRoot = new URL("../", import.meta.url);

async function render() {
  const html = await readFile(new URL("../.next/server/app/index.html", import.meta.url), "utf8");
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } });
}

test("server-renders the live Email/Password access entry", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);

  const html = await response.text();
  assert.match(html, /<title>ICpEP Member Evaluation<\/title>/i);
  assert.match(html, /Voter workbook/i);
  assert.match(html, /Welcome back/i);
  assert.match(html, /Email address/i);
  assert.match(html, /Password/i);
  assert.match(html, /Create an account/i);
  assert.doesNotMatch(html, /Continue with Google/i);
  assert.match(html, /Admin console/i);
  assert.match(html, /\/brand\/icpeplogo\.jpg/i);
  assert.doesNotMatch(html, /Your site is taking shape|Building your site|codex-preview|Starter Project/i);
  assert.doesNotMatch(html, /cpeheader\.png/i);
});

test("workbook, optional Google auth, and admin controls remain in the client surface", async () => {
  const source = await readFile(new URL("app/page.tsx", templateRoot), "utf8");
  assert.match(source, /Continue with Google/i);
  assert.match(source, /Email address/i);
  assert.match(source, /Create an account/i);
  assert.match(source, /Every score starts at/i);
  assert.match(source, /Default score: 10/i);
  assert.match(source, /Attendance of meetings/i);
  assert.match(source, /Knowledge and understanding of project/i);
  assert.match(source, /Admin console/i);
  assert.match(source, /Open campaign/i);
  assert.match(source, /Pause campaign/i);
  assert.match(source, /Close campaign/i);
});

test("starter preview surface is removed and the direction contract remains documented", async () => {
  await assert.rejects(access(new URL("app/_sites-preview", templateRoot)));
  const layout = await readFile(new URL("app/layout.tsx", templateRoot), "utf8");
  assert.match(layout, /THESIS:/);
  assert.match(layout, /7c5f28f8/);
  assert.match(layout, /unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, and DESIGN\.md/);
});
