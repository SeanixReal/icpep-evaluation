# Contributing

Thanks for helping. This is a peer-evaluation tool for an ICpEP student chapter:
members score the people in their group once a semester, one confidential
ballot each.

**You do not need access to the production database, and you never will be
given it.** Everything below runs on your own machine. Pick the tier that
matches what you are changing.

| Tier | What you can work on | What you need |
|---|---|---|
| **1. No Firebase** | The entire UI, styling, layout, copy, components | Node 24 |
| **2. Emulator** | Everything. Sign-in, scoring, rosters, the admin console, all 26 API routes | Node 24 + Java |
| **3. Your own Firebase project** | Real Google accounts, deploying | Node 24 + a free Firebase project |

Most changes need Tier 1. Tier 2 runs the whole product on your machine with no
Google account, no Firebase console, and nothing in the cloud. **Tier 3 is only
for deploying**, or if you specifically need real Google identities.

---

## Prerequisites

- **Node 24.x** — `package.json` pins this in `engines`. Older majors will
  probably work; nothing is tested against them.
- **Git**, and a GitHub account added as a collaborator (this repository is
  private).
- **Java 11+** — only for Tier 2. The Firestore emulator is a Java program.
  Nothing else in this project uses Java, and there is no Docker anywhere.

---

## Tier 1 — the whole UI, no Firebase at all

```bash
git clone <repo-url>
cd Icpep-Evaluation-App
npm install
cp .env.example .env.local
npm run dev
```

Then open **http://localhost:3000/demo-test123**.

That route is a walkthrough of the real components driven by invented data. It
imports no Firebase, calls no API route, and saves nothing. Every screen is
there and clickable: the groups dashboard, the roster, the score sheet, the
leader controls, both dialogs, and the admin console. Use the **Walkthrough
controls** panel at the bottom to jump between states.

It is the fastest way to see a styling or layout change, and it is how most of
this project's UI work gets reviewed.

### About `.env.local`

`.env.example` ships with working defaults, so copying it is enough — you do
not have to fill anything in to get started. The values use a `demo-` project
id, which the Firebase emulator treats as offline-only, so they cannot reach a
real project even by accident.

Replace all six `NEXT_PUBLIC_FIREBASE_*` values only when you move to Tier 3.

(If you ever blank them out, the app renders **"Not available right now"**
instead of the sign-in screen, and one test fails. That is the check working,
not a bug.)

### Checks you can run with no credentials

```bash
npm test     # builds, then runs the suite
npm run lint
npx tsc --noEmit
```

All three work on a fresh clone. **Run them before opening a pull request.**

---

## Tier 2 — the Firebase Local Emulator Suite

The emulator is a fake Firestore and a fake Auth that run on your machine. Your
data is yours, it starts empty, and nothing you do can reach production.

Start it:

```bash
npm run emulators
```

No global install needed. Leave it running in its own terminal.

Ports are already configured in `firebase.json` — Auth on 9099, Firestore on
8080, and a web UI on **http://localhost:4000** where you can browse the data
you create.

Then in `.env.local`, set the flag and uncomment the two host lines beneath it
— the flag points the browser at the emulator, the hosts point the API routes
and the scripts at it:

```ini
NEXT_PUBLIC_FIREBASE_USE_EMULATORS=true
FIRESTORE_EMULATOR_HOST=127.0.0.1:8080
FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099
```

Restart `npm run dev`. The client wires itself to the emulator automatically —
see `lib/firebase.ts`, which calls `connectAuthEmulator` and
`connectFirestoreEmulator` when that flag is set.

### Seed it, so there is something to open

An empty emulator gives you a sign-in screen that leads nowhere. In a third
terminal:

```bash
npm run seed:demo
```

That creates three Google accounts, a group, an event, the club-wide officers,
a roster, and a rubric. It refuses to run unless `FIRESTORE_EMULATOR_HOST` is
set, so it can never write invented people into a real project.

Then sign in with **Continue with Google** and pick an account:

| Account | Who they are |
|---|---|
| `admin@example.test` | Ana Admin — administrator, and this group's leader |
| `bea@example.test` | Bea Ocampo — ordinary member |
| `carlo@example.test` | Carlo Mendoza — ordinary member |

The emulator's own account chooser stands in for Google's. The app's sign-in
code is unchanged — only the identity provider is local.

The evaluation is deliberately left in **draft**. Sign in as Ana, open the
group controls, and open it: that is the roster freeze, and it is the first
thing worth watching work. The roster also carries one unclaimed placeholder
(Dina Lim), so the "which one are you?" prompt has something to offer.

Everything works at this tier, including all 26 API routes — `getAdminDb()`
skips the service account when it sees `FIRESTORE_EMULATOR_HOST`.

---

## Tier 3 — your own Firebase project

Only needed to deploy, or to test against real Google accounts. Day-to-day
contribution does not need this. Never use the production project.

1. Create a free Firebase project at <https://console.firebase.google.com>.
2. Enable **Authentication → Google** and **Firestore** (any region; production
   uses `asia-southeast1`).
3. Register a Web app and copy its config into the `NEXT_PUBLIC_FIREBASE_*`
   values in `.env.local`.
4. Create a service account key (Project Settings → Service accounts →
   Generate new private key) and paste the **entire JSON** as one line into
   `FIREBASE_ADMIN_CREDENTIALS` in `.env.local`.
5. Push the rules so your project behaves like production:
   ```bash
   npx firebase-tools deploy --only firestore:rules --project <your-project-id>
   ```
6. Seed something to look at, and make yourself an admin:
   ```bash
   npm run firebase:seed
   node scripts/set-admin.mjs <your-google-uid>
   ```

`docs/firebase-setup.md` has more detail.

> **Never commit `.env.local`, and never paste a service-account key into an
> issue, a pull request, or a chat message.** It bypasses every security rule
> in `firestore.rules`. `.gitignore` already excludes `.env*` files — leave
> that alone.

---

## How this project is laid out

```
app/
  page.tsx            The single client page holding app state
  components/         access · admin · evaluate · shell · icons
  api/                26 Node serverless routes (trusted server)
  demo-test123/       The no-Firebase walkthrough
  globals.css         All styling. One file, hand-authored.
lib/
  evaluation.ts       Rubric, scoring, campaign-state rules
  firebase.ts         Browser-side Firebase, and API calls
  server/             Admin SDK, request validation, aggregation
  types.ts            Shared types, browser and server
firestore.rules       The real access control
tests/                Source-assertion tests (see below)
docs/                 Architecture, setup, accessibility
DESIGN.md             The design system. Read before changing UI.
PRODUCT.md            What the product is and its invariants.
```

Two files carry more weight than the rest:

- **`firestore.rules`** is the actual security boundary. Route guards in the
  browser are user experience only; the rules are what stop anyone reading
  ballots. Ballots are closed to every client — `allow get, list: if false`.
- **`DESIGN.md`** describes the visual system: tokens, type ramp, spacing,
  components, and a set of named rules. If you are changing anything visual,
  read it first. It is descriptive, not aspirational — if the code and the
  document disagree, the document is a bug.

---

## How the tests work

This is unusual, so it is worth explaining before it confuses you.

Most tests **read source files as text and assert against them**. They do not
call Firebase, do not spin up a browser, and do not need any credentials:

```js
const client = await source("lib/firebase.ts");
assert.match(client, /getDoc\(\s*doc\(db, firebasePaths\.campaigns/);
```

The reason is that this product's important guarantees are structural — one
ballot per person, rosters frozen when an evaluation opens, scores visible only
to administrators, nothing identifying in a URL. A test that asserts the code
still has that shape catches a regression that a UI test would not.

The practical consequences for you:

- The whole suite runs on a fresh clone with no setup. Good.
- **If you rename or restructure something, a test may fail even though
  nothing is broken.** Read the assertion and the comment above it. Usually the
  right fix is to update the assertion to match the new shape while keeping the
  invariant it was protecting. If you cannot tell what invariant a test is
  protecting, ask rather than deleting it.

`npm test` runs `next build` first, so a type error or build failure shows up
as a test failure.

---

## Conventions

**Comments explain why, not what.** The codebase is heavy on comments that
record the reason a thing is the way it is — often a bug that was hit and
fixed. Keep that. A comment saying what a line does is noise; a comment saying
what went wrong last time is the reason the next person does not repeat it.

**Commit messages** describe the change and its reason, in sentences. Look at
`git log` for the house style. A one-line summary and a paragraph explaining
what was wrong is the norm.

**Pull requests** should say what you changed, why, and what you verified.
Include a screenshot for anything visual — mobile width especially, since this
is used almost entirely on phones.

**Before you open one:**

```bash
npm run lint
npx tsc --noEmit
npm test
```

---

## Things worth knowing before you change them

- **Mobile is the real target.** Nearly everyone uses this on a phone, often on
  campus data. Check 375px width. All five criteria for a person must fit one
  screen without scrolling — that is a stated design rule, not a preference.
- **Touch targets follow the pointer, not the breakpoint.** `@media (pointer:
  coarse)` gives 44px; a mouse keeps the denser sizing.
- **Both themes are real.** Light and dark are authored from the same token
  names. Test both.
- **Scores are confidential.** Aggregates are visible to administrators only,
  and no screen, log, or URL may identify who gave what.

---

## Getting help

Open an issue describing what you are trying to do and what you have tried. If
it is a setup problem, include your Node version, your operating system, and
which tier you were attempting — that is usually enough to spot it.
