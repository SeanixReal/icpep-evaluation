import {
  GoogleAuthProvider,
  browserLocalPersistence,
  browserSessionPersistence,
  connectAuthEmulator,
  getAuth,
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
  doc,
  getDoc,
  getDocs,
  getFirestore,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  where,
  type Firestore,
} from "firebase/firestore";
import {
  activeCampaignTargets,
  activeRubricCriteria,
  deterministicBallotId,
  createDefaultBallotAnswers,
  expectedScoreKeysForRubric,
  normalizeEmail,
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
  CampaignMetrics,
  CommitteeMemberRecord,
  CommitteeMemberWithId,
  CommitteeRecord,
  JoinCodeRecord,
  MemberProfile,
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

export const firebasePaths = {
  users: "users",
  committees: "committees",
  members: "members",
  joinCodes: "joinCodes",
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

export function getFirebaseServices(): FirebaseServices {
  if (services) return services;
  const config = getFirebaseConfig();
  const app = getApps().length > 0 ? getApp() : initializeApp(config);
  const auth = getAuth(app);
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
  options: { method?: "POST" | "GET" } = {},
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

export async function completeMemberOnboarding(input: RegistrationOnboardingInput): Promise<User> {
  const user = requireCurrentUser();
  // Ignore any stale/mismatched form email. The API derives private email and
  // Auth provider data from the verified Firebase ID token.
  const result = validateOnboarding({ ...input, email: normalizeEmail(user.email || "") });
  if (!result.ok || !result.value) throw new Error(Object.values(result.errors).join(" "));
  await authenticatedJsonRequest<{ profile: MemberProfile; membership: CommitteeMemberRecord }>("/api/onboard", {
    displayName: result.value.fullName,
    joinCode: result.value.joinCode,
  });
  return user;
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

export async function getCurrentMemberProfile(): Promise<MemberProfile | null> {
  const user = currentUser();
  if (!user) return null;
  const { db } = getFirebaseServices();
  const snapshot = await getDoc(doc(db, firebasePaths.users, user.uid));
  return snapshot.exists() ? (snapshot.data() as MemberProfile) : null;
}

/**
 * Read the authenticated member's PII-free group roster. Firestore Rules
 * require the caller's own active membership and matching committee; no email
 * or private profile fields are returned by this helper.
 */
export async function listMyGroupMembers(): Promise<CommitteeMemberWithId[]> {
  const profile = await getCurrentMemberProfile();
  if (!profile || profile.role !== "member") return [];
  const { db } = getFirebaseServices();
  const snapshot = await getDocs(query(
    collection(db, firebasePaths.committees, profile.committeeId, firebasePaths.members),
    where("active", "==", true),
    orderBy("displayName", "asc"),
  ));
  return snapshot.docs
    .map((item) => ({ uid: item.id, ...item.data() }) as CommitteeMemberWithId)
    .sort((left, right) => left.displayName.localeCompare(right.displayName));
}

/** Admin-only roster lookup used by the pre-open campaign console. */
export async function listGroupMembers(committeeId: string): Promise<CommitteeMemberWithId[]> {
  const user = requireCurrentUser();
  if (!(await isAdminClaim(user))) throw new Error("Administrator access is required.");
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(committeeId)) throw new Error("A valid committee ID is required.");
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
  const [targetSnapshot, criterionSnapshot] = await Promise.all([
    getDocs(query(collection(db, firebasePaths.campaigns, campaignId, firebasePaths.targets), orderBy("order", "asc"))),
    getDocs(query(collection(db, firebasePaths.campaigns, campaignId, firebasePaths.criteria), orderBy("order", "asc"))),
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

  // Draft documents are private to their owner. An admin can load the rubric
  // workspace for operational controls, but must not receive another user's
  // raw draft through this client helper.
  const draftSnapshot = await isAdminClaim(user)
    ? null
    : await getDoc(doc(db, firebasePaths.campaigns, campaignId, firebasePaths.drafts, deterministicBallotId(user.uid)));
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
  const profile = await getCurrentMemberProfile();
  if (!profile) throw new Error("Complete member onboarding before saving a draft.");
  const validation = validateBallot(input.targets, input.criteria, input.answers, { allowPartial: true });
  if (!validation.ok || !validation.normalizedAnswers) throw new Error(validation.errors.join(" "));
  const { db } = getFirebaseServices();
  const campaignSnapshot = await getDoc(doc(db, firebasePaths.campaigns, input.campaignId));
  if (!campaignSnapshot.exists()) throw new Error("Campaign not found.");
  const campaign = campaignSnapshot.data() as CampaignRecord;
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
    if (existing.exists() && (existing.data() as CampaignDraft).committeeId !== profile.committeeId) {
      throw new Error("Your committee changed after this draft started. Ask an administrator to resolve the enrollment before submitting.");
    }
    const existingAnswers = existing.exists()
      ? ((existing.data() as CampaignDraft).answers ?? {})
      : createDefaultBallotAnswers(input.targets, input.criteria);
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
      committeeId: profile.committeeId,
      state: "draft",
      answers: mergedAnswers,
      rubricVersion: input.rubricVersion,
      scoreKeys: expectedScoreKeys,
      touchedScoreKeys: mergedTouched,
      untouchedDefaultCount: expectedScoreKeys.length - mergedTouched.length,
      updatedAt: serverTimestamp(),
    };
    if (!existing.exists()) {
      payload.startedAt = serverTimestamp();
      payload.defaultInitializationPolicy = "explicit-score-10";
      payload.defaultInitializationVersion = "1";
      payload.defaultInitializedAt = serverTimestamp();
    }
    transaction.set(draftRef, payload, { merge: true });
  });
}

export interface SubmitBallotInput extends DraftInput {
  committeeId: string;
}

export async function submitCampaignBallot(input: SubmitBallotInput): Promise<void> {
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
  await authenticatedJsonRequest<{ submitted?: boolean; alreadySubmitted?: boolean; scoreCount?: number }>("/api/ballots/submit", {
    campaignId: input.campaignId,
    rubricVersion: input.rubricVersion,
    committeeId: input.committeeId,
    reviewAcknowledged: true,
  });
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

/** Update the campaign window through the bearer-authenticated server route. */
export async function updateCampaignState(campaignId: string, state: CampaignAdminState): Promise<void> {
  const user = requireCurrentUser();
  if (!(await isAdminClaim(user))) throw new Error("Administrator access is required.");
  await authenticatedJsonRequest<{ campaign: CampaignRecord; frozenTargetCount?: number }>(`/api/campaigns/${encodeURIComponent(campaignId)}/state`, {
    state,
  });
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

/** List committees for the admin console; Rules enforce the admin boundary. */
export async function listCommittees(): Promise<CommitteeRecord[]> {
  const user = requireCurrentUser();
  if (!(await isAdminClaim(user))) throw new Error("Administrator access is required.");
  const { db } = getFirebaseServices();
  const snapshot = await getDocs(collection(db, firebasePaths.committees));
  return snapshot.docs
    .map((item) => ({ id: item.id, ...item.data() }) as CommitteeRecord)
    .sort((left, right) => left.name.localeCompare(right.name));
}

export interface CampaignResults extends CampaignMetrics {
  campaignId: string;
}

/** Fetch privacy-safe aggregate results through the bearer-authenticated API. */
export async function getCampaignResults(campaignId: string): Promise<CampaignResults> {
  const user = requireCurrentUser();
  if (!(await isAdminClaim(user))) throw new Error("Administrator access is required.");
  return authenticatedJsonRequest<CampaignResults>(`/api/campaigns/${encodeURIComponent(campaignId)}/results`);
}

export type { Auth, FirebaseApp, Firestore, User };
export type {
  CommitteeMemberRecord,
  CommitteeMemberWithId,
  CommitteeRecord,
  JoinCodeRecord,
  MemberProfile,
  CampaignRecord,
  CampaignTarget,
  RubricCriterion,
};
