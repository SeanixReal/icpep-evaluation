# Firebase and Vercel Setup Guide

This guide describes the current **zero-cost** runtime for the ICpEP group
roster evaluator. It uses Firebase Spark + Vercel Hobby. Billing is disabled/no
account; do not enable Blaze or deploy Firebase Functions for this app.

## 1. Services

| Service | Setting |
| --- | --- |
| Firebase project | `icpep-evaluation-2026` |
| Auth | Google provider only; Email/Password and anonymous disabled |
| Firestore | Standard, `asia-southeast1`, delete protection |
| Frontend | Vercel project `icpep-evaluation`, `icpep-evaluation.vercel.app` |
| Privileged work | Next/Vercel API routes with server-only Admin SDK credential |
| Cost guardrail | Firebase Spark; Vercel Hobby quotas; billing disabled |

## 2. Environment

Copy `.env.example` to `.env.local` and keep it untracked:

```text
NEXT_PUBLIC_FIREBASE_API_KEY=...
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=icpep-evaluation-2026.firebaseapp.com
NEXT_PUBLIC_FIREBASE_PROJECT_ID=icpep-evaluation-2026
NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET=...
NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=...
NEXT_PUBLIC_FIREBASE_APP_ID=...
NEXT_PUBLIC_FIREBASE_GOOGLE_AUTH_ENABLED=true
# Add FIREBASE_ADMIN_CREDENTIALS separately as a server-only JSON secret.
```

`FIREBASE_ADMIN_CREDENTIALS` is server-only. Never prefix it with
`NEXT_PUBLIC_`, commit it, or expose it in logs. Web config identifies the app;
Rules and token verification authorize data.

## 3. Google-only Auth

1. In Firebase Console, enable Google and disable Email/Password and anonymous.
2. Add `localhost` and `icpep-evaluation.vercel.app` to authorized domains.
3. Set `NEXT_PUBLIC_FIREBASE_GOOGLE_AUTH_ENABLED=true` in intended Vercel
   environments. The UI still exposes exactly one access action:
   **Continue with Google**.
4. A new Google user opens a `/#join=CODE` invite or enters the code manually,
   then supplies a full name in the app. The
   name field starts blank and requires first and last name parts. The browser
   calls `POST /api/groups/join` with the Firebase ID token; the route validates
   both fields and writes the profile/group membership.

## 4. Group and campaign seed

Use the trusted operator seed path to create a group, campaign-scoped group
code, ten criteria, and an optional closing time. It loads
`FIREBASE_ADMIN_CREDENTIALS` from `.env.local` through the same helper as the
admin and migration scripts:

```bash
npm run firebase:seed -- --campaign-id icpep-2026-evaluation \
  --committee-id icpep-2026 \
  --join-code <private-random-code> \
  --ends-at 2026-08-19T23:59:00+08:00
```

The seed always creates a draft. It does not accept `--starts-at`: opening is a
deliberate action because that action freezes the final roster. A code is a free
Teams-like join key, not a password. Keep group member documents PII-free
(`displayName`, `position`, `active`, `joinedAt`, `joinedByCodeId`). Do not
publish a real code in docs, screenshots, fixtures, or commit history.

Operator scripts may instead use Application Default Credentials. ADC supplies
authentication but still needs the Firestore resource project. The shared
helper resolves it from `FIREBASE_PROJECT_ID`, Google project variables,
`NEXT_PUBLIC_FIREBASE_PROJECT_ID`, or `.firebaserc`'s default project, and fails
with a clear setup error if none is available.

Before open, confirm the live group roster in the admin/member UI. The state
route `POST /api/campaigns/[campaignId]/state` with `{state:"open"}` copies
active members to campaign targets and writes `rosterFrozenAt`,
`rosterCommitteeId`, and `rosterVersion`. Draft/scheduled UI must explain this
freeze. Pause preserves the frozen snapshot and blocks new score writes.

## 5. API smoke checks

All requests use `Authorization: Bearer <Firebase ID token>`:

```text
POST /api/groups/join
{ "displayName": "Jamie Dela Cruz", "joinCode": "<shared code>" }

POST /api/campaigns/<campaignId>/state
{ "state": "open" }

POST /api/ballots/submit
{ "campaignId": "...", "committeeId": "...", "rubricVersion": 1,
  "reviewAcknowledged": true, "answers": { ... } }

GET /api/campaigns/<campaignId>/results
```

The submit route validates complete frozen target×criterion coverage, integer
1–10 values, open state, group eligibility, and deterministic idempotency. The
results route suppresses cohorts below `k=5` before returning data.

## 6. Local modes and quotas

Local fixtures are deterministic and non-persistent and must never be treated as
production data. Do not enter real PII without a configured Firebase project.
Production uses Spark Firestore/Auth and Vercel Hobby route quotas. Monitor
reads/writes, route duration, and Vercel request limits. If the product outgrows
those limits, stop and request an explicit billing/hosting decision; do not
silently enable a paid Firebase plan.

## 7. Release checklist

- [ ] Google is enabled; Email/Password and anonymous are disabled.
- [ ] Authorized domains and Vercel Google flag are correct.
- [ ] Spark billing remains disabled/no account; no Functions deployment exists.
- [ ] `FIREBASE_ADMIN_CREDENTIALS` is server-only and rotated by the owner.
- [ ] Group code is active, campaign-scoped, and shared as a `/#join=CODE`
  fragment link (with manual entry available).
- [ ] Live roster is reviewed before opening; open records freeze metadata.
- [ ] Rules reject unauthorized profile/group/ballot reads and writes.
- [ ] Route smoke checks pass with a real Firebase ID token.
- [ ] Aggregate threshold `k=5` submitted ballots and no identifying fields are verified.
- [ ] Vercel Hobby quota owner and rollback contact are recorded.
