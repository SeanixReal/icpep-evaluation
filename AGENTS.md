# Working in this repository

For coding agents. `CONTRIBUTING.md` is the human guide and covers setup; this
covers the things that are easy to break here and hard to notice.

This is a peer-evaluation tool for an ICpEP student chapter. Members score the
people in their group, one confidential ballot each. Almost every rule below
exists because confidentiality and a frozen roster are the two things the
product actually promises.

## Commands

```bash
npm run dev          # clears the Turbopack cache first, then next dev
npm run build        # same clear, then next build
npm run lint
node --experimental-strip-types --test "tests/*.test.mjs"
npm test             # build + tests
```

`npm test` runs a full build first, so it is slow. During iteration run the
test command directly.

## The invariants

Break any of these and the product is lying to the people using it.

**An evaluation is unattributable.** Results are averages with a
minimum-respondent threshold. No surface may report what one person scored, and
no admin surface may attribute a ballot. `app/api/users/route.ts` refuses to
touch `drafts` or `ballots` at all, and a test enforces that the people
directory never grows a per-person column — a per-person participation column
there is one over every group at once, which is the first step to a per-person
score column.

Per-person *participation* exists only in the scoped group endpoint and the
admin-only event export. `/api/campaigns/[campaignId]/participation` serves a
single group's leader; `/api/events/[eventId]/results` supplies one event-wide
chase list to administrators. Both report whether somebody answered, never
what they said. The club-wide people directory must not gain participation.

**Opening freezes the roster.** `campaigns/{id}.targetIds` is who is being
scored and never changes afterwards. Removing somebody mid-evaluation stops
them submitting and leaves them on the frozen list, because that list is what
everybody else is already scoring against. Renaming does not rewrite frozen
targets either. If a run is wrong, it is superseded (`lib/server/redo.ts`), not
edited.

**Only the people a run froze may answer it.** `frozenVoterIds` on the campaign.
It is deliberately null-tolerant in both enforcement paths — Firestore Rules
(`frozenVoter()`) and `app/api/ballots/submit/route.ts` — because campaigns
opened before the field existed carry none and must keep working. Do not
"tidy" that fallback away.

**A group joins a chapter event only if it is verified.** Anybody signed in can
create a group, so `committees/{id}.verified` is the line between the
collection and the chapter. Checked on selecting an event, never on opening or
scoring one, so withdrawing it cannot disturb a running evaluation.

**No PII in campaign data.** Emails and UIDs never get copied into campaign
targets or group roster documents. An officer's `linkedEmail` lives on the
officer record, which only an administrator reads.

## Traps that have already cost time

**`set(..., { merge: true })` creates the document.** It reads like "update
these fields" and on a missing path it is a create. Three fan-outs used it
against `users/{uid}/memberships/{groupId}` and invented memberships for
administrators who led a group without joining it, and for placeholder roster
IDs that belong to no account. Read first, or filter. `scripts/audit-membership-active.mjs`
finds the wreckage.

**A roster row is not an Auth account.** `committees/{id}/members/{memberId}`
can be a placeholder — a name added before its person signed in, keyed by a
generated ID. Iterating a roster to write anything under `users/{id}` must skip
`placeholder === true`.

**The dev server serves stale CSS.** Editing `app/globals.css` frequently does
not reach the browser, even after a hard reload — this is the Turbopack cache
that `scripts/clear-build-cache.mjs` clears at startup only. If a style change
appears not to work, verify against the build output rather than the dev
server:

```bash
npm run build && grep -o '\.your-class{[^}]*}' .next/static/chunks/*.css
```

Three production deploys once shipped current JS with a stale stylesheet.

**Never claim a visual change works without looking at it.** Grepping the
served CSS for a class name proves the bytes shipped, not that the layout is
right. A stacked-table change passed that check and rendered as one cell per
line, half a screen per person.

**The working tree is CRLF.** Scripted edits must read and write it back the
same way or every line shows as changed.

## The tests

`tests/*.test.mjs` mostly assert against **source text**, not behaviour. They
are pinning decisions — that a route still checks a claim, that a comment's
reasoning still matches the code. So a refactor that changes the shape of a
line breaks them, and that is working as intended: update the assertion to the
new shape and keep what it was protecting. Do not delete the assertion.

If a test's premise no longer holds because the design moved, say so in the
commit and rewrite the assertion around the new invariant.

## Firestore Rules are the boundary

Client-side gating is cosmetic. `firestore.rules` and the `requireAdmin*`
helpers in `lib/server/http.ts` are what actually enforce access. Admin SDK
writes from API routes bypass Rules entirely, so a field written only by a
route still needs adding to `validCampaignPayload`'s allowlist or a later
client write will silently strip it.

Rules changes need a deploy of their own:

```bash
npm run firebase:deploy   # auth + firestore only
```

## Operator scripts

`scripts/` holds read-only audits and repairs, run with Application Default
Credentials against production. Everything destructive is dry-run by default
and needs `--apply`. Follow that pattern: print the evidence a decision was
made from, not just the verdict.

## Branch protection

`main` requires a pull request with one approving review, and the repository
owner cannot approve their own. Open a PR and let the human merge it. Do not
push directly to `main` unless asked in that turn.
