import assert from "node:assert/strict";
import test from "node:test";
import {
  buildGroupInviteUrl,
  inviteCodeFromHash,
  locationWithoutInvite,
} from "../lib/invites.ts";

test("group invite links keep the normalized code in the URL fragment", () => {
  const invite = new URL(buildGroupInviteUrl("https://icpep-evaluation.vercel.app", " abcd-2345 "));
  assert.equal(invite.origin, "https://icpep-evaluation.vercel.app");
  assert.equal(invite.pathname, "/");
  assert.equal(invite.search, "");
  assert.equal(invite.hash, "#join=ABCD-2345");
});

test("invite fragments prefill only safe group codes", () => {
  assert.equal(inviteCodeFromHash("#join=abcd-2345"), "ABCD-2345");
  assert.equal(inviteCodeFromHash("#join=AB"), "");
  assert.equal(inviteCodeFromHash("#join=not%2Fsafe"), "");
  assert.equal(inviteCodeFromHash("#unrelated=value"), "");
});

test("consuming an invite removes only the fragment", () => {
  assert.equal(locationWithoutInvite("/", "?theme=dark"), "/?theme=dark");
});
