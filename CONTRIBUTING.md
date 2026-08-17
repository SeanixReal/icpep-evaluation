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
| **2. Emulator** | Sign-in, scoring, drafts, rosters — anything the browser writes | Node 24 + Java |
| **3. Your own Firebase project** | The 26 API routes, admin console, results | Node 24 + a free Firebase project |

Most changes only need Tier 1.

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

### One thing to know about `.env.local`

Copying `.env.example` gives you a file with empty values. The app checks
whether the six `NEXT_PUBLIC_FIREBASE_*` values are non-empty; if any is blank
it renders **"Not available right now"** instead of the sign-in screen, and one
test fails.

For Tier 1 you can put any placeholder text in them. The `demo-` prefix is
meaningful — the Firebase emulator treats a project id starting with `demo-`
as guaranteed-offline, so these values cannot reach a real project even by
accident:

```ini
NEXT_PUBLIC_FIREBASE_API_KEY=demo-api-key
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=demo-icpep.firebaseapp.com
NEXT_PUBLIC_FIREBASE_PROJECT_ID=demo-icpep
NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET=demo-icpep.appspot.com
NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=000000000000
NEXT_PUBLIC_FIREBASE_APP_ID=1:000000000000:web:0000000000000000000000
NEXT_PUBLIC_FIREBASE_GOOGLE_AUTH_ENABLED=true
```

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

Install the CLI and start it:

```bash
npm install -g firebase-tools
firebase emulators:start --project demo-icpep
```

Ports are already configured in `firebase.json` — Auth on 9099, Firestore on
8080, and a web UI on **http://localhost:4000** where you can browse the data
you create.

Then flip one line in `.env.local`:

```ini
NEXT_PUBLIC_FIREBASE_USE_EMULATORS=true
```

Restart `npm run dev`. The client wires itself to the emulator automatically —
see `lib/firebase.ts`, which calls `connectAuthEmulator` and
`connectFirestoreEmulator` when that flag is set.

### What works in Tier 2

Most of the app, because most of it talks to Firestore directly from the
browser rather than through a server. Scoring is the clearest example:
`saveCampaignDraft` writes straight to Firestore, governed by
`firestore.rules`.

### What does not (known limitation)

**The 26 API routes will not start.** `lib/server/admin.ts` builds its
credential with `cert(parseCredentials())` unconditionally, so it throws
without a real service-account key even when you are pointed at an emulator.
Anything that goes through `/api/...` — creating a group, creating an event,
setting a deadline, submitting a final ballot, the admin console — needs
Tier 3 today.

If you want to fix that, it is a good first contribution: teach
`getAdminDb()` to skip the credential when `FIRESTORE_EMULATOR_HOST` is set.

---

## Tier 3 — your own Firebase project

Only needed for the API routes. Never use the production project.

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
