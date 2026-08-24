# ICpEP Member Evaluation App

A peer-evaluation workspace for the Institute of Computer Engineers of the
Philippines (ICpEP). A member signs in with Google, joins one or more groups
with a **group code**, and scores everyone on that group's roster against ten
criteria from 1 to 10. Ballots are confidential; only aggregates are reported.

## How it works

1. Someone creates a reusable group. Its leader immediately receives an invite
   link and fallback code; the same group, roster, and rubric can be used again.
2. Members open the link and sign in with Google. The group code is carried in
   the URL fragment and filled automatically; manual code entry remains as a
   fallback. Everyone with the same code lands on the same roster. One person
   can hold several groups at once.
3. An admin creates an event. The group leader selects that event, confirms
   that the exact roster shown is complete, and opens the evaluation. If the
   member list changes during confirmation, it must be reviewed again. Opening
   freezes that event's roster and its exact eligible-voter list. Someone who
   joins afterwards can enter the group but cannot score or submit that run;
   the group page explains that they will be included in the next evaluation.
4. Members swipe an inline horizontal 1–10 number scroller for each criterion, review,
   and submit one ballot for that group and event.
5. The leader sees how many have submitted. Score averages appear after five
   distinct members submit; five refers to respondents, not roster targets.

### Roles

| Role | Can |
| --- | --- |
| **Member** | Join groups with an invite link or code, score their groups, submit one ballot each. |
| **Group leader** | Everything a member can, plus open/pause/close **their own** group and see its progress. Recorded as `committees/{groupId}.ownerUid`; set when they create the group. |
| **Admin** | The same over every group, plus the club-wide roster. Granted by a Firebase custom claim, never from the client. |

A leader's authority never reaches another group. Both the state route and the
results route check `ownerUid` server-side; the client only carries the token.

**Club-wide people** are officers with free-form titles such as President,
Ex-President, or VP for Research. An admin may link an officer to a Google
account after it signs in once. Linked officers appear only once if they also
belong to a group. For older unlinked officer records, automatic name matching
is used only when exactly one group member has that name; ambiguous matches stay
separate. Admin Console → Events shows their per-criterion and overall
average for one event; one Google UID contributes at most once to those global
results even if it belongs to several groups.

## Stack

This is a **Next.js 16 App Router** app (not Vite — `npm run dev` serves on
port 3000, not 5173). React 19, Tailwind v4 for the reset, and plain CSS custom
properties for the design tokens. Deployed to Vercel.

Firebase supplies identity and data:

- Project `icpep-evaluation-2026`; Cloud Firestore Standard in `asia-southeast1`.
- Authentication is **Google-only**. Email/password and anonymous sign-in are off.
- The **Spark** plan is the baseline: no billing account, no Cloud Functions.
- Trusted Next.js route handlers verify Firebase ID tokens and use the Admin SDK
  server-side only. The browser never receives service-account credentials.

### Routes

| Route | Who | Does |
| --- | --- | --- |
| `POST /api/groups/join` | any signed-in member | Joins a group by code. Creates the profile on the first join. |
| `POST /api/groups` | any signed-in member | Creates a group with its evaluation, rubric, and code. Caller becomes its leader. |
| `POST /api/groups/[groupId]` | that group's leader, or admin | Renames a reusable group, then updates denormalized membership/code labels with scalable bulk writes. |
| `GET /api/groups/[groupId]/invite` | that group's leader, or admin | Returns the current active, unexpired invite code for sharing. |
| `POST /api/profile` | signed-in account | Renames the private profile, then updates future-event roster copies with scalable bulk writes. |
| `POST /api/events` | admin | Creates an event. |
| `POST /api/groups/[groupId]/events/[eventId]` | that group's leader, or admin | Selects or creates the one isolated campaign for the group/event pair, preserving a still-future configured deadline; archived campaigns cannot be selected. |
| `GET /api/events/[eventId]/results` | admin | Event-wide averages suppressed below `k=3`, plus the admin-only participation chase export; never individual scores. |
| `POST /api/global-targets` | admin | Adds an officer with a free-form title and optional verified Google-account link. |
| `POST /api/campaigns/[campaignId]/state` | that group's leader, or admin | `open` / `paused` / `closed`. First open sends the exact confirmed member IDs, verifies this is still the group's current event, and freezes that roster. |
| `GET /api/campaigns/[campaignId]/results` | that group's leader, or admin | Suppressed aggregates, plus unsuppressed submission counts. |
| `POST /api/ballots/submit` | member | The one immutable ballot. `campaignId + uid` is the key. |

### Data model

```text
users/{uid}                        private profile (name, email, role)
users/{uid}/memberships/{groupId}  authoritative enrollment; campaignId is a current-view hint
groupOwners/{uid}                  server-only count for the per-leader group cap
committees/{groupId}               reusable group; campaignId is the current event pointer
committees/{groupId}/members/{uid} PII-free roster entry (name, position, active)
joinCodes/{CODE}                   reusable invite → one group; campaignId is a compatibility hint
events/{eventId}                    admin-created evaluation event
globalTargets/{id}                 officers, custom title, optional private UID/email link
campaigns/{campaignId}             one event+group window and frozen roster pointers
campaigns/{id}/targets|criteria    the frozen list and the ten criteria
campaigns/{id}/drafts/{uid}        private, resumable, owner-only
campaigns/{id}/ballots/{uid}       final ballot, server-written, never client-readable
```

A member can belong to many groups, so eligibility is proven by their own
`memberships/{groupId}` document rather than by a single field on the profile.
The reusable group document chooses the campaign currently shown to members;
membership and invite-code campaign IDs are synchronized navigation hints, not
historical authority. Each campaign keeps its own frozen eligible count, drafts,
and immutable ballots, so changing the group's current event cannot replace or
duplicate ratings from an earlier event.
The campaign's `eventId` is fixed when the campaign is created; neither a stale
leader tab nor an admin client update can move its historical ballots to a
different event.
Invite URLs use `/#join=CODE`, so the join key stays in the browser fragment and
is not sent with page requests. The authenticated join route still validates
the code; the link grants no role or access by itself.

PostHog uses the US ingestion host for coarse product analytics. Autocapture,
page URLs, session replay, exception capture, text, and element attributes are
disabled. Only fixed lifecycle names are sent and identified by opaque Firebase
UID; evaluation data and human-readable identity never enter analytics.

## Quick start

Node.js `24.x` (see `package.json`).

```bash
npm install
```

Copy `.env.example` to `.env.local` and fill in the Firebase Web config, then:

```bash
npm run dev
```

| Command | Purpose |
| --- | --- |
| `npm run dev` | Development server on http://localhost:3000. |
| `npm run build` | Production build. |
| `npm test` | Build, then run the helper and rendered-HTML tests. |
| `npm run lint` | ESLint. |
| `npm run firebase:seed` | Seed a draft group/evaluation through the shared Admin SDK credential. |
| `npm run firebase:deploy` | Deploy Auth config and Firestore rules/indexes. |

### Upgrading a project that predates multi-group

**Order matters.** The current rules prove membership from
`users/{uid}/memberships/{groupId}`. Accounts created before that change only
have the retired `users/{uid}.committeeId`, so deploying the rules first locks
every existing member out of their own group until the backfill runs.

```bash
node scripts/migrate-memberships.mjs --dry-run
```

Check what it reports, run it again without `--dry-run`, and only then:

```bash
npm run firebase:deploy
```

The script is idempotent, backfills both member records and the server-only
per-leader ownership tallies, and needs the credential below. A fresh project
with no existing members or groups can skip it.

Deploying rules needs the Firebase CLI signed in first: `npx firebase-tools login`.
To sign the CLI out again, run `npx firebase-tools logout`; the credential it
stores lives in `~/.config/configstore/firebase-tools.json`, which you can
delete outright.

### Granting admin access

Admin is a Firebase **custom claim**. There is no console screen for it — claims
can only be set with the Admin SDK, which is what `scripts/set-admin.mjs` does.
Group leaders do not need this: creating a group already makes you its leader.

1. Sign in to the app once with the Google account, so its Auth user exists.
2. Set `FIREBASE_ADMIN_CREDENTIALS` in `.env.local` if you have not already —
   see [Operator credentials](#operator-credentials) below.
3. Run:

```bash
node scripts/set-admin.mjs --email you@example.com
```

4. Sign out and back in. The claim rides on a fresh ID token, so the console
   only appears in the sidebar after a new sign-in.

Revoke with the same command plus `--revoke`.

### Operator credentials

`scripts/` talks to Firebase through the **Admin SDK**, which needs a
service-account key. `firebase login` does not provide one — that authenticates
the CLI itself, which is enough for `npm run firebase:deploy` and nothing else.

Get the key once from the Firebase console: **Project settings → Service
accounts → Generate new private key**. Then paste the whole JSON, on one line,
as `FIREBASE_ADMIN_CREDENTIALS` in `.env.local`:

```bash
FIREBASE_ADMIN_CREDENTIALS={"type":"service_account","project_id":"...", ...}
```

That is the same variable the API routes and every operator script use, including
`npm run firebase:seed`, `scripts/migrate-memberships.mjs`, and
`scripts/set-admin.mjs`. Setting it also makes `npm run dev` able to join groups
and submit ballots locally. Seeded evaluations always start in draft; open one
only after its roster is ready, because opening is what freezes that roster.
`.env.local` is gitignored; the key must never be committed, pasted into an
issue, or given the `NEXT_PUBLIC_` prefix. In CI,
`GOOGLE_APPLICATION_CREDENTIALS` pointing at the file works too. For a local
operator account, the standard `gcloud auth application-default login` flow is
also discovered automatically. Application Default Credentials still need a
resource project ID; the helper uses `FIREBASE_PROJECT_ID`, the standard Google
project variables, the public Firebase project ID, or the default project in
`.firebaserc` (in that order).

## Is it safe to put this in the README?

Yes, with one line drawn clearly:

- **Public.** The `NEXT_PUBLIC_FIREBASE_*` values, the project ID, the region,
  and the route list. Firebase Web config values are identifiers, not
  credentials — they ship inside the client bundle no matter what, and anyone
  can read them from the deployed site. Security comes from Firestore Rules and
  Auth, not from hiding them. Documenting collection paths is likewise fine:
  Rules are the boundary, and a reader who knows the paths still cannot read a
  ballot.
- **Never in the repo.** `FIREBASE_ADMIN_CREDENTIALS` — the service-account JSON
  that bypasses all Rules. It lives only in Vercel's server-side environment and
  in your gitignored `.env.local`. Never prefix it with `NEXT_PUBLIC_`, never
  paste it into a doc, an issue, a log, or a screenshot. If it ever leaks,
  rotate the key in the Google Cloud console immediately.

`.gitignore` already excludes every `.env*` file except `.env.example`, and no
env file other than the example is tracked.

## Can someone tamper with their scores?

A draft is written to Firestore from the browser, so a member with devtools open
can put anything in their own draft — including a 20. It does not survive.

`POST /api/ballots/submit` never trusts what the browser sends. It re-reads the
draft server-side and runs it through `validateBallot`, which requires every
cell to be an integer 1–10, for exactly the frozen targets and the ten pinned
criteria. Anything else is rejected and no ballot is written. The value stored is
the server's own normalised map, not the client's. `tests/ballot-integrity.test.mjs`
pins this behaviour.

The surrounding rules close the rest: ballots are server-written and unreadable
by any client, one ballot per `campaignId + uid` is enforced by a deterministic
document ID inside a transaction, a member can only submit to a group their own
membership document names, and the roster is frozen at open so nobody can add a
target mid-round. Tampering with a draft only corrupts that member's own draft.

## Privacy boundaries

- Firestore Rules guard ownership, group membership, and draft privacy. Client
  writes to profiles, rosters, and ballots are denied outright.
- The roster copy under a group carries no email or UID field.
- Results contain no names beside scores, no emails, no UIDs, and no raw ballot
  rows. Any slice below three respondents is suppressed, including on older
  campaigns that stored a lower threshold.
- “Three respondents” means three different eligible members submitted ballots.
  A one- or two-member committee can complete the evaluation, but its score
  results remain hidden.
- Nothing logs tokens, names, group membership, or scores.

## Design

Light and dark are both authored from one set of tokens in
[`app/globals.css`](app/globals.css); the sidebar carries the toggle and the
system preference is the default. One typeface (Archivo), neutral surfaces, one
blue accent for actions and current state, tables as the primary content.
Details in [`DESIGN.md`](DESIGN.md).

The [ICpEP logo](public/brand/icpeplogo.jpg) is used undistorted. The Google
button uses the official mark at
[`public/brand/google-g-logo.png`](public/brand/google-g-logo.png) with the exact
label **Continue with Google**.

## Documentation

- [`CONTRIBUTING.md`](CONTRIBUTING.md) — running it locally without the
  production database. Start here.
- [`PRODUCT.md`](PRODUCT.md) — product contract.
- [`DESIGN.md`](DESIGN.md) — visual system.
- [`docs/architecture.md`](docs/architecture.md) — trust boundary and routes.
- [`docs/mvp-product-spec.md`](docs/mvp-product-spec.md) — requirements.
- [`docs/firebase-setup.md`](docs/firebase-setup.md) — Firebase and Vercel setup.
- [`docs/admin-session-runbook.md`](docs/admin-session-runbook.md) — running a session.
- [`docs/accessibility-checklist.md`](docs/accessibility-checklist.md).
- [`CHANGELOG.md`](CHANGELOG.md) — dated decisions.
