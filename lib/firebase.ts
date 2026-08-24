import {
  GoogleAuthProvider,
  browserLocalPersistence,
  browserPopupRedirectResolver,
  browserSessionPersistence,
  connectAuthEmulator,
  getAuth,
  initializeAuth,
  onAuthStateChanged,
  setPersistence,
  signInWithPopup,
  signOut,
  type Auth,
  type User,
} from "firebase/auth";
import { getApp, getApps, initializeApp, type FirebaseApp } from "firebase/app";
import {
  connectFirestoreEmulator,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  updateDoc,
  where,
  type Firestore,
} from "firebase/firestore";
import {
  activeCampaignTargets,
  activeRubricCriteria,
  canVoterAnswerCampaign,
  deterministicBallotId,
  NO_DEFAULT_SCORE_POLICY,
  expectedScoreKeysForRubric,
  normalizeEmail,
  normalizeJoinCode,
  validateCampaignRubric,
  validateBallot,
  validateOnboarding,
  type RegistrationOnboardingInput,
} from "./evaluation";
import type {
  BallotAnswers,
  CampaignDraft,
  CampaignRecord,
  CampaignTarget,
  AdminUserList,
  CampaignMetrics,
  CommitteeMemberRecord,
  CommitteeMemberWithId,
  CommitteeRecord,
  EventRecord,
  EventResults,
  GlobalTargetRecord,
  GlobalTargetWithId,
  GroupMembershipRecord,
  GroupMembershipWithId,
  JoinCodeRecord,
  CampaignParticipation,
  MemberEvaluationHistory,
  MemberProfile,
  RedoOverview,
  RubricCriterion,
} from "./types";

export interface FirebaseClientConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
  measurementId?: string;
}

export interface FirebaseServices {
  app: FirebaseApp;
  auth: Auth;
  db: Firestore;
}

export class FirebaseConfigurationError extends Error {
  constructor(message = "Firebase is not configured. Copy .env.example to .env.local and fill the public web config.") {
    super(message);
    this.name = "FirebaseConfigurationError";
  }
}

export class NotAuthenticatedError extends Error {
  constructor() {
    super("Sign in is required for this action.");
    this.name = "NotAuthenticatedError";
  }
}

export class AlreadySubmittedError extends Error {
  constructor() {
    super("A confidential ballot has already been submitted for this campaign.");
    this.name = "AlreadySubmittedError";
  }
}

/**
 * A hint that this browser had a session, so a reload can show "signing you
 * back in" instead of the sign-in door. It is not authentication and grants
 * nothing: Firebase still decides, and the flag only picks which waiting
 * screen is shown first.
 */
const SESSION_HINT_KEY = "icpep-session";

export function rememberSessionHint(present: boolean): void {
  try {
    if (present) window.localStorage.setItem(SESSION_HINT_KEY, "1");
    else window.localStorage.removeItem(SESSION_HINT_KEY);
  } catch {
    // Blocked storage only costs the nicer waiting screen.
  }
  // The attribute is what the stylesheet reads before the first paint. Clear
  // it the moment Firebase answers "signed out", or a stale hint would leave
  // somebody watching "signing you back in" over a door they need.
  try {
    if (present) document.documentElement.dataset.session = "restoring";
    else delete document.documentElement.dataset.session;
  } catch {
    // No document during server rendering; the hint alone is enough there.
  }
}

export function hadSessionHint(): boolean {
  try {
    return window.localStorage.getItem(SESSION_HINT_KEY) === "1";
  } catch {
    return false;
  }
}

export const firebasePaths = {
  users: "users",
  memberships: "memberships",
  committees: "committees",
  members: "members",
  joinCodes: "joinCodes",
  globalTargets: "globalTargets",
  campaigns: "campaigns",
  targets: "targets",
  criteria: "criteria",
  drafts: "drafts",
  ballots: "ballots",
} as const;

let services: FirebaseServices | undefined;
let emulatorConnections = false;

function cleanEnv(value: string | undefined): string {
  return typeof value === "string" ? value.trim() : "";
}

export function getFirebaseConfig(): FirebaseClientConfig {
  const config: FirebaseClientConfig = {
    // Next.js only exposes NEXT_PUBLIC values to the browser when they are
    // referenced directly. Keep these accesses explicit instead of using a
    // dynamic process.env[name] lookup.
    apiKey: cleanEnv(process.env.NEXT_PUBLIC_FIREBASE_API_KEY),
    authDomain: cleanEnv(process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN),
    projectId: cleanEnv(process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID),
    storageBucket: cleanEnv(process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET),
    messagingSenderId: cleanEnv(process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID),
    appId: cleanEnv(process.env.NEXT_PUBLIC_FIREBASE_APP_ID),
    measurementId: cleanEnv(process.env.NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID) || undefined,
  };
  const required: Array<keyof FirebaseClientConfig> = [
    "apiKey",
    "authDomain",
    "projectId",
    "storageBucket",
    "messagingSenderId",
    "appId",
  ];
  if (required.some((key) => !config[key])) throw new FirebaseConfigurationError();
  return config;
}

function shouldUseEmulators(): boolean {
  return cleanEnv(process.env.NEXT_PUBLIC_FIREBASE_USE_EMULATORS).toLowerCase() === "true";
}

function getBrowserAuth(app: FirebaseApp): Auth {
  try {
    return initializeAuth(app, {
      // Firebase 12.17.x has an IndexedDB popup-sign-in regression where
      // visibilitychange closes the auth DB while the Google popup has focus.
      // Keep persistence in web storage until firebase/firebase-js-sdk#10264
      // is fixed upstream.
      persistence: [browserLocalPersistence, browserSessionPersistence],
      popupRedirectResolver: browserPopupRedirectResolver,
    });
  } catch (error) {
    // Next.js HMR can keep the Firebase app while re-evaluating this module.
    // In that case reuse the instance we already initialized above.
    const code = typeof error === "object" && error !== null && "code" in error ? String(error.code) : "";
    if (code === "auth/already-initialized") return getAuth(app);
    throw error;
  }
}

export function getFirebaseServices(): FirebaseServices {
  if (services) return services;
  const config = getFirebaseConfig();
  const app = getApps().length > 0 ? getApp() : initializeApp(config);
  const auth = getBrowserAuth(app);
  const db = getFirestore(app);

  if (shouldUseEmulators() && !emulatorConnections) {
    const host = cleanEnv(process.env.NEXT_PUBLIC_FIREBASE_EMULATOR_HOST) || "127.0.0.1";
    const authPort = Number(cleanEnv(process.env.NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_PORT) || 9099);
    const firestorePort = Number(cleanEnv(process.env.NEXT_PUBLIC_FIREBASE_FIRESTORE_EMULATOR_PORT) || 8080);
    connectAuthEmulator(auth, `http://${host}:${authPort}`, { disableWarnings: true });
    connectFirestoreEmulator(db, host, firestorePort);
    emulatorConnections = true;
  }

  services = { app, auth, db };
  return services;
}

export function resetFirebaseServicesForTests(): void {
  // The SDK does not support disposing a shared app in all browser builds. A
  // reset hook is still useful for tests that replace the module environment.
  services = undefined;
  emulatorConnections = false;
}

export async function configureAuthPersistence(mode: "local" | "session" = "local"): Promise<void> {
  const { auth } = getFirebaseServices();
  await setPersistence(auth, mode === "session" ? browserSessionPersistence : browserLocalPersistence);
}

export function currentUser(): User | null {
  return getFirebaseServices().auth.currentUser;
}

function requireCurrentUser(): User {
  const user = currentUser();
  if (!user) throw new NotAuthenticatedError();
  return user;
}

/**
 * Call a same-origin Vercel route with the current Firebase ID token.
 *
 * The browser never sends a profile, roster, or ballot write directly to
 * Firestore. The route verifies this short-lived bearer token and performs
 * trusted Admin SDK work instead.
 */
async function authenticatedJsonRequest<T>(
  path: string,
  body?: Record<string, unknown>,
  options: { method?: "POST" | "GET" | "PATCH" | "DELETE" } = {},
): Promise<T> {
  const user = requireCurrentUser();
  const token = await user.getIdToken();
  const headers = new Headers({ Authorization: `Bearer ${token}` });
  if (body !== undefined) headers.set("Content-Type", "application/json");
  const response = await fetch(path, {
    method: options.method ?? (body === undefined ? "GET" : "POST"),
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let payload: unknown = null;
  if (text) {
    try {
      payload = JSON.parse(text) as unknown;
    } catch {
      payload = text;
    }
  }
  if (!response.ok) {
    const message = payload && typeof payload === "object" && "error" in payload && typeof payload.error === "string"
      ? payload.error
      : payload && typeof payload === "object" && "error" in payload && payload.error && typeof payload.error === "object" &&
          "message" in payload.error && typeof payload.error.message === "string"
        ? payload.error.message
        : payload && typeof payload === "object" && "message" in payload && typeof payload.message === "string"
          ? payload.message
          : `Request failed (${response.status}).`;
    throw new Error(message);
  }
  return payload as T;
}

export interface JoinGroupResult {
  group: { id: string; name: string; campaignId: string };
  membership: GroupMembershipRecord;
  joinedAfterFreeze: boolean;
  alreadyJoined: boolean;
}

/**
 * Join one group with its code. Members can hold several groups, so this is
 * safe to call again with a different code; the name is only used the first
 * time, when the private profile is created.
 */
export async function joinGroupWithCode(input: RegistrationOnboardingInput): Promise<JoinGroupResult> {
  const user = requireCurrentUser();
  // Ignore any stale/mismatched form email. The API derives private email and
  // Auth provider data from the verified Firebase ID token.
  const result = validateOnboarding({ ...input, email: normalizeEmail(user.email || "") });
  if (!result.ok || !result.value) throw new Error(Object.values(result.errors).join(" "));
  return authenticatedJsonRequest<JoinGroupResult>("/api/groups/join", {
    displayName: result.value.fullName,
    joinCode: result.value.joinCode,
  });
}

/** Join another group once a profile already exists; no name is required. */
export async function joinAnotherGroup(joinCode: string): Promise<JoinGroupResult> {
  requireCurrentUser();
  const code = normalizeJoinCode(joinCode);
  if (code.length < 3 || code.length > 64) throw new Error("Enter a valid group code.");
  return authenticatedJsonRequest<JoinGroupResult>("/api/groups/join", { joinCode: code });
}

export interface PublicGroup {
  id: string;
  name: string;
  memberCount: number;
}

/** Groups anybody signed in may join, no code needed. */
export async function listPublicGroups(): Promise<PublicGroup[]> {
  requireCurrentUser();
  const result = await authenticatedJsonRequest<{ groups: PublicGroup[] }>("/api/groups/public");
  return result.groups ?? [];
}

/** Join a public group from the list, without a code to type. */
export async function joinPublicGroup(groupId: string): Promise<JoinGroupResult> {
  requireCurrentUser();
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(groupId)) throw new Error("A valid group is required.");
  return authenticatedJsonRequest<JoinGroupResult>("/api/groups/join", { groupId });
}

/** The groups the signed-in member belongs to, newest join last. */
export async function listMyGroups(): Promise<GroupMembershipWithId[]> {
  const user = currentUser();
  if (!user) return [];
  const { db } = getFirebaseServices();
  const snapshot = await getDocs(collection(db, firebasePaths.users, user.uid, firebasePaths.memberships));
  const memberships = snapshot.docs
    .map((item) => ({ ...item.data(), groupId: item.id }) as GroupMembershipWithId)
    // Positively active, not merely "not inactive". Every real membership is
    // written with active: true, so requiring it keeps a half-formed document
    // -- one a merging set created without ever joining anybody -- from
    // showing up here as a group this person belongs to.
    .filter((membership) => membership.active === true);
  const groupSnapshots = await Promise.all(memberships.map((membership) =>
    getDoc(doc(db, firebasePaths.committees, membership.groupId))));
  return memberships
    .map((membership, index) => ({
      membership,
      group: groupSnapshots[index]?.data() as Partial<CommitteeRecord> | undefined,
    }))
    // An archived group is gone as far as its members are concerned: Rules
    // already refuse their reads and writes, so leaving it on the dashboard
    // only offers a door that opens onto an error. Dropped only when the group
    // is positively known to be inactive, so a failed read cannot make
    // somebody's groups disappear.
    .filter(({ group }) => group?.active !== false)
    .map(({ membership, group }) => ({
      ...membership,
      groupName: typeof group?.name === "string" ? group.name : membership.groupName,
      campaignId: typeof group?.campaignId === "string" ? group.campaignId : membership.campaignId,
    }))
    .sort((left, right) => left.groupName.localeCompare(right.groupName));
}

export async function signInWithGoogle(): Promise<User> {
  const { auth } = getFirebaseServices();
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  const credential = await signInWithPopup(auth, provider);
  return credential.user;
}

export function observeAuth(callback: (user: User | null) => void): () => void {
  return onAuthStateChanged(getFirebaseServices().auth, callback);
}

export async function signOutCurrentUser(): Promise<void> {
  await signOut(getFirebaseServices().auth);
}

/**
 * Read one group document. Rules allow this for a member of that group or an
 * admin. `ownerUid` here is the authority on who leads the group; the copy on a
 * membership document is only a hint and can be stale after a migration or a
 * re-join.
 */
export async function getGroup(groupId: string): Promise<CommitteeRecord | null> {
  requireCurrentUser();
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(groupId)) throw new Error("A valid group ID is required.");
  const { db } = getFirebaseServices();
  const snapshot = await getDoc(doc(db, firebasePaths.committees, groupId));
  return snapshot.exists() ? ({ id: snapshot.id, ...snapshot.data() } as CommitteeRecord) : null;
}

export async function getCurrentMemberProfile(): Promise<MemberProfile | null> {
  const user = currentUser();
  if (!user) return null;
  const { db } = getFirebaseServices();
  const snapshot = await getDoc(doc(db, firebasePaths.users, user.uid));
  return snapshot.exists() ? (snapshot.data() as MemberProfile) : null;
}

/**
 * Read a group's PII-free roster. Firestore Rules allow this for an admin or
 * for a member of that same group; no email or private profile field is
 * returned by this helper.
 */
export async function listGroupMembers(committeeId: string): Promise<CommitteeMemberWithId[]> {
  requireCurrentUser();
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(committeeId)) throw new Error("A valid group ID is required.");
  const { db } = getFirebaseServices();
  const snapshot = await getDocs(query(
    collection(db, firebasePaths.committees, committeeId, firebasePaths.members),
    where("active", "==", true),
    orderBy("displayName", "asc"),
  ));
  return snapshot.docs
    .map((item) => ({ uid: item.id, ...item.data() }) as CommitteeMemberWithId)
    .sort((left, right) => left.displayName.localeCompare(right.displayName));
}

export interface CampaignWorkspace {
  campaign: CampaignRecord;
  targets: CampaignTarget[];
  criteria: RubricCriterion[];
  draft: CampaignDraft | null;
}

function sameStringList(left: readonly string[] | undefined, right: readonly string[]): boolean {
  return Array.isArray(left) && left.length === right.length && left.every((value, index) => value === right[index]);
}

/**
 * Load the authenticated user's campaign workspace from Firestore.
 *
 * Campaigns, targets, and criteria are read from the live campaign document;
 * no public campaign ID is consulted here. Admin claims are allowed by Rules,
 * while eligible members are checked by the campaign membership rule.
 */
export async function loadCampaignWorkspace(campaignId: string): Promise<CampaignWorkspace> {
  if (!campaignId || campaignId.length > 128) throw new Error("A valid campaign ID is required.");
  const user = requireCurrentUser();
  const { db } = getFirebaseServices();
  const campaignSnapshot = await getDoc(doc(db, firebasePaths.campaigns, campaignId));
  if (!campaignSnapshot.exists()) throw new Error("Campaign not found.");

  const campaign = { id: campaignSnapshot.id, ...campaignSnapshot.data() } as CampaignRecord;
  // The draft is addressed by campaign and caller alone, so it does not need
  // the rubric that used to be fetched ahead of it. Reading it in the same
  // round-trip takes a whole one off opening a group.
  const [targetSnapshot, criterionSnapshot, draftSnapshot] = await Promise.all([
    getDocs(query(collection(db, firebasePaths.campaigns, campaignId, firebasePaths.targets), orderBy("order", "asc"))),
    getDocs(query(collection(db, firebasePaths.campaigns, campaignId, firebasePaths.criteria), orderBy("order", "asc"))),
    // Draft documents are private to their owner, and this only ever reads the
    // caller's own: `drafts/{their uid}`, which is not somebody else's draft.
    //
    // Skipping this read for anyone holding the admin claim was how a leader
    // who is also an administrator got a second run at an evaluation they had
    // already submitted. Their own draft came back null, so the app read them
    // as not yet started and put them back on the score sheet; the ballot
    // route then discarded the resubmission as a duplicate without saying so.
    //
    // An administrator who is not a member of this campaign is still refused
    // by Rules. That read failing is expected and means only that there is no
    // draft of theirs to find, so it degrades to null instead of failing the
    // workspace.
    getDoc(
      doc(db, firebasePaths.campaigns, campaignId, firebasePaths.drafts, deterministicBallotId(user.uid)),
    ).catch(() => null),
  ]);
  const targets = targetSnapshot.docs
    .map((snapshot) => ({ id: snapshot.id, ...snapshot.data() }) as CampaignTarget)
    .filter((target) => target.active === true);
  const criteria = criterionSnapshot.docs
    .map((snapshot) => ({ id: snapshot.id, ...snapshot.data() }) as RubricCriterion)
    .filter((criterion) => criterion.active === true);

  // A freshly seeded draft intentionally has no targets: the trusted open
  // transition snapshots active group members into this campaign. Keep that
  // state loadable for admins, while still rejecting an opened campaign whose
  // roster was never frozen.
  const rubric = validateCampaignRubric(targets, criteria, {
    allowEmptyTargets: campaign.status === "draft" || campaign.status === "scheduled",
  });
  if (!rubric.ok) throw new Error(rubric.errors.join(" "));
  const activeTargetIds = activeCampaignTargets(targets).map((target) => target.id);
  const activeCriterionIds = activeRubricCriteria(criteria).map((criterion) => criterion.id);
  if (!sameStringList(campaign.targetIds, activeTargetIds) || !sameStringList(campaign.criterionIds, activeCriterionIds)) {
    throw new Error("Campaign targetIds/criterionIds do not match its active rubric documents.");
  }
  const expectedScoreKeys = expectedScoreKeysForRubric(targets, criteria);
  if (!sameStringList(campaign.expectedScoreKeys, expectedScoreKeys)) {
    throw new Error("Campaign expectedScoreKeys do not match its active target and criterion rubric.");
  }

  return {
    campaign,
    targets: activeCampaignTargets(targets),
    criteria: activeRubricCriteria(criteria),
    draft: draftSnapshot?.exists() ? ({ ...draftSnapshot.data() } as CampaignDraft) : null,
  };
}

export function campaignDoc(campaignId: string) {
  return doc(getFirebaseServices().db, firebasePaths.campaigns, campaignId);
}

export function campaignChildDoc(campaignId: string, child: string, childId: string) {
  return doc(getFirebaseServices().db, firebasePaths.campaigns, campaignId, child, childId);
}

export interface DraftInput {
  campaignId: string;
  /** The group this campaign belongs to; drafts are scoped to it. */
  committeeId: string;
  targets: readonly CampaignTarget[];
  criteria: readonly RubricCriterion[];
  answers: Partial<BallotAnswers>;
  rubricVersion: number;
  /** Cells interacted with by the voter, including cells changed back to 10. */
  touchedScoreKeys?: readonly string[];
}

const MAX_TOUCHED_SCORE_KEYS = 1000;

function normaliseTouchedScoreKeys(
  touchedScoreKeys: readonly string[] | undefined,
  expectedScoreKeys: readonly string[],
): string[] {
  if (touchedScoreKeys === undefined) return [];
  if (!Array.isArray(touchedScoreKeys) || touchedScoreKeys.length > MAX_TOUCHED_SCORE_KEYS) {
    throw new Error("touchedScoreKeys must be a bounded list of score keys.");
  }
  const expected = new Set(expectedScoreKeys);
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const key of touchedScoreKeys) {
    if (typeof key !== "string" || !expected.has(key)) {
      throw new Error("touchedScoreKeys contains an unknown score key.");
    }
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(key);
    }
  }
  return unique;
}

export async function saveCampaignDraft(input: DraftInput): Promise<void> {
  const user = requireCurrentUser();
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(input.committeeId)) throw new Error("Join a group before saving scores.");
  const validation = validateBallot(input.targets, input.criteria, input.answers, { allowPartial: true });
  if (!validation.ok || !validation.normalizedAnswers) throw new Error(validation.errors.join(" "));
  const { db } = getFirebaseServices();
  const campaignSnapshot = await getDoc(doc(db, firebasePaths.campaigns, input.campaignId));
  if (!campaignSnapshot.exists()) throw new Error("Campaign not found.");
  const campaign = campaignSnapshot.data() as CampaignRecord;
  if (!canVoterAnswerCampaign(campaign, user.uid)) {
    throw new Error("This evaluation opened before you joined, so you cannot answer this run. You will be included in the next one.");
  }
  const expectedScoreKeys = expectedScoreKeysForRubric(
    input.targets as CampaignTarget[],
    input.criteria as RubricCriterion[],
  );
  if (!sameStringList(campaign.expectedScoreKeys, expectedScoreKeys)) {
    throw new Error("Campaign expectedScoreKeys do not match the supplied rubric.");
  }
  const touchedScoreKeys = normaliseTouchedScoreKeys(input.touchedScoreKeys, expectedScoreKeys);
  const draftRef = campaignChildDoc(input.campaignId, firebasePaths.drafts, deterministicBallotId(user.uid));
  await runTransaction(db, async (transaction) => {
    const existing = await transaction.get(draftRef);
    if (existing.exists() && (existing.data() as CampaignDraft).state === "submitted") {
      throw new AlreadySubmittedError();
    }
    if (existing.exists() && (existing.data() as CampaignDraft).committeeId !== input.committeeId) {
      throw new Error("This group changed after you started scoring. Reload before submitting.");
    }
    // No pre-filled scores. A draft holds what somebody actually chose, so an
    // unanswered criterion stays absent rather than arriving as an opinion
    // nobody gave.
    const existingAnswers = existing.exists()
      ? ((existing.data() as CampaignDraft).answers ?? {})
      : {};
    const mergedAnswers: BallotAnswers = structuredClone(existingAnswers) as BallotAnswers;
    for (const [targetId, criterionAnswers] of Object.entries(validation.normalizedAnswers as BallotAnswers)) {
      mergedAnswers[targetId] = { ...(mergedAnswers[targetId] ?? {}), ...criterionAnswers };
    }
    const existingTouched = existing.exists()
      ? normaliseTouchedScoreKeys((existing.data() as CampaignDraft).touchedScoreKeys ?? [], expectedScoreKeys)
      : [];
    const mergedTouched = Array.from(new Set([...existingTouched, ...touchedScoreKeys]));
    const payload: Record<string, unknown> = {
      ownerUid: user.uid,
      committeeId: input.committeeId,
      state: "draft",
      answers: mergedAnswers,
      rubricVersion: input.rubricVersion,
      scoreKeys: expectedScoreKeys,
      touchedScoreKeys: mergedTouched,
      // Now a count of what is still unanswered rather than what was left on
      // a default, which is the same arithmetic about a different thing.
      untouchedDefaultCount: expectedScoreKeys.length - mergedTouched.length,
      updatedAt: serverTimestamp(),
    };
    if (!existing.exists()) {
      payload.startedAt = serverTimestamp();
      payload.defaultInitializationPolicy = NO_DEFAULT_SCORE_POLICY;
      payload.defaultInitializationVersion = "1";
      payload.defaultInitializedAt = serverTimestamp();
    }
    transaction.set(draftRef, payload, { merge: true });
  });
}

export type SubmitBallotInput = DraftInput;

/**
 * Resolves `{ alreadySubmitted: true }` when a ballot for this campaign was
 * already on file. The route is deterministic by UID and refuses to overwrite
 * one, so the scores just sent were not recorded — the caller has to say so
 * rather than show a confirmation for something that did not happen.
 */
export async function submitCampaignBallot(input: SubmitBallotInput): Promise<{ alreadySubmitted: boolean }> {
  const validation = validateBallot(input.targets, input.criteria, input.answers);
  if (!validation.ok || !validation.normalizedAnswers) throw new Error(validation.errors.join(" "));
  // Persist the complete explicit score map first. This also creates a fresh
  // draft containing default-10 cells when the voter never changed a score.
  // A lost API response can leave both ballot and submitted draft in
  // Firestore. In that case, skip the draft rewrite and let the route's
  // deterministic ballot lookup return its idempotent already-submitted result.
  try {
    await saveCampaignDraft(input);
  } catch (error) {
    if (!(error instanceof AlreadySubmittedError)) throw error;
  }
  const result = await authenticatedJsonRequest<{ submitted?: boolean; alreadySubmitted?: boolean; scoreCount?: number }>("/api/ballots/submit", {
    campaignId: input.campaignId,
    rubricVersion: input.rubricVersion,
    committeeId: input.committeeId,
    reviewAcknowledged: true,
  });
  return { alreadySubmitted: result?.alreadySubmitted === true };
}

export async function isAdminClaim(
  user: User | null = currentUser(),
  forceRefresh = false,
): Promise<boolean> {
  // Claims are authoritative only after Firebase has returned an ID-token
  // result. Firestore Rules remain the security boundary for every write.
  if (!user) return false;
  const token = await user.getIdTokenResult(forceRefresh);
  return token.claims.role === "admin" || token.claims.admin === true;
}

export type CampaignAdminState = "open" | "paused" | "closed";

/**
 * Update the campaign window through the bearer-authenticated server route.
 * The route allows the group's leader as well as an administrator.
 */
export async function updateCampaignState(
  campaignId: string,
  state: CampaignAdminState,
  options: { rosterMemberIds?: readonly string[] } = {},
): Promise<void> {
  requireCurrentUser();
  await authenticatedJsonRequest<{ campaign: CampaignRecord; frozenTargetCount?: number }>(`/api/campaigns/${encodeURIComponent(campaignId)}/state`, {
    state,
    ...(options.rosterMemberIds ? {
      rosterConfirmed: true,
      rosterMemberIds: [...options.rosterMemberIds],
    } : {}),
  });
}

export async function renameCurrentProfile(displayName: string): Promise<{ displayName: string; created: boolean }> {
  const user = requireCurrentUser();
  const validation = validateOnboarding({
    fullName: displayName,
    email: normalizeEmail(user.email || ""),
    joinCode: "PROFILE",
  });
  if (!validation.ok || !validation.value) {
    throw new Error(validation.errors.fullName ?? "Enter your first and last name.");
  }
  return authenticatedJsonRequest<{ displayName: string; created: boolean }>("/api/profile", {
    displayName: validation.value.fullName,
  });
}

export async function renameGroup(groupId: string, name: string): Promise<{ id: string; name: string }> {
  requireCurrentUser();
  const normalized = name.trim().replace(/\s+/g, " ");
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(groupId) || normalized.length < 2 || normalized.length > 120) {
    throw new Error("Enter a valid group name.");
  }
  return authenticatedJsonRequest<{ id: string; name: string }>(
    `/api/groups/${encodeURIComponent(groupId)}`,
    { name: normalized },
  );
}

/** Fetch the leader/admin-only invite that is active and not expired now. */
export interface GroupInvite {
  joinCode: string;
  /** False when the leader has paused the code against new joins. */
  active: boolean;
}

export async function getGroupInviteCode(groupId: string): Promise<GroupInvite> {
  requireCurrentUser();
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(groupId)) throw new Error("A valid group ID is required.");
  return authenticatedJsonRequest<GroupInvite>(`/api/groups/${encodeURIComponent(groupId)}/invite`);
}

/**
 * Every event this group has run, with what the signed-in member did about
 * each one. A reusable group points at one campaign at a time, so this is the
 * only way a member can see the events they already answered.
 */
export async function listMyGroupEvaluations(groupId: string): Promise<MemberEvaluationHistory> {
  requireCurrentUser();
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(groupId)) throw new Error("A valid group ID is required.");
  return authenticatedJsonRequest<MemberEvaluationHistory>(
    `/api/groups/${encodeURIComponent(groupId)}/history`,
  );
}

/**
 * Archive a group or bring it back. Archiving deactivates it: scoring stops
 * and it leaves members' dashboards, while every ballot and result is kept.
 */
export async function setGroupArchived(groupId: string, archived: boolean): Promise<void> {
  requireCurrentUser();
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(groupId)) throw new Error("A valid group ID is required.");
  await authenticatedJsonRequest(
    `/api/groups/${encodeURIComponent(groupId)}/archive`,
    { active: !archived },
    { method: "PATCH" },
  );
}

/**
 * Run this group's event again.
 *
 * A leader gets a request an administrator has to answer; an administrator is
 * the answer, so theirs happens straight away. Either way the run being
 * replaced keeps every ballot it was given — it is archived, not reset — so a
 * redo asked for by mistake loses nothing.
 */
export async function requestGroupRedo(
  groupId: string,
  reason: string,
): Promise<{ redone: boolean; requestId?: string; campaignId?: string }> {
  requireCurrentUser();
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(groupId)) throw new Error("A valid group ID is required.");
  const text = reason.trim().replace(/\s+/g, " ");
  if (text.length < 3 || text.length > 300) {
    throw new Error("Say in a sentence what needs correcting.");
  }
  return authenticatedJsonRequest<{ redone: boolean; requestId?: string; campaignId?: string }>(
    `/api/groups/${encodeURIComponent(groupId)}/redo`,
    { reason: text },
  );
}

/** Pending redo requests and every run that has already been replaced. */
export async function listRedos(): Promise<RedoOverview> {
  requireCurrentUser();
  return authenticatedJsonRequest<RedoOverview>("/api/redo-requests");
}

/** Approve a leader's redo, which performs it, or decline it. Admin only. */
export async function decideRedo(
  requestId: string,
  decision: "approved" | "declined",
): Promise<void> {
  requireCurrentUser();
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(requestId)) throw new Error("A valid request ID is required.");
  await authenticatedJsonRequest(
    `/api/redo-requests/${encodeURIComponent(requestId)}`,
    { decision },
    { method: "PATCH" },
  );
}

/**
 * Arrange the order a group's people are scored in. Leader or admin.
 *
 * Refused while the evaluation is open, because the order that matters is
 * already frozen into its targets by then.
 */
export async function reorderGroupRoster(
  groupId: string,
  memberIds: readonly string[],
): Promise<void> {
  requireCurrentUser();
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(groupId)) throw new Error("A valid group ID is required.");
  await authenticatedJsonRequest(
    `/api/groups/${encodeURIComponent(groupId)}/roster-order`,
    { memberIds: [...memberIds] },
    { method: "PATCH" },
  );
}

/**
 * Say whether a group is a real committee. Admin only.
 *
 * Verified groups may run chapter events; unverified ones may do everything
 * else and simply cannot join one.
 */
export async function setGroupVerified(groupId: string, verified: boolean): Promise<void> {
  requireCurrentUser();
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(groupId)) throw new Error("A valid group ID is required.");
  await authenticatedJsonRequest(
    `/api/groups/${encodeURIComponent(groupId)}/verify`,
    { verified },
    { method: "PATCH" },
  );
}

/** Hand a group to another of its members. Leader or admin only. */
export async function transferGroupLeadership(groupId: string, uid: string): Promise<void> {
  requireCurrentUser();
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(groupId) || !/^[A-Za-z0-9_-]{1,128}$/.test(uid)) {
    throw new Error("A valid group and member are required.");
  }
  await authenticatedJsonRequest(
    `/api/groups/${encodeURIComponent(groupId)}/leader`,
    { uid },
    { method: "PATCH" },
  );
}

/**
 * Add somebody to the roster before they have signed in, so a group is not
 * held up by the last person to make an account. They are scored from the
 * moment they exist and cannot submit until they claim the row themselves.
 */
export async function addPlaceholderMember(
  groupId: string,
  displayName: string,
  position: "member" | "president" | "execom" = "member",
): Promise<{ id: string; displayName: string }> {
  requireCurrentUser();
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(groupId)) throw new Error("A valid group ID is required.");
  const name = displayName.trim().replace(/\s+/g, " ");
  if (name.length < 2 || name.length > 120) throw new Error("Enter their full name.");
  return authenticatedJsonRequest<{ id: string; displayName: string }>(
    `/api/groups/${encodeURIComponent(groupId)}/placeholders`,
    { displayName: name, position },
  );
}

/**
 * Take over a placeholder. Passing no uid claims it for yourself, which is
 * the ordinary case; a leader may pass one to correct a wrong claim, or null
 * to release it.
 */
export async function claimPlaceholderMember(
  groupId: string,
  memberId: string,
  options: { uid?: string | null; displayName?: string } = {},
): Promise<void> {
  requireCurrentUser();
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(groupId) || !/^[A-Za-z0-9_-]{1,128}$/.test(memberId)) {
    throw new Error("A valid group and name are required.");
  }
  await authenticatedJsonRequest(
    `/api/groups/${encodeURIComponent(groupId)}/placeholders/${encodeURIComponent(memberId)}`,
    {
      ...(options.uid === undefined ? {} : { uid: options.uid }),
      // Sent so the roster can take this person's own spelling of their name
      // when it differs from the leader's only by case.
      ...(options.displayName ? { displayName: options.displayName } : {}),
    },
    { method: "PATCH" },
  );
}

/** Remove a placeholder nobody has claimed. Leader or administrator only. */
export async function removePlaceholderMember(groupId: string, memberId: string): Promise<void> {
  requireCurrentUser();
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(groupId) || !/^[A-Za-z0-9_-]{1,128}$/.test(memberId)) {
    throw new Error("A valid group and name are required.");
  }
  await authenticatedJsonRequest(
    `/api/groups/${encodeURIComponent(groupId)}/placeholders/${encodeURIComponent(memberId)}`,
    undefined,
    { method: "DELETE" },
  );
}

/**
 * List a group for everybody, or take it back to its code. The code itself is
 * untouched and keeps working either way; this only decides whether people
 * outside the group can find it.
 */
export async function setGroupVisibility(
  groupId: string,
  visibility: "public" | "code",
): Promise<void> {
  requireCurrentUser();
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(groupId)) throw new Error("A valid group ID is required.");
  await authenticatedJsonRequest(
    `/api/groups/${encodeURIComponent(groupId)}/visibility`,
    { visibility },
    { method: "PATCH" },
  );
}

/** Stop or resume new joins once the roster is complete. */
export async function setGroupInviteActive(groupId: string, active: boolean): Promise<GroupInvite> {
  requireCurrentUser();
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(groupId)) throw new Error("A valid group ID is required.");
  return authenticatedJsonRequest<GroupInvite>(
    `/api/groups/${encodeURIComponent(groupId)}/invite`,
    { active },
    { method: "PATCH" },
  );
}

/** List join codes for the admin console; Rules enforce the admin boundary. */
export async function listJoinCodes(): Promise<JoinCodeRecord[]> {
  const user = requireCurrentUser();
  if (!(await isAdminClaim(user))) throw new Error("Administrator access is required.");
  const { db } = getFirebaseServices();
  const snapshot = await getDocs(collection(db, firebasePaths.joinCodes));
  return snapshot.docs
    .map((item) => ({ id: item.id, ...item.data() }) as JoinCodeRecord)
    .sort((left, right) => left.id.localeCompare(right.id));
}

/** List groups for the admin console; Rules enforce the admin boundary. */
export async function listCommittees(): Promise<CommitteeRecord[]> {
  const user = requireCurrentUser();
  if (!(await isAdminClaim(user))) throw new Error("Administrator access is required.");
  const { db } = getFirebaseServices();
  const snapshot = await getDocs(collection(db, firebasePaths.committees));
  return snapshot.docs
    .map((item) => ({ id: item.id, ...item.data() }) as CommitteeRecord)
    .sort((left, right) => left.name.localeCompare(right.name));
}

export interface CreatedGroup {
  group: CommitteeRecord;
  joinCode: string;
}

/**
 * Create a group with its evaluation and code. Any signed-in member may do
 * this and becomes the group's leader; the route is the authority.
 */
export async function createGroup(input: {
  name: string;
  /** "public" lists it for everybody to join; the default keeps it code-only. */
  visibility?: "public" | "code";
  /** Required only on the very first group, when no profile exists yet. */
  displayName?: string;
  joinCode?: string;
  endsAt?: string;
  join?: boolean;
}): Promise<CreatedGroup> {
  requireCurrentUser();
  const name = input.name.trim().replace(/\s+/g, " ");
  if (name.length < 2 || name.length > 120) throw new Error("Enter a group name.");
  return authenticatedJsonRequest<CreatedGroup>("/api/groups", {
    name,
    ...(input.displayName ? { displayName: input.displayName.trim().replace(/\s+/g, " ") } : {}),
    ...(input.joinCode ? { joinCode: normalizeJoinCode(input.joinCode) } : {}),
    ...(input.endsAt ? { endsAt: input.endsAt } : {}),
    ...(input.join === undefined ? {} : { join: input.join }),
    ...(input.visibility ? { visibility: input.visibility } : {}),
  });
}

export async function listEvents(): Promise<EventRecord[]> {
  requireCurrentUser();
  const { db } = getFirebaseServices();
  const snapshot = await getDocs(collection(db, "events"));
  return snapshot.docs
    .map((item) => ({ id: item.id, ...item.data() }) as EventRecord)
    .sort((left, right) => left.title.localeCompare(right.title));
}

export async function createEvent(title: string): Promise<EventRecord> {
  requireCurrentUser();
  const normalized = title.trim().replace(/\s+/g, " ");
  if (normalized.length < 2 || normalized.length > 120) throw new Error("Enter an event name.");
  return authenticatedJsonRequest<EventRecord>("/api/events", { title: normalized });
}

/**
 * Rename an event. Campaigns copied the title when each group selected it, so
 * the route carries the new name to them and reports how many it reached.
 */
export async function renameEvent(eventId: string, title: string): Promise<{ renamedCampaigns: number }> {
  requireCurrentUser();
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(eventId)) throw new Error("A valid event ID is required.");
  const normalized = title.trim().replace(/\s+/g, " ");
  if (normalized.length < 2 || normalized.length > 120) throw new Error("Enter an event name.");
  return authenticatedJsonRequest<{ renamedCampaigns: number }>(
    `/api/events/${encodeURIComponent(eventId)}`,
    { title: normalized },
    { method: "PATCH" },
  );
}

/**
 * Set the deadline every group running this event shares, or take it off by
 * passing null. Campaigns copied it when each group selected the event, so the
 * route carries the new one to them and reports how many it reached.
 *
 * A leader closing their own group early still ends it early. This is the
 * outer bound none of them can run past.
 */
export async function setEventDeadline(
  eventId: string,
  endsAt: Date | null,
): Promise<{ renamedCampaigns: number }> {
  requireCurrentUser();
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(eventId)) throw new Error("A valid event ID is required.");
  if (endsAt && !Number.isFinite(endsAt.getTime())) throw new Error("Enter a valid closing date.");
  if (endsAt && endsAt.getTime() <= Date.now()) throw new Error("Pick a closing date in the future.");
  return authenticatedJsonRequest<{ renamedCampaigns: number }>(
    `/api/events/${encodeURIComponent(eventId)}`,
    { endsAt: endsAt ? endsAt.toISOString() : null },
    { method: "PATCH" },
  );
}

/**
 * Archive an event or bring it back. Archiving only takes it out of the
 * pickers; campaigns already created from it keep their scores and results.
 */
export async function setEventActive(eventId: string, active: boolean): Promise<void> {
  requireCurrentUser();
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(eventId)) throw new Error("A valid event ID is required.");
  await authenticatedJsonRequest(
    `/api/events/${encodeURIComponent(eventId)}`,
    { active },
    { method: "PATCH" },
  );
}

/** Close every group's evaluation for one event. Final, like a single close. */
export async function closeEventEverywhere(eventId: string): Promise<{ closed: number; alreadyClosed: number }> {
  requireCurrentUser();
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(eventId)) throw new Error("A valid event ID is required.");
  return authenticatedJsonRequest<{ closed: number; alreadyClosed: number }>(
    `/api/events/${encodeURIComponent(eventId)}/close`,
  );
}

export async function selectGroupEvent(groupId: string, eventId: string): Promise<{ campaignId: string }> {
  requireCurrentUser();
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(groupId) || !/^[A-Za-z0-9_-]{1,128}$/.test(eventId)) {
    throw new Error("Choose a valid group and event.");
  }
  return authenticatedJsonRequest<{ campaignId: string }>(
    `/api/groups/${encodeURIComponent(groupId)}/events/${encodeURIComponent(eventId)}`,
    {},
  );
}

export async function getEventResults(eventId: string): Promise<EventResults> {
  requireCurrentUser();
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(eventId)) throw new Error("Choose a valid event.");
  return authenticatedJsonRequest<EventResults>(`/api/events/${encodeURIComponent(eventId)}/results`);
}

/**
 * Club-wide people who are evaluated in every group. Admin-only by Rules;
 * members meet them as ordinary campaign targets once a facilitator opens.
 */
export async function listGlobalTargets(): Promise<GlobalTargetWithId[]> {
  const user = requireCurrentUser();
  if (!(await isAdminClaim(user))) throw new Error("Administrator access is required.");
  const { db } = getFirebaseServices();
  const snapshot = await getDocs(collection(db, firebasePaths.globalTargets));
  return snapshot.docs
    .map((item) => ({ id: item.id, ...item.data() }) as GlobalTargetWithId)
    .sort((left, right) => left.order - right.order ||
      left.displayName.localeCompare(right.displayName));
}

export async function addGlobalTarget(input: {
  displayName: string;
  title: string;
  email?: string;
}): Promise<GlobalTargetWithId> {
  requireCurrentUser();
  const displayName = input.displayName.trim().replace(/\s+/g, " ");
  if (displayName.length < 2 || displayName.length > 120) throw new Error("Enter the person's full name.");
  const title = input.title.trim().replace(/\s+/g, " ");
  if (title.length < 2 || title.length > 120) throw new Error("Enter the person's title.");
  return authenticatedJsonRequest<GlobalTargetWithId>("/api/global-targets", {
    displayName,
    title,
    ...(input.email?.trim() ? { email: input.email.trim() } : {}),
  });
}

/** Toggle a club-wide person without losing their place in the order. */
/**
 * Set the order club-wide people are evaluated in. They lead every group's
 * sheet, so this decides who the whole chapter scores first. The full list is
 * sent, because that is what was decided; one move at a time can race.
 */
export async function reorderGlobalTargets(ids: readonly string[]): Promise<void> {
  const user = requireCurrentUser();
  if (!(await isAdminClaim(user))) throw new Error("Administrator access is required.");
  if (ids.length === 0 || ids.some((id) => !/^[A-Za-z0-9_-]{1,128}$/.test(id))) {
    throw new Error("A valid list of club-wide people is required.");
  }
  await authenticatedJsonRequest("/api/global-targets/reorder", { ids: [...ids] });
}

export async function setGlobalTargetActive(targetId: string, active: boolean): Promise<void> {
  const user = requireCurrentUser();
  if (!(await isAdminClaim(user))) throw new Error("Administrator access is required.");
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(targetId)) throw new Error("A valid person ID is required.");
  const { db } = getFirebaseServices();
  await updateDoc(doc(db, firebasePaths.globalTargets, targetId), { active, updatedAt: serverTimestamp() });
}

export async function removeGlobalTarget(targetId: string): Promise<void> {
  const user = requireCurrentUser();
  if (!(await isAdminClaim(user))) throw new Error("Administrator access is required.");
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(targetId)) throw new Error("A valid person ID is required.");
  const { db } = getFirebaseServices();
  await deleteDoc(doc(db, firebasePaths.globalTargets, targetId));
}

/**
 * Attach a Google account to a club-wide person that already exists, or pass
 * null to clear the link. Linking is what merges an officer who is also a
 * group member into a single roster row the next time a group opens.
 */
export async function linkGlobalTarget(
  targetId: string,
  link: { uid: string } | { email: string } | null,
): Promise<{ linkedUid: string | null; linkedEmail: string | null }> {
  requireCurrentUser();
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(targetId)) throw new Error("A valid person ID is required.");
  const body = link === null
    ? { linkedUid: null }
    : "uid" in link
      ? { linkedUid: link.uid }
      : { linkedEmail: link.email.trim().toLowerCase() };
  if (link !== null && "email" in link && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(link.email.trim())) {
    throw new Error("Enter a valid Google email address.");
  }
  return authenticatedJsonRequest<{ linkedUid: string | null; linkedEmail: string | null }>(
    `/api/global-targets/${encodeURIComponent(targetId)}`,
    body,
    { method: "PATCH" },
  );
}

/** Every account that has signed in, for the admin people directory. */
export async function listUsers(): Promise<AdminUserList> {
  requireCurrentUser();
  return authenticatedJsonRequest<AdminUserList>("/api/users");
}

/** Grant or revoke the admin claim. The person picks it up at next sign-in. */
export async function setUserAdmin(uid: string, admin: boolean): Promise<void> {
  requireCurrentUser();
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(uid)) throw new Error("A valid account ID is required.");
  await authenticatedJsonRequest(`/api/users/${encodeURIComponent(uid)}`, { admin }, { method: "PATCH" });
}

/** Remove someone from a group, or put them back. */
export async function setUserGroupMembership(
  uid: string,
  groupId: string,
  active: boolean,
): Promise<void> {
  requireCurrentUser();
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(uid) || !/^[A-Za-z0-9_-]{1,128}$/.test(groupId)) {
    throw new Error("A valid account and group are required.");
  }
  await authenticatedJsonRequest(
    `/api/users/${encodeURIComponent(uid)}/memberships/${encodeURIComponent(groupId)}`,
    { active },
    { method: "PATCH" },
  );
}

/** Leave a group the signed-in member belongs to. */
export async function leaveGroup(groupId: string): Promise<void> {
  const user = requireCurrentUser();
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(groupId)) {
    throw new Error("A valid group is required.");
  }
  await authenticatedJsonRequest(
    `/api/users/${encodeURIComponent(user.uid)}/memberships/${encodeURIComponent(groupId)}`,
    { active: false },
    { method: "PATCH" },
  );
}

export interface CampaignResults extends CampaignMetrics {
  campaignId: string;
  /** Participation counts, never suppressed and never naming a respondent. */
  progress?: { eligible: number; started: number; submitted: number };
}

/**
 * Who on the roster has answered, for the leader chasing them or the
 * administrator standing in. Whether, never what: the route returns no score
 * and no draft content.
 */
export async function getCampaignParticipation(campaignId: string): Promise<CampaignParticipation> {
  requireCurrentUser();
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(campaignId)) throw new Error("A valid evaluation is required.");
  return authenticatedJsonRequest<CampaignParticipation>(
    `/api/campaigns/${encodeURIComponent(campaignId)}/participation`,
  );
}

/**
 * Privacy-safe aggregates for a group's leader or an administrator. The route
 * checks `committees/{groupId}.ownerUid`; the client only carries the token.
 */
export async function getCampaignResults(campaignId: string): Promise<CampaignResults> {
  requireCurrentUser();
  return authenticatedJsonRequest<CampaignResults>(`/api/campaigns/${encodeURIComponent(campaignId)}/results`);
}

export type { Auth, FirebaseApp, Firestore, User };
export type {
  CommitteeMemberRecord,
  EventRecord,
  CommitteeMemberWithId,
  CommitteeRecord,
  GlobalTargetRecord,
  GlobalTargetWithId,
  GroupMembershipRecord,
  GroupMembershipWithId,
  JoinCodeRecord,
  MemberProfile,
  CampaignRecord,
  CampaignTarget,
  RubricCriterion,
};
