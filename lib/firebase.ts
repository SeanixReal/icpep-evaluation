import {
  GoogleAuthProvider,
  browserLocalPersistence,
  browserSessionPersistence,
  connectAuthEmulator,
  createUserWithEmailAndPassword,
  getAuth,
  getRedirectResult,
  onAuthStateChanged,
  setPersistence,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type Auth,
  type User,
} from "firebase/auth";
import { connectFunctionsEmulator, getFunctions, httpsCallable, type Functions } from "firebase/functions";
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
  setDoc,
  updateDoc,
  type Firestore,
} from "firebase/firestore";
import {
  activeCampaignTargets,
  activeRubricCriteria,
  deterministicBallotId,
  createDefaultBallotAnswers,
  expectedScoreKeysForRubric,
  isJoinCodeUsable,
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
  CampaignMetrics,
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
  functions: Functions;
}

export class FirebaseConfigurationError extends Error {
  constructor(message = "Firebase is not configured. Copy .env.example to .env.local and fill the public web config.") {
    super(message);
    this.name = "FirebaseConfigurationError";
  }
}

export class JoinCodeValidationError extends Error {
  constructor(message = "That join code is invalid, inactive, or expired.") {
    super(message);
    this.name = "JoinCodeValidationError";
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
  const functionsRegion = cleanEnv(process.env.NEXT_PUBLIC_FIREBASE_FUNCTIONS_REGION) || "asia-southeast1";
  const functions = getFunctions(app, functionsRegion);

  if (shouldUseEmulators() && !emulatorConnections) {
    const host = cleanEnv(process.env.NEXT_PUBLIC_FIREBASE_EMULATOR_HOST) || "127.0.0.1";
    const authPort = Number(cleanEnv(process.env.NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_PORT) || 9099);
    const firestorePort = Number(cleanEnv(process.env.NEXT_PUBLIC_FIREBASE_FIRESTORE_EMULATOR_PORT) || 8080);
    connectAuthEmulator(auth, `http://${host}:${authPort}`, { disableWarnings: true });
    connectFirestoreEmulator(db, host, firestorePort);
    const functionsPort = Number(cleanEnv(process.env.NEXT_PUBLIC_FIREBASE_FUNCTIONS_EMULATOR_PORT) || 5001);
    connectFunctionsEmulator(functions, host, functionsPort);
    emulatorConnections = true;
  }

  services = { app, auth, db, functions };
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

function userProvider(user: User): MemberProfile["authProvider"] {
  const provider = user.providerData[0]?.providerId;
  return provider === "google.com" ? "google.com" : "password";
}

function userProfilePayload(user: User, input: { displayName: string; email: string; joinCode: JoinCodeRecord }): Omit<MemberProfile, "createdAt" | "updatedAt"> {
  return {
    displayName: input.displayName,
    // Auth is the source of truth for the email stored in the member profile.
    // In particular, Google onboarding must not let a form field overwrite it.
    email: normalizeEmail(user.email || ""),
    role: "member",
    committeeId: input.joinCode.committeeId,
    joinCodeId: input.joinCode.id,
    photoURL: user.photoURL ?? null,
    authProvider: userProvider(user),
  };
}

export async function getJoinCode(joinCode: string): Promise<JoinCodeRecord> {
  const { db } = getFirebaseServices();
  const id = normalizeJoinCode(joinCode);
  const snapshot = await getDoc(doc(db, firebasePaths.joinCodes, id));
  if (!snapshot.exists()) throw new JoinCodeValidationError();
  const record = { id: snapshot.id, ...snapshot.data() } as JoinCodeRecord;
  if (!isJoinCodeUsable(record)) throw new JoinCodeValidationError();
  return record;
}

export async function completeMemberOnboarding(input: RegistrationOnboardingInput): Promise<User> {
  const user = requireCurrentUser();
  // Ignore any stale/mismatched form email and validate against the current
  // Firebase Auth identity. Firestore Rules enforce the same invariant.
  const result = validateOnboarding({ ...input, email: normalizeEmail(user.email || "") });
  if (!result.ok || !result.value) throw new Error(Object.values(result.errors).join(" "));
  const joinCode = await getJoinCode(result.value.joinCode);
  const { db } = getFirebaseServices();
  const profile = userProfilePayload(user, {
    displayName: result.value.fullName,
    email: normalizeEmail(user.email || ""),
    joinCode,
  });
  await setDoc(
    doc(db, firebasePaths.users, user.uid),
    { ...profile, createdAt: serverTimestamp(), updatedAt: serverTimestamp() },
    { merge: false },
  );
  return user;
}

export async function registerWithEmail(input: RegistrationOnboardingInput): Promise<User> {
  if (input.password === undefined) throw new Error("A password is required for email registration.");
  const result = validateOnboarding(input);
  if (!result.ok || !result.value) throw new Error(Object.values(result.errors).join(" "));
  // Validate the bearer code before creating Auth state, so a typo cannot leave
  // an orphan account that the user cannot complete.
  const joinCode = await getJoinCode(result.value.joinCode);
  const { auth } = getFirebaseServices();
  const credential = await createUserWithEmailAndPassword(auth, result.value.email, result.value.password);
  const profile = userProfilePayload(credential.user, {
    displayName: result.value.fullName,
    email: result.value.email,
    joinCode,
  });
  try {
    const { db } = getFirebaseServices();
    await setDoc(
      doc(db, firebasePaths.users, credential.user.uid),
      { ...profile, createdAt: serverTimestamp(), updatedAt: serverTimestamp() },
      { merge: false },
    );
  } catch (error) {
    // Do not silently create another Auth account on retry. The UI should offer
    // a profile-write retry or support repair using this already signed-in UID.
    throw new Error(`Account created but member profile could not be saved: ${error instanceof Error ? error.message : "unknown error"}`);
  }
  return credential.user;
}

export async function signInWithEmail(email: string, password: string): Promise<User> {
  const { auth } = getFirebaseServices();
  const credential = await signInWithEmailAndPassword(auth, normalizeEmail(email), password);
  return credential.user;
}

export async function signInWithGoogle(options: { redirect?: boolean } = {}): Promise<User | null> {
  const { auth } = getFirebaseServices();
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  if (options.redirect) {
    await signInWithRedirect(auth, provider);
    return null;
  }
  const credential = await signInWithPopup(auth, provider);
  return credential.user;
}

export async function resolveGoogleRedirect(): Promise<User | null> {
  const { auth } = getFirebaseServices();
  const result = await getRedirectResult(auth);
  return result?.user ?? null;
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

  const rubric = validateCampaignRubric(targets, criteria);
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
  requireCurrentUser();
  const validation = validateBallot(input.targets, input.criteria, input.answers);
  if (!validation.ok || !validation.normalizedAnswers) throw new Error(validation.errors.join(" "));
  // Persist the complete explicit score map first. This also creates a fresh
  // draft containing default-10 cells when the voter never changed a score.
  // A lost callable response can leave both ballot and submitted draft in
  // Firestore. In that case, skip the draft rewrite and let the callable's
  // deterministic ballot lookup return its idempotent already-submitted result.
  try {
    await saveCampaignDraft(input);
  } catch (error) {
    if (!(error instanceof AlreadySubmittedError)) throw error;
  }
  const callable = httpsCallable<{
    campaignId: string;
    rubricVersion: number;
    committeeId: string;
    reviewAcknowledged: boolean;
  }, { alreadySubmitted?: boolean }>(getFirebaseServices().functions, "submitBallot");
  await callable({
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

/** Update the campaign window using an ID-token admin claim and server time. */
export async function updateCampaignState(campaignId: string, state: CampaignAdminState): Promise<void> {
  const user = requireCurrentUser();
  if (!(await isAdminClaim(user))) throw new Error("Administrator access is required.");
  const { db } = getFirebaseServices();
  await updateDoc(doc(db, firebasePaths.campaigns, campaignId), {
    status: state,
    manualOverride: state,
    updatedAt: serverTimestamp(),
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

/** Fetch privacy-safe aggregate results through the admin-only callable. */
export async function getCampaignResults(campaignId: string): Promise<CampaignResults> {
  const user = requireCurrentUser();
  if (!(await isAdminClaim(user))) throw new Error("Administrator access is required.");
  const callable = httpsCallable<{ campaignId: string }, CampaignResults>(getFirebaseServices().functions, "getCampaignResults");
  const result = await callable({ campaignId });
  return result.data;
}

export type { Auth, FirebaseApp, Firestore, User };
export type { CommitteeRecord, JoinCodeRecord, MemberProfile, CampaignRecord, CampaignTarget, RubricCriterion };
