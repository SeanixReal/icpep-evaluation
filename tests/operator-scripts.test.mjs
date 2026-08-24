import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);

async function source(path) {
  return readFile(new URL(path, root), "utf8");
}

test("every operator entry point uses the shared Admin SDK credential helper", async () => {
  for (const path of [
    "scripts/migrate-memberships.mjs",
    "scripts/seed-campaign.mjs",
    "scripts/set-admin.mjs",
  ]) {
    const text = await source(path);
    assert.match(text, /import \{ initAdmin \} from "\.\/lib\/admin-credential\.mjs"/);
    assert.match(text, /initAdmin\(\)/);
  }

  const seed = await source("scripts/seed-campaign.mjs");
  assert.doesNotMatch(seed, /applicationDefault|initializeApp|getApps/);
});

test("the shared credential helper pairs Application Default Credentials with an explicit project", async () => {
  const helper = await source("scripts/lib/admin-credential.mjs");
  assert.match(helper, /credential: applicationDefault\(\)/);
  assert.match(helper, /projects\?\.default/);
  assert.match(helper, /if \(!projectId\)/);
  assert.match(helper, /Application Default Credentials require a Firebase project ID/);
});

test("opening a campaign clears the override and preserves the closing deadline", async () => {
  const route = await source("app/api/campaigns/[campaignId]/state/route.ts");
  const rules = await source("firestore.rules");
  const client = await source("lib/firebase.ts");
  assert.match(route, /needsFreeze && \(!rosterConfirmed \|\| !rosterMemberIds\)/);
  assert.match(route, /rosterConfirmedByRole: isAdmin\(token\) \? "admin" : "leader"/);
  assert.match(route, /rosterConfirmedAt: FieldValue\.serverTimestamp\(\)/);
  assert.match(client, /rosterMemberIds: \[\.\.\.options\.rosterMemberIds\]/);
  assert.match(route, /manualOverride: state === "open" \? null : state/);
  assert.match(route, /startsAt: FieldValue\.delete\(\)/);
  assert.match(route, /committeeSnapshot\.data\(\)\?\.campaignId !== campaignId/);
  assert.match(rules, /get\('eventId', null\) == resource\.data\.get\('eventId', null\)/);
  assert.match(rules, /campaignEnd == null \|\| request\.time < campaignEnd/);
  assert.doesNotMatch(rules, /override == 'open' \|\| campaignEnd == null/);
});

test("ownership tallies are backfilled without lowering a concurrent count", async () => {
  const migration = await source("scripts/migrate-memberships.mjs");
  assert.match(migration, /committee\.data\(\)\?\.ownerUid/);
  assert.match(migration, /groupOwners\/\$\{ownerUid\}/);
  assert.match(migration, /db\.runTransaction/);
  assert.match(migration, /existing\.data\(\)\?\.count[\s\S]*>= count/);
});

test("group creation seeds a missing tally from authoritative groups", async () => {
  const route = await source("app/api/groups/route.ts");
  assert.match(route, /transaction\.get\(db\.collection\("committees"\)/);
  assert.match(route, /\.where\("ownerUid", "==", token\.uid\)/);
  assert.match(route, /count: ownedCount \+ 1/);
});

test("seeded evaluations wait for an explicit roster-freezing open action", async () => {
  const seed = await source("scripts/seed-campaign.mjs");
  assert.match(seed, /--starts-at is no longer supported/);
  assert.match(seed, /status: "draft"/);
  assert.match(seed, /committees\/\$\{committeeId\}`\), \{[\s\S]*campaignId,/);
  assert.doesNotMatch(seed, /status:\s*"scheduled"|status\s*=\s*startsAt/);
});

test("events isolate reusable group campaigns and deduplicate officer ballots by UID", async () => {
  const selection = await source("app/api/groups/[groupId]/events/[eventId]/route.ts");
  const results = await source("app/api/events/[eventId]/results/route.ts");
  const state = await source("app/api/campaigns/[campaignId]/state/route.ts");
  const redo = await source("lib/server/redo.ts");
  // One campaign per event per group still, but a redo makes a second run of
  // the same pair, so selecting an event resolves to the run at the end of the
  // supersede chain rather than to the archived one the chain starts from.
  assert.match(selection, /await latestRunId\(db, eventId, groupId\)/);
  assert.match(redo, /let id = eventCampaignId\(eventId, groupId\)/);
  assert.match(redo, /if \(!safeId\(next\)\) return id/);
  assert.match(selection, /criterionIds\.length === 0/);
  assert.match(results, /if \(!unique\.has\(candidate\.uid\)\) unique\.set\(candidate\.uid, candidate\)/);
  // A superseded run keeps its ballots, so the event has to leave them out
  // itself: counted, they would win the earliest-submission tie-break above
  // and put a redone group's own members on the list twice.
  assert.match(results, /!safeId\(snapshot\.data\(\)\?\.supersededBy\)/);
  assert.match(results, /overallMean/);
  assert.match(results, /minimumRespondents/);
  assert.match(results, /const criterionSuppressed = scores\.length < minimumRespondents/);
  assert.match(results, /respondentCount: criterionSuppressed \? null : scores\.length/);
  assert.match(state, /Select an event before opening this evaluation/);
  assert.match(state, /positionTitle/);
  assert.match(selection, /codeCampaignId/);
  // The event's own deadline is the club-wide one, so a new campaign takes it
  // over whatever the group's previous campaign was carrying; that older
  // deadline is only the fallback for an event that sets none.
  assert.match(selection, /const eventEndsAt = timestampMillis\(event\.endsAt\)/);
  assert.match(selection, /const sourceEndsAt = eventEndsAt \?\? timestampMillis\(rubricSource\.endsAt\)/);
  assert.match(selection, /sourceEndsAt !== null && sourceEndsAt > Date\.now\(\)/);
});

test("a self-made group cannot walk into a chapter event", async () => {
  const create = await source("app/api/groups/route.ts");
  const selection = await source("app/api/groups/[groupId]/events/[eventId]/route.ts");
  const results = await source("app/api/events/[eventId]/results/route.ts");
  const evaluate = await source("app/components/evaluate.tsx");

  // Creating stays open: a committee should not wait on an administrator to
  // organise itself, and the only limit is a cap against junk.
  assert.match(create, /const MAX_GROUPS_PER_LEADER = \d+/);
  assert.doesNotMatch(create, /requireAdminClaim\(token\)/);

  // Joining an event does. An event is chapter-wide and its results pool
  // every group attached to it, so a group that could attach itself could put
  // an invented roster into the real event's results.
  //
  // The check is on the group, not the caller: a leader still picks the event,
  // once somebody has said the committee is real. One judgement per group
  // rather than one per event.
  assert.match(selection, /requireAdminOrGroupOwner\(token, group\.ownerUid\)/);
  assert.match(selection, /group\.verified !== true/);

  // Verifying is an administrator's, and a group made from the console is
  // verified by the making of it.
  const verify = await source("app/api/groups/[groupId]/verify/route.ts");
  assert.match(verify, /requireAdminClaim\(token\)/);
  assert.match(create, /verified: admin/);

  // Officer averages were never the exposure: one account contributes one
  // ballot per event however many groups it belongs to.
  assert.match(results, /if \(!unique\.has\(candidate\.uid\)\) unique\.set\(candidate\.uid, candidate\)/);

  // And a leader is told what is missing rather than handed a control that
  // fails: a selector that 403s teaches somebody the app is broken.
  assert.match(evaluate, /verified = false/);
  assert.match(evaluate, /hasn&apos;t been verified yet/);
});

test("the event deadline is admin-set and reaches every group running it", async () => {
  const event = await source("app/api/events/[eventId]/route.ts");
  const create = await source("app/api/events/route.ts");
  const submit = await source("app/api/ballots/submit/route.ts");
  const state = await source("app/api/campaigns/[campaignId]/state/route.ts");
  const eventResults = await source("app/api/events/[eventId]/results/route.ts");
  const rules = await source("firestore.rules");
  // Only an administrator sets it: it is one deadline for the whole chapter,
  // not something each group's leader can give itself more of.
  assert.match(event, /requireAdminClaim\(token\)/);
  assert.match(create, /requireAdminClaim\(token\)/);
  // A deadline already past would close every group the moment it was set.
  assert.match(event, /endsAt\.toMillis\(\) <= Date\.now\(\)/);
  assert.match(create, /endsAt\.toMillis\(\) <= Date\.now\(\)/);
  // Campaigns copied the deadline at selection, so a change has to reach them.
  assert.match(event, /if \(title \|\| wantsDeadline\)/);
  assert.match(event, /db\.bulkWriter\(\)/);
  assert.match(event, /endsAt: endsAt \?\? FieldValue\.delete\(\)/);
  // An archived campaign is a finished record; the clock no longer applies.
  assert.match(event, /status === "archived"\) continue/);
  // The event remains authoritative if that campaign fan-out is ever partial:
  // final submission, reopening, client draft writes, and the chase export all
  // consult the event deadline rather than trusting only the copied value.
  assert.match(submit, /transaction\.get\(db\.doc\(`events\/\$\{campaign\.eventId\}`\)\)/);
  assert.match(submit, /now\.getTime\(\) >= eventEndsAt/);
  assert.match(state, /transaction\.get\(db\.doc\(`events\/\$\{campaign\.eventId\}`\)\)/);
  assert.match(state, /Date\.now\(\) >= eventEndsAt/);
  assert.match(rules, /function eventDeadlineAllows\(campaignId\)/);
  assert.match(rules, /eventDeadlineAllows\(campaignId\)/);
  assert.match(eventResults, /endsAt: eventEndsAt/);
  assert.match(eventResults, /campaignAcceptsAnswers = effectiveState === "open"/);
});

test("rename routes update reusable records without rewriting frozen targets", async () => {
  const profile = await source("app/api/profile/route.ts");
  const group = await source("app/api/groups/[groupId]/route.ts");
  assert.match(profile, /users\/\$\{token\.uid\}/);
  assert.match(profile, /committees\/\$\{groupId\}\/members\/\$\{token\.uid\}/);
  assert.match(profile, /offset \+= 400/);
  assert.match(profile, /db\.bulkWriter\(\)/);
  assert.ok(profile.indexOf("db.bulkWriter()") > profile.indexOf("db.runTransaction"));
  assert.doesNotMatch(profile, /campaigns\//);
  assert.match(group, /requireAdminOrGroupOwner/);
  assert.match(group, /groupName: name/);
  assert.match(group, /db\.bulkWriter\(\)/);
  assert.ok(group.indexOf("db.bulkWriter()") > group.indexOf("db.runTransaction"));
  assert.doesNotMatch(group, /targets/);
});

test("PostHog is limited to explicit privacy-safe lifecycle events", async () => {
  const instrumentation = await source("instrumentation-client.ts");
  const analytics = await source("lib/analytics.ts");
  assert.match(instrumentation, /autocapture: false/);
  assert.match(instrumentation, /capture_pageview: false/);
  // Session replay is on by the project owner's decision. Masking is what
  // keeps a recording to layout and navigation rather than the names and
  // scores on screen, so it is asserted alongside, not instead.
  assert.match(instrumentation, /disable_session_recording: false/);
  assert.match(instrumentation, /mask_all_text: true/);
  assert.match(instrumentation, /mask_all_element_attributes: true/);
  assert.match(instrumentation, /maskAllInputs: true/);
  assert.match(instrumentation, /maskTextSelector: "\*"/);
  assert.match(instrumentation, /before_send/);
  assert.match(instrumentation, /stripLocationProperties/);
  assert.match(analytics, /posthog\.identify\(uid\)/);
  assert.match(analytics, /posthog\.capture\(event\)/);
  assert.doesNotMatch(analytics, /posthog\.capture\(event,\s*\{/);
  assert.doesNotMatch(analytics, /posthog\.identify\(uid,/);
});

test("PR review invariants remain enforced across invites, lifecycle, identity, and responsive UI", async () => {
  const page = await source("app/page.tsx");
  const invite = await source("app/api/groups/[groupId]/invite/route.ts");
  const state = await source("app/api/campaigns/[campaignId]/state/route.ts");
  const profile = await source("app/api/profile/route.ts");
  const globals = await source("app/api/global-targets/route.ts");
  const admin = await source("app/components/admin.tsx");
  const evaluate = await source("app/components/evaluate.tsx");

  assert.match(page, /addEventListener\("hashchange", handleInviteHash\)/);
  assert.match(page, /joinCode=\{leaderInvite\?\.joinCode \?\? null\}/);
  assert.match(invite, /isActiveJoinCode/);
  assert.match(state, /campaign\.status === "closed" \|\| campaign\.manualOverride === "closed"/);
  assert.match(state, /Date\.now\(\) >= endsAt/);
  assert.match(state, /const hasLinkedUid/);
  assert.match(profile, /validateOnboarding/);
  assert.match(globals, /\^\(\?:\(\?:icpep\|chapter\)/);
  assert.match(admin, /<GroupManagerDialog\s+key=\{managingGroup\.id\}/);
  assert.match(evaluate, /role="radiogroup"/);
});

test("event reuse binds roster confirmation and preserves scalable historical eligibility", async () => {
  const page = await source("app/page.tsx");
  const state = await source("app/api/campaigns/[campaignId]/state/route.ts");
  const selection = await source("app/api/groups/[groupId]/events/[eventId]/route.ts");
  const joining = await source("app/api/groups/join/route.ts");
  const results = await source("app/api/campaigns/[campaignId]/results/route.ts");
  const rules = await source("firestore.rules");
  const admin = await source("app/components/admin.tsx");

  assert.match(page, /key=\{inviteCode \|\| "manual"\}/);
  // The group document decides which event is running. A member holding a
  // membership from before their leader moved on would otherwise be shown
  // the previous evaluation and told it is closed.
  assert.match(page, /const campaignId = typeof group\?\.campaignId === "string" && group\.campaignId/);
  assert.match(page, /loadCampaignWorkspace\(campaignId\)/);
  assert.match(state, /frozenMemberIds[\s\S]*confirmedMemberIds/);
  // Placeholders are scored but cannot vote, so they are not counted
  // among the people the progress figure is waiting for.
  assert.match(state, /eligibleVoterCount: members\.filter\(\(member\) => !member\.placeholder\)\.length/);
  assert.match(state, /legacyNameMatches\.length === 1 \? legacyNameMatches\[0\] : undefined/);
  assert.doesNotMatch(state, /memberByName\.get/);
  assert.match(selection, /status === "archived"/);
  assert.match(selection, /db\.bulkWriter\(\)/);
  assert.match(joining, /safeId\(committee\.campaignId\)/);
  assert.doesNotMatch(results, /membership\.campaignId === campaignId/);
  assert.match(results, /campaign\.eligibleVoterCount/);
  assert.doesNotMatch(rules, /data\.campaignId == campaignId/);
  assert.match(admin, /isJoinCodeUsable\(code\)/);
});

test("the people directory exposes access, never participation", async () => {
  const users = await source("app/api/users/route.ts");
  const types = await source("lib/types.ts");
  const admin = await source("app/components/admin.tsx");

  assert.match(users, /requireAdminClaim\(token\)/);
  // The directory must never grow a per-person ballot column. Check the code
  // rather than the prose, which explains exactly this omission.
  const code = users.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  assert.doesNotMatch(code, /ballots|drafts|submittedAt|touchedScoreKeys/);
  const record = /export interface AdminUserRecord \{[\s\S]*?\n\}/.exec(types)?.[0] ?? "";
  assert.ok(record.length > 0);
  assert.doesNotMatch(record.replace(/\/\*[\s\S]*?\*\//g, ""), /submitted|ballot|score/i);
  assert.match(users, /collectionGroup\("memberships"\)/);
  // Membership is proven by the document's own path, not a stored field.
  assert.match(users, /userRef\.parent\.id !== "users"/);
  assert.doesNotMatch(admin, /Submitted<\/th>[\s\S]{0,200}user\./);
  // Removed memberships already have a restore surface in Archive. The live
  // directory shows only active groups instead of repeating history as chips.
  assert.match(admin, /const activeGroups = user\.groups\.filter\(\(group\) => group\.active\)/);
  assert.match(admin, /No active groups/);
  assert.doesNotMatch(admin, /group\.active \? "" : " · removed"/);
});

test("admin claim and membership changes keep an operator and a leader in place", async () => {
  const claim = await source("app/api/users/[uid]/route.ts");
  const membership = await source("app/api/users/[uid]/memberships/[groupId]/route.ts");

  assert.match(claim, /uid === token\.uid && !body\.admin/);
  assert.match(claim, /You cannot remove your own administrator access/);
  // A stale ID token would keep console access after a revoke.
  assert.match(claim, /revokeRefreshTokens\(uid\)/);

  assert.match(membership, /requireAdminOrGroupOwner\(token, groupSnapshot\.data\(\)\?\.ownerUid\)/);
  assert.match(membership, /ownerUid === uid/);
  assert.match(membership, /leader cannot be removed from their own group/);
  // Rules read both halves; leaving one behind half-removes the account.
  assert.match(membership, /transaction\.update\(membershipRef/);
  assert.match(membership, /transaction\.update\(rosterRef/);
});

test("club-wide links require a verified Google account and stay one-to-one", async () => {
  const link = await source("app/api/global-targets/[targetId]/route.ts");
  const create = await source("app/api/global-targets/route.ts");
  const links = await source("lib/server/officer-links.ts");

  assert.match(link, /requireAdminClaim\(token\)/);
  assert.match(create, /requireAdminClaim\(token\)/);
  // An account that exists must still be a verified Google sign-in. One that
  // does not exist yet is a pending link, which is a different thing.
  assert.match(links, /providerId === "google\.com"/);
  assert.match(links, /user\.emailVerified/);
  assert.match(link, /providerId === "google\.com"/);

  // Two officer records pointing at one account would both claim its roster
  // row, so uniqueness covers the resolved UID and the pending address alike:
  // one address given to two records resolves onto one person later.
  assert.match(links, /where\("linkedEmail", "==", email\)/);
  assert.match(links, /where\("linkedUid", "==", uid\)/);
  assert.match(links, /snapshot\.id !== exceptTargetId/);
  assert.match(link, /FieldValue\.delete\(\)/);

  // A pending link resolves itself at first contact, from a Firebase-verified
  // address rather than one somebody typed, and never blocks onboarding.
  assert.match(links, /export async function reconcilePendingOfficerLink/);
  assert.match(links, /typeof linkedUid !== "string" \|\| linkedUid\.length === 0/);
  const profile = await source("app/api/profile/route.ts");
  const join = await source("app/api/groups/join/route.ts");
  for (const entry of [profile, join]) {
    assert.match(entry, /reconcilePendingOfficerLink\(/);
    assert.match(entry, /requireGoogleIdentity\(token\)/);
  }
  // The address stays on the officer record and never reaches a roster copy.
  assert.doesNotMatch(links, /committees\//);
});

test("the join code can be closed to new joins by its leader", async () => {
  const invite = await source("app/api/groups/[groupId]/invite/route.ts");
  const evaluate = await source("app/components/evaluate.tsx");

  assert.match(invite, /export async function PATCH/);
  assert.match(invite, /requireAdminOrGroupOwner\(token, groupSnapshot\.data\(\)\?\.ownerUid\)/);
  // Pausing has to close every way in, not only the newest code.
  assert.match(invite, /for \(const code of codeSnapshot\.docs\)/);
  // A paused code is still returned so the leader can reopen it.
  assert.match(invite, /joinCode: paused\.id, active: false/);
  assert.match(evaluate, /Stop new joins/);
  assert.match(evaluate, /Reopen joining/);
});

test("phone navigation reaches every section without the drawer", async () => {
  const shell = await source("app/components/shell.tsx");
  const css = await source("app/globals.css");
  const page = await source("app/page.tsx");

  // .app is a two-column grid. A third grid child claims the content cell and
  // pushes .main onto row two, so the bar lives inside the content column and
  // survives its display:none rule going missing.
  assert.match(page, /<\/main>[\s\S]{0,400}<BottomNav/);
  assert.doesNotMatch(page, /<BottomNav[\s\S]*?<div className="main">/);

  assert.match(shell, /export function BottomNav/);
  assert.match(shell, /label: "Groups"/);
  assert.match(shell, /canAdmin \? \[\{ id: "admin"/);
  assert.match(shell, /label: "Menu"/);
  // Scoring is reached by opening a group, so Groups stays lit while scoring.
  assert.match(shell, /active: view === "dashboard" \|\| view === "group"/);
  assert.match(shell, /aria-current=\{tab\.active \? "page" : undefined\}/);
  // The bar floats over the page, so the last panel needs room to clear it.
  // Asserted as a relationship rather than a number: the reservation has to
  // stay ahead of the bar's own height plus the gap it sits in, so slimming
  // the bar is free but shrinking the reservation past it is not.
  const reserved = Number(css.match(/padding-block: 20px calc\((\d+)px \+ env\(safe-area-inset-bottom\)\)/)?.[1]);
  const barItem = Number(css.match(/\.bottom-nav-item \{[^}]*min-height: (\d+)px/s)?.[1]);
  const barPad = Number(css.match(/\.bottom-nav \{[^}]*padding: (\d+)px/s)?.[1]);
  const barBottom = Number(css.match(/bottom: calc\((\d+)px \+ env\(safe-area-inset-bottom\)\)/)?.[1]);
  assert.ok(reserved && barItem && barPad && barBottom, "bar geometry should be readable from the stylesheet");
  assert.ok(reserved >= barItem + barPad * 2 + barBottom,
    `the page reserves ${reserved}px but the bar needs ${barItem + barPad * 2 + barBottom}px to clear`);
  assert.match(css, /\.bottom-nav \{ display: none; \}/);
});

test("moving the default score never invalidates a draft already in flight", async () => {
  const evaluation = await source("lib/evaluation.ts");
  const client = await source("lib/firebase.ts");
  const submit = await source("app/api/ballots/submit/route.ts");
  const rules = await source("firestore.rules");

  assert.match(evaluation, /export const DEFAULT_SCORE = DEFAULT_SCALE_TOP/);
  // The policy string is derived, so the stored baseline can never disagree
  // with the value the client actually writes into a new draft.
  assert.match(evaluation, /export const DEFAULT_SCORE_POLICY = `explicit-score-\$\{DEFAULT_SCORE\}`/);
  assert.match(client, /payload\.defaultInitializationPolicy = NO_DEFAULT_SCORE_POLICY/);

  // A draft started on the old top-of-scale default must still submit, in the
  // route and in Rules alike, or in-flight work is silently destroyed.
  assert.match(evaluation, /LEGACY_DEFAULT_SCORE_POLICIES = \["explicit-score-7", "explicit-score-8", "explicit-score-10"\]/);
  assert.match(submit, /ACCEPTED_DEFAULT_SCORE_POLICIES\.includes\(draft\.defaultInitializationPolicy\)/);
  assert.match(rules, /defaultInitializationPolicy in \['no-default', 'explicit-score-5', 'explicit-score-8', 'explicit-score-7', 'explicit-score-10'\]/);
});


test("the people directory is built from Auth, not from who finished joining", async () => {
  const users = await source("app/api/users/route.ts");
  const admin = await source("app/components/admin.tsx");

  // A profile document is only written at join time, so listing profiles
  // hides everyone who signed in and stopped there.
  assert.match(users, /listUsers\(AUTH_PAGE_SIZE, pageToken\)/);
  assert.match(users, /\[\.\.\.new Set\(\[\.\.\.authById\.keys\(\), \.\.\.profileById\.keys\(\)\]\)\]/);
  // Falling back to profiles keeps the directory populated when Auth is
  // unreadable, instead of returning an empty list that reads as "nobody".
  assert.match(users, /accessUnavailable\s*\?\s*\[\.\.\.profileById\.keys\(\)\]/);
  assert.match(users, /onboarded: profileById\.has\(uid\)/);
  assert.match(admin, /Not joined/);
});

test("archiving a group deactivates it and never deletes its results", async () => {
  const archive = await source("app/api/groups/[groupId]/archive/route.ts");
  assert.match(archive, /requireAdminClaim\(token\)/);
  assert.match(archive, /groupRef\.update\(\{ active, updatedAt/);
  // Deleting would orphan campaigns whose results are still readable.
  assert.doesNotMatch(archive, /\.delete\(\)/);
  // A group nobody can score is not a group anybody should still be joining.
  assert.match(archive, /where\("committeeId", "==", groupId\)/);
});

test("the avatar keeps its own layout inside the sidebar user block", async () => {
  const css = await source("app/globals.css");
  // `.rail-user span` is one class plus one element, which outranks `.avatar`
  // and forced the initials block-level, quietly disabling their centring.
  assert.doesNotMatch(css, /^\.rail-user span \{/m);
  assert.match(css, /\.rail-user div span \{[\s\S]*?display: block/);
  assert.match(css, /\.avatar \{[\s\S]*?display: grid; place-items: center/);
});

test("naming yourself is its own required step, not a side effect of joining", async () => {
  const profile = await source("app/api/profile/route.ts");
  const page = await source("app/page.tsx");
  const access = await source("app/components/access.tsx");

  // The route used to refuse until a group existed, which made "who are you"
  // depend on "which group are you in".
  assert.doesNotMatch(profile, /Finish joining or creating a group before renaming/);
  assert.match(profile, /created = !profileSnapshot\.exists/);
  assert.match(profile, /transaction\.set\(profileRef, \{[\s\S]*?role: "member"/);
  // A brand-new profile has no roster copies to fan out to.
  assert.match(profile, /if \(created\) return NextResponse\.json/);

  // The app does not open without a name.
  assert.match(page, /if \(!hasProfile\) \{[\s\S]*?<NameYourselfView/);
  assert.match(access, /export function NameYourselfView/);
  assert.match(access, /required\s*\n\s*minLength=\{3\}/);
});

test("scoring is a choice you pick, on the scale its own rubric defines", async () => {
  const evaluate = await source("app/components/evaluate.tsx");
  const css = await source("app/globals.css");

  // One control on every device: no desktop-only branch rendering something
  // different from what touch users are given.
  assert.doesNotMatch(evaluate, /finePointer/);
  // The swipeable track is gone. Ten numbers on a rail, three of them
  // visible, cost a gesture per criterion; five options side by side are read
  // at a glance and taken with one tap.
  assert.doesNotMatch(evaluate, /score-scroller/);
  assert.doesNotMatch(css, /score-scroller/);
  assert.match(evaluate, /role="radiogroup"/);
  assert.match(evaluate, /aria-checked=\{selected\}/);
  // A radio group is one tab stop, and the arrows move within it.
  assert.match(evaluate, /tabIndex=\{selected \|\| \(value == null && score === 1\) \? 0 : -1\}/);
  // The scale belongs to the criterion, so a campaign frozen on 1-10 keeps
  // offering ten while a new one offers five.
  assert.match(evaluate, /max=\{criterion\.max\}/);
  assert.match(css, /\.score-choice-option\[aria-checked="true"\]/);
});

test("a leader runs their own roster without an administrator", async () => {
  const membership = await source("app/api/users/[uid]/memberships/[groupId]/route.ts");
  const leader = await source("app/api/groups/[groupId]/leader/route.ts");
  const evaluate = await source("app/components/evaluate.tsx");

  // The leader owns their group's roster; an admin still owns every group.
  assert.match(membership, /requireAdminOrGroupOwner\(token, groupSnapshot\.data\(\)\?\.ownerUid\)/);
  assert.doesNotMatch(membership, /requireAdminClaim/);
  // Neither role may remove the leader, or nobody can open or close the group.
  assert.match(membership, /leader cannot be removed from their own group/);

  assert.match(leader, /requireAdminOrGroupOwner\(token, group\.ownerUid\)/);
  // Handing the group to a non-member leaves nobody on the roster able to run it.
  assert.match(leader, /Choose someone who has joined this group/);
  // ownerUid is authority and role is the dashboard hint; they move together.
  assert.match(leader, /transaction\.update\(groupRef, \{ ownerUid: nextOwnerUid/);
  assert.match(leader, /role: "leader"/);
  assert.match(leader, /role: "member"/);

  assert.match(evaluate, /Make leader/);
  // Leadership and position are different fields; the leader is not "Member".
  assert.match(evaluate, /member\.uid !== ownerUid \|\| member\.position !== "member"/);
});

test("opening asks for an event before it asks about the roster", async () => {
  const evaluate = await source("app/components/evaluate.tsx");
  // The server refuses anyway; asking here means the answer arrives before the
  // roster is confirmed rather than after.
  assert.match(evaluate, /if \(control\.next === "open" && !\(selectedEvent \|\| currentEventId\)\)/);
  assert.match(evaluate, /setNeedsEvent\(true\);\s*\n\s*return;/);
  assert.match(evaluate, /Choose an evaluation event and press Use event before opening/);
});

test("an archived group leaves its members' dashboards", async () => {
  const client = await source("lib/firebase.ts");
  const archive = await source("app/api/groups/[groupId]/archive/route.ts");

  // Rules already refuse an archived group's reads and writes, so leaving it
  // listed only offers a door that opens onto an error.
  assert.match(client, /\.filter\(\(\{ group \}\) => group\?\.active !== false\)/);
  // Positively inactive only: a failed read must not empty someone's list.
  assert.doesNotMatch(client, /group\?\.active === true/);
  // Archiving is still deactivation, so the group and its results survive.
  assert.match(archive, /groupRef\.update\(\{ active, updatedAt/);
});

test("club-wide people lead the frozen roster", async () => {
  const state = await source("app/api/campaigns/[campaignId]/state/route.ts");
  // Officers are scored by every group, so they head the sheet. A member who
  // also holds an officer seat keeps their merged row and travels with them.
  assert.match(state, /\.\.\.memberTargets\.filter\(isOfficer\),\s*\n\s*\.\.\.unlinkedOfficers,\s*\n\s*\.\.\.memberTargets\.filter\(\(target\) => !isOfficer\(target\)\)/);
});

test("results have a three-respondent privacy floor", async () => {
  const domain = await source("lib/server/domain.ts");
  const eventResults = await source("app/api/events/[eventId]/results/route.ts");
  const selection = await source("app/api/groups/[groupId]/events/[eventId]/route.ts");

  assert.match(domain, /Math\.max\(MIN_RESULT_RESPONDENTS/);
  assert.match(eventResults, /Math\.max\(3, \.\.\.campaignSnapshot\.docs/);
  assert.match(selection, /minRespondents: Math\.max\(3,/);
});

test("members can see which event they are scoring", async () => {
  const page = await source("app/page.tsx");
  // Still named, and named honestly: before an event is chosen the campaign
  // carries the group's own name, which is not an event anybody is scoring.
  assert.match(page, /<span>Event <strong>\{campaign\.eventId \? campaign\.title : "None selected yet"\}<\/strong><\/span>/);
  const history = await source("app/components/evaluate.tsx");
  assert.match(history, /\{entry\.eventId \? entry\.title : "No event selected yet"\}/);
});

test("an in-app browser is warned by a failure, not by a prediction", async () => {
  const access = await source("app/components/access.tsx");
  const page = await source("app/page.tsx");

  // Messenger and friends can partition the storage Google sign-in needs,
  // which surfaces as "missing initial state". That block was never
  // universal, so announcing it up front turned people away from a sign-in
  // that would have worked.
  // Where it does fail, it fails on Google's own handler page, so nothing
  // this app renders afterwards is ever seen: the warning has to arrive
  // before the attempt.
  assert.match(access, /usually blocks Google sign-in/);
  assert.match(access, /Copy link/);
  // Only where it actually breaks. Messenger on Android partitions the
  // storage Google needs; the same app on iOS completes sign-in, and warning
  // both tells half of them their sign-in is broken while it is working.
  assert.match(access, /IN_APP_AGENTS\.test\(navigator\.userAgent\) && \/Android\/i\.test\(navigator\.userAgent\)/);
  // The attempt is still offered: these browsers do sometimes get through.
  assert.doesNotMatch(access, /disabled=\{busy \|\| blocked\}/);
  assert.match(page, /missing initial state/);
  assert.match(page, /This browser blocked Google sign-in/);
  assert.match(access, /Open in browser/);
  // Client-only fact, so the server snapshot is false rather than a mismatch.
  assert.match(access, /useSyncExternalStore\(subscribeNothing, isInAppBrowser, \(\) => false\)/);
});

test("the app explains unattributable responses and enforces the promise", async () => {
  const evaluate = await source("app/components/evaluate.tsx");
  const admin = await source("app/components/admin.tsx");

  assert.match(evaluate, /responses are never linked to your name/i);
  assert.match(evaluate, /at least 3 people submit/i);
  assert.match(admin, /Responses are never linked to names/);
});

test("submitting keeps a member inside their group, with their own event history", async () => {
  const page = await source("app/page.tsx");
  const evaluate = await source("app/components/evaluate.tsx");
  const route = await source("app/api/groups/[groupId]/history/route.ts");
  const client = await source("lib/firebase.ts");

  // The done state is a panel inside the group page. It used to replace the
  // whole page, so a member who submitted lost the roster, the event, and any
  // way back into the group they belong to.
  assert.match(page, /groupView === "done" \? \(\s*<>\s*<DonePanel/);
  assert.match(evaluate, /export function DonePanel\(\) \{/);
  assert.match(page, /<EvaluationHistoryPanel/);
  assert.match(page, /void loadHistory\(groupId, current\)/);

  // A reusable group points at one campaign at a time, so the member's own
  // past has to be read across every campaign the group has run.
  assert.match(route, /where\("eligibleCommitteeIds", "array-contains", groupId\)/);
  assert.match(route, /drafts\/\$\{token\.uid\}/);
  // Participation stays self-only: no other member's draft is ever read here.
  assert.doesNotMatch(route, /collection\(`campaigns\/\$\{[^}]+\}\/drafts`\)/);
  assert.match(route, /Only this group's members can see their evaluation history/);
  assert.match(client, /\/history`/);
});

test("an administrator who is also a member cannot answer an evaluation twice", async () => {
  const client = await source("lib/firebase.ts");
  const page = await source("app/page.tsx");
  const route = await source("app/api/ballots/submit/route.ts");

  // The workspace used to skip the draft read for anyone holding the admin
  // claim, so a leader who is also an administrator came back to a submitted
  // evaluation reading as not started and was put back on the score sheet.
  assert.doesNotMatch(client, /await isAdminClaim\(user\)\s*\n?\s*\? null/);
  // Still read for everybody, still the caller's own document, and still
  // degrading to null rather than failing the workspace. It now rides in the
  // rubric's round-trip instead of waiting behind it, which is a change of
  // timing only.
  assert.match(client, /getDoc\(\s*\n?\s*doc\(db, firebasePaths\.campaigns, campaignId, firebasePaths\.drafts, deterministicBallotId\(user\.uid\)\),\s*\n?\s*\)\.catch\(\(\) => null\)/);
  assert.match(client, /const \[targetSnapshot, criterionSnapshot, draftSnapshot\] = await Promise\.all\(\[/);

  // The ballot is deterministic by UID and the route never overwrites one, so
  // a duplicate says so instead of showing a confirmation for scores that
  // were discarded.
  assert.match(route, /if \(ballotSnapshot\.exists\) return \{ alreadySubmitted: true as const \}/);
  assert.match(client, /alreadySubmitted: result\?\.alreadySubmitted === true/);
  assert.match(page, /these scores were not recorded/);
});

test("the phone bar is anchored to a real safe area, not one the page never asked for", async () => {
  const layout = await source("app/layout.tsx");
  const css = await source("app/globals.css");

  // env(safe-area-inset-*) resolves to zero unless the viewport opts in, so
  // the bar sat under the home indicator on the phones that have one.
  assert.match(css, /env\(safe-area-inset-bottom\)/);
  assert.match(layout, /viewportFit: "cover"/);
  // The default resizes only the visual viewport, which leaves a fixed bar
  // pinned to a bottom the person can no longer see once the keyboard opens.
  assert.match(layout, /interactiveWidget: "resizes-content"/);
  // Covering the notch means the sides need the larger of design and cutout.
  assert.match(css, /max\(16px, env\(safe-area-inset-left\)\)/);
  assert.match(css, /max\(12px, env\(safe-area-inset-left\)\)/);
});

test("a leader answering their own evaluation is not handed the group controls", async () => {
  const page = await source("app/page.tsx");

  // Open/pause/close, the invite code, and roster changes used to sit directly
  // above the score sheet. A leader scoring their own group is answering as a
  // member, so the sheet is all they get until they ask for the rest.
  assert.match(page, /showLeaderPanel = leadsActiveGroup && \(groupView !== "score" \|\| managing\)/);
  assert.match(page, /\{showLeaderPanel \? \(\s*<LeaderPanel/);
  assert.match(page, /leadsActiveGroup && groupView === "score" \? \(/);
  assert.match(page, /\{managing \? "Hide group controls" : "Group controls"\}/);
  // Hiding them outright would strand a leader who has not finished answering
  // with no way to close their own evaluation, so it is a toggle.
  assert.match(page, /aria-expanded=\{managing\}/);
  assert.match(page, /setManaging\(false\)/);
});

test("a leader gets one lifecycle control, and closing says it is final", async () => {
  const evaluate = await source("app/components/evaluate.tsx");
  const route = await source("app/api/campaigns/[campaignId]/state/route.ts");

  // Open/Pause/Close asked a leader to pick a lifecycle state. Running an
  // evaluation is one decision made twice, so it is one button.
  assert.match(evaluate, /const control = status === "open"/);
  assert.match(evaluate, /label: "Close evaluation"/);
  assert.match(evaluate, /label: "Open evaluation"/);
  assert.doesNotMatch(evaluate, /label: "Pause"/);

  // The server refuses to reopen a closed campaign, so the button admits it
  // and asks first, and a closed evaluation offers the next event instead.
  assert.match(route, /Select a new event instead of reopening a closed evaluation/);
  assert.match(evaluate, /cannot be reopened/);
  assert.match(evaluate, /Select another event above to run this group again/);
});

test("results lead with one overall average and open the criteria on demand", async () => {
  const admin = await source("app/components/admin.tsx");
  const css = await source("app/globals.css");

  assert.match(admin, /<th scope="col">Overall average<\/th>/);
  assert.match(admin, /const overallByTarget = targets\.flatMap/);
  // Every ballot answers every criterion, so the criterion means share a
  // denominator; one suppressed criterion suppresses the whole person.
  assert.match(admin, /const suppressed = scored\.length !== rows\.length/);
  // The ten-row-per-person grid is detail now, not the result: it opens under
  // the person it belongs to, on both results surfaces. Its disclosure has an
  // explicit relationship to the panel and the summary table keeps fixed
  // geometry while that panel opens.
  assert.match(admin, /aria-expanded=\{open\}/);
  assert.match(admin, /aria-controls=\{controls\}/);
  assert.match(admin, /\{open \? "Hide criteria" : "View criteria"\}/);
  assert.match(admin, /className="table table--results/);
  assert.match(admin, /className="criteria-panel" id=\{detailId\}/);
  assert.match(admin, /table table--nested/);
  assert.match(admin, /person\.criteria\.map/);
  assert.match(css, /\.table--results \{ table-layout: fixed; min-width: 640px; \}/);
  assert.match(css, /\.criteria-toggle\[aria-expanded="true"\]/);
});

test("the event chase export distinguishes missed closed ballots from open work", async () => {
  const eventResults = await source("app/api/events/[eventId]/results/route.ts");
  const admin = await source("app/components/admin.tsx");
  const types = await source("lib/types.ts");

  assert.match(types, /"did-not-answer"/);
  assert.match(types, /canStillAnswer: boolean/);
  assert.match(eventResults, /campaignAcceptsAnswers \? "not-started" as const : "did-not-answer" as const/);
  assert.match(eventResults, /canStillAnswer: campaignAcceptsAnswers && !removed/);
  assert.match(admin, /"did-not-answer": "Didn't answer"/);
  assert.match(admin, /person\.canStillAnswer \? "Yes" : "No"/);
  assert.doesNotMatch(admin, /person\.status === "removed" \? "No" : "Yes"/);
});

test("both results surfaces export to a spreadsheet without a new dependency", async () => {
  const admin = await source("app/components/admin.tsx");
  const packageJson = JSON.parse(await source("package.json"));

  // Per group, and club-wide for one event: the two things a facilitator is
  // asked for. Each carries the criterion columns the expanded rows show.
  assert.match(admin, /const exportGroupResults = \(\) =>/);
  assert.match(admin, /const exportEventResults = \(\) =>/);
  assert.match(admin, /const exportEventNonParticipants = \(\) =>/);
  assert.doesNotMatch(admin, /exportNonParticipants/);
  assert.match(admin, /downloadCsv\(csvFilename\(eventResults\.eventTitle, "results"\), toCsv\(rows\)\)/);
  // The event export is everyone it scored, not only the officers.
  assert.match(admin, /for \(const person of eventResults\.everyone\)/);
  // Suppressed cells say so. A blank reads as "nobody scored this", which is
  // a different fact from "this is withheld".
  assert.match(admin, /\? "Hidden" : Number\(/);

  // CSV, so no workbook writer is shipped to a browser to print averages.
  assert.doesNotMatch(Object.keys(packageJson.dependencies).join(" "), /xlsx|exceljs|sheetjs/i);
});

test("a closed evaluation does not offer a roster redo", async () => {
  const evaluate = await source("app/components/evaluate.tsx");
  assert.match(evaluate, /\{frozen && !finished && onRequestRedo \? \(/);
  assert.match(evaluate, /Opened with the wrong roster/);
});

test("only administrators get the event-wide missed-voter export", async () => {
  const events = await source("app/api/events/[eventId]/results/route.ts");
  const evaluate = await source("app/components/evaluate.tsx");
  const admin = await source("app/components/admin.tsx");

  assert.match(events, /requireAdminClaim\(token\)/);
  assert.match(events, /const rawFrozenIds: unknown = campaign\.data\(\)\?\.frozenVoterIds/);
  // Choosing an event prepares a draft. Only opening it freezes voters and
  // makes those people part of the event's chase list.
  assert.match(events, /timestampMillis\(campaign\.data\(\)\?\.rosterFrozenAt\) == null\) return \[\]/);
  assert.match(events, /const removed = member\?\.active === false \|\| !member/);
  assert.match(events, /status: removed/);
  assert.match(events, /nonParticipants,/);
  assert.doesNotMatch(evaluate, /Export who hasn&apos;t answered/);
  assert.match(admin, /Export who hasn&apos;t answered \(\{eventResults\.nonParticipants\?\.length \?\? 0\}\)/);
});

test("the unlisted walkthrough cannot touch real data and is not linked or indexed", async () => {
  const page = await source("app/demo-test123/page.tsx");
  const workbench = await source("app/demo-test123/workbench.tsx");
  const sample = await source("app/demo-test123/sample.ts");
  const home = await source("app/page.tsx");
  const shell = await source("app/components/shell.tsx");

  // Unlisted, not private: the address is the only way in, so the page has to
  // be harmless to a stranger who guesses it.
  assert.doesNotMatch(workbench, /lib\/firebase|from "\.\.\/\.\.\/lib\/firebase"/);
  assert.doesNotMatch(sample, /lib\/firebase/);
  assert.doesNotMatch(workbench, /fetch\(|\/api\//);
  assert.match(page, /robots: \{ index: false, follow: false, nocache: true \}/);
  // Nothing in the real app points at it.
  assert.doesNotMatch(home, /demo-test123/);
  assert.doesNotMatch(shell, /demo-test123/);
  // And it says what it is, so no screenshot of it reads as real results.
  assert.match(workbench, /Every person and score below is invented/);
});

test("moving to the next person waits until this one is finished", async () => {
  const evaluate = await source("app/components/evaluate.tsx");

  // Leaving somebody half-scored and finding out at the end means walking
  // back through the roster to work out who. The step is gated instead.
  assert.match(evaluate, /const remainingHere = criteria\.reduce/);
  assert.match(evaluate, /disabled=\{disabled \|\| remainingHere > 0\}/);
  // And it says what is missing, for this person by name.
  assert.match(evaluate, /\{remainingHere\} \{remainingHere === 1 \? "criterion" : "criteria"\} left for \{target\.displayName\}/);
  // The whole-evaluation count still guards the submit, and points at the
  // people it belongs to rather than repeating the per-person line.
  assert.match(evaluate, /still empty, on other/);
});

test("nothing is filled in for anybody, and nothing incomplete can be sent", async () => {
  const evaluate = await source("app/components/evaluate.tsx");
  const page = await source("app/page.tsx");
  const client = await source("lib/firebase.ts");
  const evaluation = await source("lib/evaluation.ts");

  // A pre-filled score is an opinion nobody gave. Cells start empty, so an
  // unanswered criterion is visibly unanswered.
  assert.doesNotMatch(page, /createDefaultBallotAnswers/);
  assert.match(page, /const score = answers\[target\.id\]\?\.\[criterion\.id\];/);
  assert.match(evaluate, /const score = answers\[target\.id\]\?\.\[criterion\.id\] \?\? null;/);
  assert.match(client, /A draft holds what somebody actually chose/);
  // Submitting refuses to invent the gaps, and the sheet says how many.
  assert.match(page, /Every person needs a score for every criterion before this can be sent/);
  assert.match(evaluate, /still empty/);
  assert.match(evaluate, /unanswered > 0/);
  // Drafts seeded under an older default stay submittable.
  assert.match(evaluation, /NO_DEFAULT_SCORE_POLICY = "no-default"/);
  assert.match(evaluation, /ACCEPTED_DEFAULT_SCORE_POLICIES[\s\S]{0,120}NO_DEFAULT_SCORE_POLICY/);
});

test("a browser holding a session never paints the sign-in door", async () => {
  const layout = await source("app/layout.tsx");
  const access = await source("app/components/access.tsx");
  const css = await source("app/globals.css");
  const client = await source("lib/firebase.ts");

  // The React hint fixed the reload but not the cold load: hydration renders
  // with the server snapshot, which cannot read localStorage, so the door was
  // painted once before the client snapshot swapped it. Only a pre-paint
  // script is early enough, and the stylesheet is what acts on it.
  assert.match(layout, /localStorage\.getItem\("icpep-session"\)==="1"/);
  assert.match(layout, /dataset\.session="restoring"/);
  assert.match(css, /:root\[data-session="restoring"\] \.access-door \{ display: none; \}/);
  assert.match(css, /:root\[data-session="restoring"\] \.access-restoring \{ display: block; \}/);

  // Both states ship in the markup so the switch costs no render, and the
  // door is the default: a first-time visitor and the prerendered HTML both
  // show sign-in.
  assert.match(access, /className="access-door"/);
  assert.match(access, /className="access-restoring notice notice--info"/);
  assert.match(css, /\.access-restoring \{ display: none;/);

  // A stale hint must not strand somebody on "signing you back in".
  assert.match(client, /delete document\.documentElement\.dataset\.session/);
});

test("an event can be renamed, archived, and closed everywhere", async () => {
  const update = await source("app/api/events/[eventId]/route.ts");
  const close = await source("app/api/events/[eventId]/close/route.ts");
  const client = await source("lib/firebase.ts");
  const admin = await source("app/components/admin.tsx");

  // Only an administrator owns the event list; a leader runs their own group.
  assert.match(update, /requireAdminClaim\(token\)/);
  assert.match(close, /requireAdminClaim\(token\)/);

  // Each campaign copied the event title when its group selected it, so a
  // rename has to reach them or results keep the old name.
  assert.match(update, /where\("eventId", "==", eventId\)/);
  assert.match(update, /db\.bulkWriter\(\)/);
  assert.ok(update.indexOf("db.bulkWriter()") > update.indexOf("db.runTransaction"));

  // Archiving takes the event out of the pickers and touches no score.
  assert.match(update, /active: body\.active as boolean/);
  assert.doesNotMatch(update, /status: "closed"|drafts|ballots/);

  // Closing everywhere skips what is already closed, so a second call is a
  // no-op that still reports honestly.
  assert.match(close, /state !== "closed" && state !== "archived"/);
  assert.match(close, /alreadyClosed: campaigns\.size - open\.length/);
  assert.match(close, /manualOverride: "closed"/);

  assert.match(client, /export async function renameEvent/);
  assert.match(client, /export async function setEventActive/);
  assert.match(client, /export async function closeEventEverywhere/);
  // Closing every group at once cannot be undone, so it asks first.
  assert.match(admin, /Close .*for every group\? Nobody can submit afterwards/);
  assert.match(admin, /onArchiveEvent\(event\.id, true\)/, "the console archives an event");
  assert.match(admin, /onArchiveEvent\(event\.id, false\)/, "the archive screen restores it");
});

test("an invite link finishes the join without asking for the code again", async () => {
  const page = await source("app/page.tsx");

  // The code is in the URL and the name and Google account are collected on
  // the way in, so the last step used to be a dialog asking for something
  // already known.
  assert.match(page, /if \(!hasProfile \|\| !inviteCode \|\| joinBusy\) return;/);
  assert.match(page, /joinedInvite\.current = inviteCode;/);
  assert.match(page, /void handleJoin\(\{ fullName: profileName, joinCode: inviteCode \}\);/);
  // A member arriving by link is not asked for a code they already followed.
  assert.match(page, /if \(!admin && !inviteCodeRef\.current && myGroups\.length === 0\)/);
  // The dialog is kept for the failure, where there is something to correct.
  assert.match(page, /That code didn&apos;t work|That code didn.t work/);
  assert.match(page, /wondering what the link did[\s\S]{0,120}setJoinOpen\(true\)/);
});

test("an event reports one overall score for everyone it scored", async () => {
  const route = await source("app/api/events/[eventId]/results/route.ts");
  const admin = await source("app/components/admin.tsx");
  const types = await source("lib/types.ts");

  // Officers are pooled across every group that scored them; a member is a
  // target in one campaign only, so their average needs no deduplication and
  // carries the group name that produced it.
  assert.match(types, /everyone: EventPersonResult\[\]/);
  assert.match(route, /if \(metadata\.source === "global"\) return \[\];/);
  assert.match(route, /kind: "member" as const/);
  assert.match(route, /kind: "officer" as const/);
  assert.match(route, /groupNames\.set\(group\.id, name\)/);
  // Suppression is per person, on the same threshold as everything else.
  assert.match(route, /const suppressed = voters\.size < minimumRespondents/);
  assert.match(admin, /Club-wide officers/);
});

test("event results belong to the selected event, and read a cohort at a time", async () => {
  const admin = await source("app/components/admin.tsx");

  // Loading one event's results and then changing the dropdown used to leave
  // the old numbers on screen under the new name.
  assert.match(admin, /eventResults && eventResults\.eventId === resultsEvent \? \(/);

  // A chapter-wide event is every group's roster at once, which is hundreds
  // of rows. The club-wide officers are one page, then each group is its own.
  assert.match(admin, /const name = person\.groupName \?\? "Club-wide officers";/);
  assert.match(admin, /const page = Math\.min\(cohortPage, Math\.max\(0, cohorts\.length - 1\)\)/);
  assert.match(admin, /disabled=\{page === 0\}/);
  assert.match(admin, /disabled=\{page >= cohorts\.length - 1\}/);
  // Paging is a reading aid, so the export still carries every cohort.
  assert.match(admin, /for \(const person of eventResults\.everyone\)/);
});

test("every result surface enforces the three-person privacy floor", async () => {
  const evaluation = await source("lib/evaluation.ts");
  const results = await source("app/api/campaigns/[campaignId]/results/route.ts");
  const create = await source("app/api/groups/route.ts");
  const seed = await source("scripts/seed-campaign.mjs");
  const rules = await source("firestore.rules");
  const admin = await source("app/components/admin.tsx");

  assert.match(evaluation, /MIN_RESULT_RESPONDENTS = 3/);
  assert.match(results, /const minRespondents = Math\.max\(3,/);
  assert.match(create, /minRespondents: 3,/);
  assert.match(seed, /minRespondents: 3,/);
  assert.match(rules, /data\.minRespondents is int && data\.minRespondents >= 3/);
  assert.match(admin, /at least \{Math\.max\(3, campaign\?\.minRespondents/);
});

test("scores are for administrators; a leader gets participation only", async () => {
  const results = await source("app/api/campaigns/[campaignId]/results/route.ts");
  const events = await source("app/api/events/[eventId]/results/route.ts");

  // A leader is in the group and usually scored by it, so an average they can
  // read is an average about the people sitting next to them.
  assert.match(results, /const scoresVisible = isAdmin\(token\)/);
  assert.match(results, /\.\.\.\(scoresVisible \? metrics : \{/);
  assert.match(results, /aggregates: \[\],/);
  // They still get the count, or they cannot tell when to close. It carries
  // no score and names nobody.
  assert.match(results, /progress: \{\s*\n\s*eligible: eligibleCount,/);
  // Event-wide results were already admin-only and stay that way.
  assert.match(events, /requireAdminClaim\(token\)/);
});

test("a roster can hold people who have not signed in, without giving anyone a second vote", async () => {
  const add = await source("app/api/groups/[groupId]/placeholders/route.ts");
  const claim = await source("app/api/groups/[groupId]/placeholders/[memberId]/route.ts");
  const state = await source("app/api/campaigns/[campaignId]/state/route.ts");
  const page = await source("app/page.tsx");
  const evaluate = await source("app/components/evaluate.tsx");

  // Being evaluated needs a name; evaluating needs an account, because one
  // ballot per person is enforced by Auth UID. A placeholder holds no UID.
  assert.match(add, /placeholder: true,\s*\n\s*claimedByUid: null,/);
  assert.match(add, /requireAdminOrGroupOwner\(token, group\.ownerUid\)/);

  // Claiming creates the claimant's own membership and retires the row; it
  // never hands the placeholder a vote.
  assert.match(claim, /transaction\.set\(db\.doc\(`committees\/\$\{groupId\}\/members\/\$\{uid\}`\)/);
  assert.match(claim, /claimedPlaceholderId: memberId/);
  // One claim each, and a claimed row refuses a second claimant.
  assert.match(claim, /That account has already claimed another name in this group/);
  assert.match(claim, /Somebody has already claimed this name/);
  // A wrong pick is the leader's to undo.
  assert.match(claim, /if \(!selfClaim\) requireAdminOrGroupOwner\(token, group\.ownerUid\)/);
  // The frozen sheet is never rewritten: the row is retired, not deleted.
  assert.match(claim, /active: false,\s*\n\s*displayName,/);

  // Scored like anybody else, but never counted among those still to submit.
  assert.match(state, /eligibleVoterCount: members\.filter\(\(member\) => !member\.placeholder\)\.length/);

  // Whoever arrives is asked which waiting name is theirs. Claiming an exact
  // match for them was tidy and wrong: they never learned that a place on the
  // roster was already being scored on their behalf.
  // And only of the two people it is for: somebody whose own name is sitting
  // in the list, and somebody who arrived after the roster froze and is not
  // being scored at all. An ordinary member who joined as themselves is not
  // interrupted because somebody else's name is still unclaimed.
  assert.match(page, /setClaimPromptOpen\(unclaimed\.length > 0 && !alreadyClaimed &&/);
  assert.match(page, /\(arrivedJustNow \|\| exact\.length > 0 \|\| arrivedAfterFreeze\)/);
  // Arriving is itself the moment to ask, whatever they typed.
  assert.match(page, /justJoined\.current = true;/);
  assert.match(page, /const arrivedAfterFreeze = frozenAt != null && \(joinedAt == null \|\| joinedAt > frozenAt\)/);
  assert.match(page, /setLikelyPlaceholderId\(exact\.length === 1 \? exact\[0\]\.uid : null\)/);
  assert.match(page, /displayName: displayNameRef\.current/);
  // And it takes no for an answer.
  assert.match(evaluate, /None of these are me/);
  assert.match(evaluate, /You have already joined as yourself/);
  assert.match(evaluate, /Looks like you/);
});

test("an administrator builds a group they are not in", async () => {
  const page = await source("app/page.tsx");
  const admin = await source("app/components/admin.tsx");
  const route = await source("app/api/groups/route.ts");

  // Creating a group from the console must not put the administrator on the
  // roster their members are about to be scored on.
  assert.match(page, /createGroup\(\{ name, join: false, visibility \}\)/);
  assert.match(route, /const wantsJoin = body\.join === undefined \? true : body\.join === true/);

  // The roster can be filled before anybody signs in, and each name is
  // claimed by the person it belongs to.
  assert.match(admin, /<AddPlaceholderForm busy=\{busy\} onAdd=\{onAddPlaceholder\}/);
  // Leadership goes to somebody with an account: a name still waiting to be
  // claimed has nobody behind it to open or close anything.
  assert.match(admin, /const leads = member\.uid === group\.ownerUid/);
  assert.match(admin, /!member\.placeholder && !leads/);
  assert.match(admin, /Make leader/);
  assert.match(page, /await transferGroupLeadership\(adminGroupId, uid\)/);
});

test("one lifecycle button everywhere, and an evaluation ends itself", async () => {
  const admin = await source("app/components/admin.tsx");
  const submit = await source("app/api/ballots/submit/route.ts");
  const evaluate = await source("app/components/evaluate.tsx");

  // The console had Open/Pause/Close while a leader had one button. Pause was
  // the least understood of the three, so both surfaces now agree.
  assert.doesNotMatch(admin, /STATE_CONTROLS/);
  assert.doesNotMatch(admin, /label: "Pause"/);
  assert.match(admin, /function lifecycleControl/);
  assert.match(evaluate, /const control = status === "open"/);

  // Closing is a decision, so it needs the count that informs it.
  assert.match(admin, /results\?\.progress \? \(/);
  assert.match(admin, /everyone has answered/);

  // And when nobody is left who could submit, it closes itself.
  assert.match(submit, /if \(stillOpen && expected > 0 && ballotSnapshot\.size >= expected\)/);
  // Counted from the roster too: a placeholder claimed after the freeze is a
  // voter the frozen figure never knew about.
  assert.match(submit, /const expected = Math\.max\(voters, frozen\)/);
  assert.match(submit, /member\.data\(\)\?\.placeholder !== true/);
  // Best-effort: a stored ballot must not fail because the closing write did.
  assert.match(submit, /\/\/ The ballot is in\. A leader can still close it by hand\./);
});

test("club-wide people can be put in the order they are scored", async () => {
  const route = await source("app/api/global-targets/reorder/route.ts");
  const admin = await source("app/components/admin.tsx");
  const state = await source("app/api/campaigns/[campaignId]/state/route.ts");

  // Officers lead every group's sheet, so their order is the order the whole
  // chapter scores them in; it used to be whatever they were added in.
  assert.match(state, /globalPeople\.sort\(\(left, right\) => left\.order - right\.order/);
  assert.match(route, /requireAdminClaim\(token\)/);
  // The whole list is sent, because two swaps racing can leave two people
  // holding the same position.
  assert.match(route, /new Set\(ids\)\.size !== ids\.length/);
  assert.match(route, /The club-wide list changed\. Reload and try again\./);
  assert.match(admin, /Move \$\{person\.displayName\} earlier/);
  // Pointer Events reach mouse, pen, and touch. Native drag events do not fire
  // on most phones, which made the visible handle inert there.
  assert.match(admin, /onPointerDown=\{\(event\) => \{/);
  assert.match(admin, /rowAtPoint\(clientX, clientY, "tr\[data-officer-id\]"\)/);
  // An officer card is over 230px tall on a phone, so about three fit. Without
  // the list scrolling under the drag, a handle could only ever reach its
  // neighbour and the other five officers were unreachable by dragging.
  assert.match(admin, /officerScroll\.update\(event\.clientX, event\.clientY\)/);
  assert.match(admin, /officerScroll\.begin\(event\.currentTarget, event\.currentTarget\.closest\("tbody"\)\)/);
  assert.match(admin, /officerScroll\.stop\(\)/);
  assert.match(admin, /finishOfficerDrag\(\)/);
  assert.match(admin, /const \[optimisticOrder, setOptimisticOrder\]/);
  assert.match(admin, /setOptimisticOrder\(\[\.\.\.ids\]\)/);
  assert.match(admin, /commitOfficerOrder\(moveOfficerTo\(carried, target\)\)/);
  assert.match(admin, /<Icon name="grip"/);
  assert.match(admin, /table--officers/);
});

test("group rosters reorder immediately with mouse, touch, or keyboard", async () => {
  const evaluate = await source("app/components/evaluate.tsx");
  const page = await source("app/page.tsx");

  assert.match(evaluate, /\.roster-row\[data-member-id\]/);
  assert.match(evaluate, /onPointerDown=\{\(event\) => \{/);
  assert.match(evaluate, /rowAtPoint\(clientX, clientY, "\.roster-row\[data-member-id\]"\)/);
  // A roster is longer than a screen, so the drag has to be able to travel.
  assert.match(evaluate, /rosterScroll\.update\(event\.clientX, event\.clientY\)/);
  assert.match(evaluate, /rosterScroll\.begin\(event\.currentTarget, event\.currentTarget\.closest\("\.roster"\)\)/);
  assert.match(evaluate, /rosterScroll\.stop\(\)/);
  assert.match(evaluate, /finishMemberDrag\(\)/);
  assert.match(evaluate, /const \[optimisticOrder, setOptimisticOrder\]/);
  assert.match(evaluate, /setOptimisticOrder\(\[\.\.\.ids\]\)/);
  assert.match(evaluate, /commitOrder\(moveTo\(carried, target\)\)/);
  assert.match(evaluate, /<Icon name="grip"/);
  assert.match(page, /orderLocked=\{campaignState === "open" \|\| campaignState === "paused"\}/);
  assert.match(page, /onReorder=\{handleReorderRoster\}/);
});

test("a drag can reach a row that is off the bottom of the phone", async () => {
  const hook = await source("app/components/use-edge-autoscroll.ts");

  // The handle takes touch-action: none, or the browser reads the first
  // downward millimetre as a scroll and cancels the drag. That also stops the
  // list scrolling while a finger is down, so whatever was on screen when the
  // drag began used to be the whole of what could be dropped onto.
  const css = await source("app/globals.css");
  assert.match(css, /\.drag-handle \{[^}]*touch-action: none/);

  // So the drag scrolls the list itself, faster the deeper into the edge band
  // the pointer sits.
  assert.match(hook, /requestAnimationFrame\(step\)/);
  assert.match(hook, /scrollBy\(scroller\.current, delta\)/);

  // The rows move under a finger that is holding still, so the hit test has to
  // run again on every scrolled frame or the drop target stays whatever it was
  // when the pointer last moved.
  assert.match(hook, /handler\.current\(at\.x, probeY\(at\.y\)\)/);

  // elementsFromPoint, not elementFromPoint: at the bottom of a phone the
  // topmost element is the fixed navigation bar, so the singular form answered
  // "no row here" for the whole band that triggers the scroll, and the drop
  // was lost. The row is still in the stack, underneath the bar.
  assert.match(hook, /document\.elementsFromPoint\(clientX, clientY\)/);

  // And only as far as the list goes: holding at the bottom edge once the last
  // row has arrived used to carry the whole page away with it.
  assert.match(hook, /bounds\.bottom <= window\.innerHeight - BOTTOM_INSET/);
  assert.match(hook, /bounds\.top >= TOP_INSET/);

  // A drag that ends with the component unmounted still has to let the loop go.
  assert.match(hook, /useEffect\(\(\) => stop, \[\]\)/);
});

test("a public group is findable and joinable without a code", async () => {
  const join = await source("app/api/groups/join/route.ts");
  const list = await source("app/api/groups/public/route.ts");
  const create = await source("app/api/groups/route.ts");
  const evaluate = await source("app/components/evaluate.tsx");

  // The group has to say it is public. An id on its own opens nothing, or
  // guessing one would be a way into any group in the project.
  assert.match(join, /if \(!joinCode && committee\.visibility !== "public"\) badRequest\(\);/);
  assert.match(join, /if \(!joinCode && !publicGroupId\) badRequest\(\);/);
  // A code join is untouched: still resolved through joinCodes, still checked
  // for being active and unexpired.
  assert.match(join, /isActiveJoinCode\(\{ \.\.\.joinCodeData, id: joinCode \}\)/);

  // The list says only what somebody needs to choose: name and size. Groups
  // that are not public are not in it at all.
  assert.match(list, /\.where\("visibility", "==", "public"\)/);
  assert.match(list, /\.where\("active", "==", true\)/);
  assert.doesNotMatch(list, /ownerUid|campaignId|members\/\$\{/);

  assert.match(create, /const visibility = body\.visibility === "public" \? "public" : "code"/);
  assert.match(evaluate, /Groups you can join/);
});

test("a member who joined after the roster freeze sees an explanation instead of a score sheet", async () => {
  const app = await source("app/page.tsx");
  const evaluate = await source("app/components/evaluate.tsx");
  const firebase = await source("lib/firebase.ts");
  const history = await source("app/api/groups/[groupId]/history/route.ts");

  // The browser decides the view from the same frozen voter list enforced by
  // Rules, while the draft helper retains a clear defensive error if a stale
  // page ever attempts the write anyway.
  assert.match(app, /canVoterAnswerCampaign\(workspace\.campaign, uid\)/);
  assert.match(app, /setGroupView\(submitted \? "done" : open \? "score" : "roster"\)/);
  assert.match(app, /You cannot answer this evaluation because it opened before you joined/);
  assert.match(firebase, /This evaluation opened before you joined, so you cannot answer this run/);
  assert.match(history, /joinedLate \? "joined-late" : "not-started"/);
  assert.match(evaluate, /This opened before you joined\. You will be included next time\./);
});

test("a group can be listed or taken back to its code, by its leader", async () => {
  const route = await source("app/api/groups/[groupId]/visibility/route.ts");
  const evaluate = await source("app/components/evaluate.tsx");
  const page = await source("app/page.tsx");

  // The same authority that opens the evaluation and hands out the code.
  assert.match(route, /requireAdminOrGroupOwner\(token, groupSnapshot\.data\(\)\?\.ownerUid\)/);
  assert.match(route, /body\.visibility !== "public" && body\.visibility !== "code"/);
  // The code is untouched either way: this decides listing, not access.
  assert.doesNotMatch(route, /joinCodes|generateJoinCode/);
  assert.match(evaluate, /aria-label="Who can join this group"/);
  assert.match(evaluate, /aria-pressed=\{isPublic\}/);
  assert.match(evaluate, /aria-pressed=\{!isPublic\}/);
  assert.match(page, /setGroupIsPublic\(group\?\.visibility === "public"\)/);
});

test("a member can leave their own group and the client provides a confirmation dialog", async () => {
  const membershipRoute = await source("app/api/users/[uid]/memberships/[groupId]/route.ts");
  const evaluate = await source("app/components/evaluate.tsx");
  const app = await source("app/page.tsx");
  const firebase = await source("lib/firebase.ts");

  // Route allows self-removal (token.uid === uid && active === false) while requiring leader/admin for others or reactivation
  assert.match(membershipRoute, /token\.uid !== uid \|\| active !== false/);
  assert.match(membershipRoute, /requireAdminOrGroupOwner/);

  // Client helper exists
  assert.match(firebase, /export async function leaveGroup\(/);

  // UI components and dialogs exist
  assert.match(evaluate, /export function LeaveGroupDialog\(/);
  assert.match(evaluate, /Leave \{groupName\}\?/);
  assert.match(app, /Leave group/);
  assert.match(app, /handleLeaveGroup/);
});

