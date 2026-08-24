"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { AccessView, JoinGroupDialog, NameYourselfView, RestoringView, ShareInviteDialog } from "./components/access";
import { AdminConsole, type AdminResults, type RunView } from "./components/admin";
import {
  ClaimNameDialog,
  DonePanel,
  EvaluationHistoryPanel,
  GroupsDashboard,
  LeaderPanel,
  LeaveGroupDialog,
  RosterPanel,
  ScoreSheet,
  scoreKey,
  statusChip,
} from "./components/evaluate";
import { Icon } from "./components/icons";
import { BottomNav, Sidebar, TopBar } from "./components/shell";
import { canVoterAnswerCampaign, DEFAULT_SCALE_TOP, effectiveCampaignStatus, toMillis } from "../lib/evaluation";
import { captureAnalytics, identifyAnalytics, resetAnalytics } from "../lib/analytics";
import { buildGroupInviteUrl, inviteCodeFromHash, locationWithoutInvite } from "../lib/invites";
import {
  addGlobalTarget,
  addPlaceholderMember,
  claimPlaceholderMember,
  closeEventEverywhere,
  createEvent,
  createGroup,
  decideRedo,
  getCampaignParticipation,
  getCampaignResults,
  getEventResults,
  getCurrentMemberProfile,
  getGroup,
  getGroupInviteCode,
  hadSessionHint,
  isAdminClaim,
  joinAnotherGroup,
  joinGroupWithCode,
  joinPublicGroup,
  leaveGroup,
  listCommittees,
  listEvents,
  listGlobalTargets,
  listGroupMembers,
  listJoinCodes,
  listMyGroupEvaluations,
  listMyGroups,
  listPublicGroups,
  listRedos,
  listUsers,
  linkGlobalTarget,
  loadCampaignWorkspace,
  observeAuth,
  rememberSessionHint,
  removeGlobalTarget,
  removePlaceholderMember,
  reorderGlobalTargets,
  requestGroupRedo,
  setUserAdmin,
  setUserGroupMembership,
  transferGroupLeadership,
  renameCurrentProfile,
  reorderGroupRoster,
  renameEvent,
  renameGroup,
  saveCampaignDraft,
  selectGroupEvent,
  setEventActive,
  setEventDeadline,
  setGlobalTargetActive,
  setGroupArchived,
  setGroupInviteActive,
  setGroupVerified,
  setGroupVisibility,
  type GroupInvite,
  signInWithGoogle,
  signOutCurrentUser,
  submitCampaignBallot,
  updateCampaignState,
} from "../lib/firebase";
import type {
  AdminUserRecord,
  BallotAnswers,
  CampaignParticipant,
  CampaignRecord,
  CampaignStatus,
  CampaignTarget,
  CommitteeMemberWithId,
  CommitteeRecord,
  EventRecord,
  EventResults,
  GlobalTargetWithId,
  GroupMembershipWithId,
  JoinCodeRecord,
  MemberEvaluationHistoryEntry,
  RedoOverview,
  RubricCriterion,
} from "../lib/types";

type Phase = "loading" | "signed-out" | "ready";
type View = "dashboard" | "group" | "admin";
type GroupView = "roster" | "score" | "done";
type SaveState = "idle" | "saving" | "saved" | "error";

function isFirebaseConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_FIREBASE_API_KEY?.trim() &&
    process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN?.trim() &&
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID?.trim() &&
    process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET?.trim() &&
    process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID?.trim() &&
    process.env.NEXT_PUBLIC_FIREBASE_APP_ID?.trim(),
  );
}

function cloneAnswers(source: BallotAnswers): BallotAnswers {
  return Object.fromEntries(Object.entries(source).map(([targetId, scores]) => [targetId, { ...scores }]));
}

function friendlyError(error: unknown, fallback: string): string {
  const code = typeof error === "object" && error !== null && "code" in error ? String(error.code) : "";
  const message = error instanceof Error ? error.message : "";
  if (code.includes("popup-closed") || code.includes("cancelled-popup")) return "Sign-in was cancelled.";
  if (code.includes("popup-blocked")) return "Your browser blocked the Google window. Allow pop-ups and try again.";
  if (code.includes("too-many-requests")) return "Too many tries. Wait a moment and try again.";
  // The in-app browser failure, in the two shapes it arrives as. Announcing it
  // before the attempt turned people away from a sign-in that often works, so
  // it is said only once an attempt has actually failed this way.
  if (code.includes("web-storage-unsupported") || /missing initial state|disallowed_useragent/i.test(message)) {
    return "This browser blocked Google sign-in.";
  }
  if (message) return message;
  return fallback;
}

function formatWindow(value: unknown): string {
  if (!value) return "No date set";
  const millis = value instanceof Date
    ? value.getTime()
    : typeof value === "object" && value !== null && "toMillis" in value && typeof value.toMillis === "function"
      ? value.toMillis()
      : typeof value === "object" && value !== null && "seconds" in value
        ? Number((value as { seconds: number }).seconds) * 1000
        : new Date(String(value)).getTime();
  const date = new Date(millis);
  return Number.isNaN(date.getTime())
    ? "No date set"
    : date.toLocaleString("en-PH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Manila" });
}

function initialInviteCode(): string {
  return typeof window === "undefined" ? "" : inviteCodeFromHash(window.location.hash);
}

/** localStorage is an external store, and the server cannot read it. */
const subscribeNothing = () => () => {};

export default function Home() {
  const configured = isFirebaseConfigured();
  // getServerSnapshot returns false, so the server and the first client render
  // agree; React then re-renders with the real value instead of warning about
  // a hydration mismatch.
  const restoring = useSyncExternalStore(subscribeNothing, hadSessionHint, () => false);

  const [phase, setPhase] = useState<Phase>(configured ? "loading" : "signed-out");
  const [authUser, setAuthUser] = useState<{ uid: string; displayName: string; email: string } | null>(null);
  const [profileName, setProfileName] = useState("");
  const [hasProfile, setHasProfile] = useState(false);
  const [adminClaim, setAdminClaim] = useState(false);
  const [memberships, setMemberships] = useState<GroupMembershipWithId[]>([]);

  const [view, setView] = useState<View>("dashboard");
  const [menuOpen, setMenuOpen] = useState(false);
  const [accessBusy, setAccessBusy] = useState(false);
  const [accessError, setAccessError] = useState("");

  const [inviteCode, setInviteCode] = useState(initialInviteCode);
  const [joinOpen, setJoinOpen] = useState(false);
  const [joinBusy, setJoinBusy] = useState(false);
  const [joinError, setJoinError] = useState("");
  const [createdInvite, setCreatedInvite] = useState<{ groupName: string; joinCode: string } | null>(null);
  const [publicGroups, setPublicGroups] = useState<{ id: string; name: string; memberCount: number }[]>([]);
  const [joiningPublicId, setJoiningPublicId] = useState("");

  const [activeGroupId, setActiveGroupId] = useState<string | null>(null);
  const [groupView, setGroupView] = useState<GroupView>("roster");
  const [groupError, setGroupError] = useState("");
  const [campaign, setCampaign] = useState<CampaignRecord | null>(null);
  const [targets, setTargets] = useState<CampaignTarget[]>([]);
  const [criteria, setCriteria] = useState<RubricCriterion[]>([]);
  const [members, setMembers] = useState<CommitteeMemberWithId[]>([]);
  const [answers, setAnswers] = useState<BallotAnswers>({});
  const [changed, setChanged] = useState<Set<string>>(() => new Set());
  const [activeIndex, setActiveIndex] = useState(0);
  const [slideFrom, setSlideFrom] = useState(8);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [acknowledged, setAcknowledged] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [history, setHistory] = useState<MemberEvaluationHistoryEntry[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState("");
  const [leaderProgress, setLeaderProgress] = useState<{ eligible: number; started: number; submitted: number } | null>(null);
  const [leaderInvite, setLeaderInvite] = useState<GroupInvite | null>(null);
  const [groupOwnerUid, setGroupOwnerUid] = useState<string | null>(null);
  const [groupIsPublic, setGroupIsPublic] = useState(false);
  /** Whether this group may run a chapter event; the server checks the same field. */
  const [groupIsVerified, setGroupIsVerified] = useState(false);
  const [managing, setManaging] = useState(false);
  const [claimPromptOpen, setClaimPromptOpen] = useState(false);
  const [likelyPlaceholderId, setLikelyPlaceholderId] = useState<string | null>(null);
  const [leaveDialogOpen, setLeaveDialogOpen] = useState(false);
  const [leaveBusy, setLeaveBusy] = useState(false);
  // A campaign can open or close purely because time passed. Re-render on a
  // slow tick so a page left open does not keep showing a stale window.
  const [, setClockTick] = useState(0);
  const [leaderBusy, setLeaderBusy] = useState(false);
  const [codeCopied, setCodeCopied] = useState(false);
  const [inviteCopied, setInviteCopied] = useState(false);
  const [profileBusy, setProfileBusy] = useState(false);

  const [groups, setGroups] = useState<CommitteeRecord[]>([]);
  const [joinCodes, setJoinCodes] = useState<JoinCodeRecord[]>([]);
  const [globalTargets, setGlobalTargets] = useState<GlobalTargetWithId[]>([]);
  const [events, setEvents] = useState<EventRecord[]>([]);
  const [eventResults, setEventResults] = useState<EventResults | null>(null);
  const [adminGroupId, setAdminGroupId] = useState<string | null>(null);
  /**
   * Who has answered, for the two people entitled to know: this group's leader
   * and an administrator. Participation only -- the route returns no score,
   * and a member looking at the same roster is given none of it.
   */
  const [adminParticipation, setAdminParticipation] = useState<CampaignParticipant[]>([]);
  /**
   * Every event the selected group has run. The history route gives an
   * administrator the group's whole run rather than their own slice of it,
   * because they were never enrolled to have a slice.
   */
  const [adminGroupHistory, setAdminGroupHistory] = useState<MemberEvaluationHistoryEntry[]>([]);
  const [groupParticipation, setGroupParticipation] = useState<CampaignParticipant[]>([]);
  const [redos, setRedos] = useState<RedoOverview | null>(null);
  /** A superseded run opened for reading; loaded on demand, never listed. */
  const [runView, setRunView] = useState<RunView | null>(null);
  const [redoPending, setRedoPending] = useState(false);
  const [adminCampaign, setAdminCampaign] = useState<CampaignRecord | null>(null);
  const [adminTargets, setAdminTargets] = useState<CampaignTarget[]>([]);
  const [adminCriteria, setAdminCriteria] = useState<RubricCriterion[]>([]);
  const [adminMembers, setAdminMembers] = useState<CommitteeMemberWithId[]>([]);
  const [adminResults, setAdminResults] = useState<AdminResults | null>(null);
  const [adminUsers, setAdminUsers] = useState<AdminUserRecord[]>([]);
  const [adminUsersTruncated, setAdminUsersTruncated] = useState(false);
  const [adminUsersDegraded, setAdminUsersDegraded] = useState(false);
  const [adminUsersError, setAdminUsersError] = useState("");
  const [adminBusy, setAdminBusy] = useState(false);
  const [adminError, setAdminError] = useState("");

  const draftQueue = useRef<Promise<void>>(Promise.resolve());
  const draftTimer = useRef<number | null>(null);
  const draftPending = useRef<{ answers: BallotAnswers; touched: Set<string> } | null>(null);
  const openGroupToken = useRef(0);
  const inviteCodeRef = useRef(inviteCode);
  /** The invite code already followed, so it is never joined twice. */
  const joinedInvite = useRef("");
  /**
   * Set while opening the group somebody has this moment joined. Arriving is
   * exactly when the waiting names are worth showing them, whatever their
   * typed name happened to be and whether or not the roster has frozen.
   */
  const justJoined = useRef(false);
  /**
   * The name this person goes by, readable from callbacks that must not list
   * it as a dependency: openGroup is memoised on the group it opens, and
   * rebuilding it whenever a name changes defeats that.
   */
  const displayNameRef = useRef("");

  /**
   * Each panel loads on its own. Promise.all would discard four good results
   * because the fifth failed, which reads as "the console is empty" rather
   * than "one panel is unavailable" — the difference between a facilitator
   * thinking their groups are gone and knowing one section needs attention.
   */
  const loadAdmin = useCallback(async () => {
    const [groupsResult, codesResult, globalsResult, eventsResult, usersResult, redosResult] = await Promise.allSettled([
      listCommittees(),
      listJoinCodes(),
      listGlobalTargets(),
      listEvents(),
      listUsers(),
      listRedos(),
    ]);
    if (redosResult.status === "fulfilled") setRedos(redosResult.value);
    if (groupsResult.status === "fulfilled") setGroups(groupsResult.value);
    if (codesResult.status === "fulfilled") setJoinCodes(codesResult.value);
    if (globalsResult.status === "fulfilled") setGlobalTargets(globalsResult.value);
    if (eventsResult.status === "fulfilled") setEvents(eventsResult.value);
    if (usersResult.status === "fulfilled") {
      setAdminUsers(usersResult.value.users);
      setAdminUsersTruncated(usersResult.value.truncated);
      setAdminUsersDegraded(usersResult.value.accessUnavailable);
      setAdminUsersError(usersResult.value.accessErrorCode ?? "");
    }

    const failures: string[] = [];
    if (groupsResult.status === "rejected") failures.push("groups");
    if (codesResult.status === "rejected") failures.push("codes");
    if (globalsResult.status === "rejected") failures.push("club-wide people");
    if (eventsResult.status === "rejected") failures.push("events");
    if (usersResult.status === "rejected") failures.push("people");
    if (redosResult.status === "rejected") failures.push("redo requests");
    if (failures.length === 0) {
      setAdminError("");
      return;
    }
    // Name the sections that failed and keep the underlying message, so an
    // opaque "Request failed." is at least attached to something actionable.
    const first = [groupsResult, codesResult, globalsResult, eventsResult, usersResult, redosResult]
      .find((result): result is PromiseRejectedResult => result.status === "rejected");
    setAdminError(`${failures.join(", ")} didn't load. ${friendlyError(first?.reason, "Try again.")}`);
  }, []);

  const uid = authUser?.uid ?? null;
  const activeMembership = memberships.find((item) => item.groupId === activeGroupId) ?? null;
  const campaignState: CampaignStatus = campaign ? effectiveCampaignStatus(campaign) : "draft";
  // Whichever campaign was actually loaded for this group, not whichever one
  // the cached membership remembers: those disagree exactly when the leader
  // has moved to the next event, which is when scoring must work.
  const includedInFrozenRun = !campaign || !uid || canVoterAnswerCampaign(campaign, uid);
  const joinedAfterCampaignOpened = Boolean(campaign?.rosterFrozenAt) && !includedInFrozenRun;
  const scoringOpen = campaignState === "open" && targets.length > 0 && includedInFrozenRun;
  const leadsActiveGroup = groupOwnerUid !== null
    ? groupOwnerUid === uid
    : activeMembership?.role === "leader";
  /**
   * A leader scoring their own group is answering as a member, so the controls
   * that pause, close, and reshape the evaluation stay out of the sheet. They
   * are one deliberate click away rather than sitting over the questions —
   * hiding them outright would leave a leader who has not finished answering
   * with no way to close their own evaluation.
   */
  const showLeaderPanel = leadsActiveGroup && (groupView !== "score" || managing);

  useEffect(() => {
    displayNameRef.current = profileName || authUser?.displayName || "";
  }, [authUser?.displayName, profileName]);

  /* ---------- session ---------- */

  useEffect(() => {
    const handleInviteHash = () => {
      const code = inviteCodeFromHash(window.location.hash);
      inviteCodeRef.current = code;
      setInviteCode(code);
      if (code && authUser) {
        setJoinError("");
        setJoinOpen(true);
      }
    };
    window.addEventListener("hashchange", handleInviteHash);
    return () => window.removeEventListener("hashchange", handleInviteHash);
  }, [authUser]);

  useEffect(() => {
    if (!configured) return;
    let unsubscribe: (() => void) | undefined;
    try {
      unsubscribe = observeAuth(async (user) => {
        rememberSessionHint(Boolean(user));
        if (!user) {
          setAuthUser(null);
          setAdminClaim(false);
          setMemberships([]);
          setHasProfile(false);
          setActiveGroupId(null);
          setPhase("signed-out");
          return;
        }
        setAuthUser({ uid: user.uid, displayName: user.displayName ?? "", email: user.email ?? "" });
        identifyAnalytics(user.uid);
        captureAnalytics("signed_in");
        try {
          // The claim refresh is a round-trip to Google's token service and
          // none of these reads depend on its answer: Rules judge the token
          // the SDK already holds, and nothing here is admin-only. Awaiting it
          // first made every sign-in wait out a request it never needed.
          const [admin, profile, myGroups, nextEvents] = await Promise.all([
            isAdminClaim(user, true),
            getCurrentMemberProfile(),
            listMyGroups(),
            listEvents(),
          ]);
          // Best-effort: a dashboard is still a dashboard without the list of
          // groups somebody could join.
          void listPublicGroups().then(setPublicGroups).catch(() => setPublicGroups([]));
          setAdminClaim(admin);
          setHasProfile(Boolean(profile));
          setProfileName(profile?.displayName ?? user.displayName ?? "");
          setMemberships(myGroups);
          setEvents(nextEvents);
          setView(admin && myGroups.length === 0 ? "admin" : "dashboard");
          setPhase("ready");
          // A member with nothing to open has exactly one next step, so ask
          // for the code straight away rather than showing an empty page.
          // An invite link already carries the code, so it is not asked for:
          // the effect below joins with it, and the dialog only appears if
          // that fails and there is something to correct.
          if (!admin && !inviteCodeRef.current && myGroups.length === 0) {
            setJoinError("");
            setJoinOpen(true);
          }
          if (admin) void loadAdmin();
        } catch (error) {
          setAccessError(friendlyError(error, "We couldn't load your account. Try again."));
          setPhase("ready");
        }
      });
    } catch (error) {
      const message = friendlyError(error, "The evaluation is unavailable right now.");
      queueMicrotask(() => {
        setAccessError(message);
        setPhase("signed-out");
      });
    }
    return () => unsubscribe?.();
  }, [configured, loadAdmin]);

  // `effectiveCampaignStatus` is a function of the clock, so a member sitting on
  // a group page needs a nudge to notice the window opening or closing. Only
  // runs while a campaign with a boundary is on screen.
  useEffect(() => {
    if (!campaign || (!campaign.startsAt && !campaign.endsAt)) return;
    const timer = window.setInterval(() => {
      setClockTick((tick) => tick + 1);
      if (effectiveCampaignStatus(campaign) === "open" && targets.length > 0 &&
          uid && canVoterAnswerCampaign(campaign, uid)) {
        // A legacy scheduled campaign can become open while this page is idle.
        // Move only the waiting roster state; never disturb review/done.
        setGroupView((current) => current === "roster" ? "score" : current);
      }
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [activeMembership?.campaignId, campaign, targets.length, uid]);

  const handleGoogle = async () => {
    setAccessError("");
    setAccessBusy(true);
    try {
      await signInWithGoogle();
    } catch (error) {
      setAccessError(friendlyError(error, "Google sign-in didn't finish. Try again."));
    } finally {
      setAccessBusy(false);
    }
  };

  const handleSignOut = async () => {
    try {
      captureAnalytics("signed_out");
      resetAnalytics();
      await signOutCurrentUser();
    } catch (error) {
      setAccessError(friendlyError(error, "Sign out failed."));
    }
  };

  /* ---------- groups ---------- */

  /**
   * A member's own record of the events this group has run. It loads beside
   * the workspace rather than after it: a campaign that fails to load — an
   * archived one, say — is exactly when somebody most wants to see that their
   * earlier evaluations are still there.
   */
  const loadHistory = useCallback(async (
    groupId: string,
    isCurrent: () => boolean = () => true,
  ) => {
    setHistoryLoading(true);
    setHistoryError("");
    try {
      const result = await listMyGroupEvaluations(groupId);
      if (isCurrent()) setHistory(result.entries);
    } catch (error) {
      if (isCurrent()) {
        setHistory([]);
        setHistoryError(friendlyError(error, "Your evaluations didn't load."));
      }
    } finally {
      if (isCurrent()) setHistoryLoading(false);
    }
  }, []);

  const openGroup = useCallback(async (
    groupId: string,
    // Callers that just changed the membership list pass the fresh copy, since
    // this callback still closes over the previous render's state.
    source: readonly GroupMembershipWithId[] = memberships,
  ) => {
    const membership = source.find((item) => item.groupId === groupId);
    if (!membership || !uid) return;
    // Opening B while A is still loading must not let A's late response
    // overwrite B. Every load carries a token, and only the newest one writes.
    const load = openGroupToken.current + 1;
    openGroupToken.current = load;
    const current = () => openGroupToken.current === load;
    setMenuOpen(false);
    setView("group");
    setActiveGroupId(groupId);
    setGroupError("");
    setGroupView("roster");
    setAcknowledged(false);
    setSubmitError("");
    setGroupOwnerUid(null);
    setLeaderInvite(null);
    setCodeCopied(false);
    setInviteCopied(false);
    setManaging(false);
    setClaimPromptOpen(false);
    setLikelyPlaceholderId(null);
    setHistory([]);
    void loadHistory(groupId, current);
    try {
      // The group document is the authority on which event is running. A
      // member sitting on this page while their leader moved to the next
      // event holds a membership pointing at the old campaign, and would
      // otherwise be told the evaluation is closed -- the previous one is.
      //
      // That authority used to be waited for before anything else could
      // start. The cached membership almost always names the same campaign,
      // so it is loaded in the same round-trip and kept if the group agrees.
      // Only a group that has genuinely moved on pays for a second read.
      const guessId = membership.campaignId;
      const [group, nextEvents, guessed] = await Promise.all([
        getGroup(groupId),
        listEvents(),
        guessId ? loadCampaignWorkspace(guessId).catch(() => null) : Promise.resolve(null),
      ]);
      if (!current()) return;
      const campaignId = typeof group?.campaignId === "string" && group.campaignId
        ? group.campaignId
        : membership.campaignId;
      // A failed guess falls through to a real load, so its error surfaces
      // here rather than being swallowed by the speculative read above.
      const workspace = guessed && campaignId === guessId
        ? guessed
        : await loadCampaignWorkspace(campaignId);
      if (!current()) return;
      if (campaignId !== membership.campaignId) {
        // Bring the cached list back in line, so the dashboard and the
        // sidebar stop describing an event that has already finished.
        const refreshed = await listMyGroups();
        if (!current()) return;
        setMemberships(refreshed);
      }
      setEvents(nextEvents);
      const nextTargets = workspace.targets.filter((target) => target.active).sort((a, b) => a.order - b.order);
      const nextCriteria = workspace.criteria.filter((item) => item.active).sort((a, b) => a.order - b.order);
      // Only the scores somebody actually chose. Nothing is pre-filled, so an
      // unanswered criterion is visibly unanswered rather than sitting on a
      // number they never picked.
      const saved = workspace.draft?.answers ?? {};
      const defaults: BallotAnswers = {};
      for (const target of nextTargets) {
        defaults[target.id] = {};
        for (const criterion of nextCriteria) {
          const value = saved[target.id]?.[criterion.id];
          if (typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= criterion.max) {
            defaults[target.id][criterion.id] = value;
          }
        }
      }
      if (!current()) return;
      setCampaign(workspace.campaign);
      setTargets(nextTargets);
      setCriteria(nextCriteria);
      setAnswers(defaults);
      setChanged(new Set(workspace.draft?.touchedScoreKeys ?? []));
      setActiveIndex(0);
      setSaveState(workspace.draft ? "saved" : "idle");

      const submitted = workspace.draft?.state === "submitted";
      const open = effectiveCampaignStatus(workspace.campaign) === "open" && nextTargets.length > 0 &&
        canVoterAnswerCampaign(workspace.campaign, uid);
      setGroupView(submitted ? "done" : open ? "score" : "roster");

      const roster = await listGroupMembers(groupId);
      if (!current()) return;
      setMembers(roster);

      // Whoever just arrived is asked which waiting name is theirs. It used
      // to be claimed for them whenever their typed name matched exactly,
      // which meant they never learned a place on the roster was already
      // being scored on their behalf. The match is still worked out -- it is
      // marked in the prompt as the likely answer -- but taken by them.
      const myName = displayNameRef.current.trim().toLowerCase();
      const unclaimed = roster.filter((member) => member.placeholder);
      const mine = roster.find((item) => item.uid === uid);
      const alreadyClaimed = typeof mine?.claimedPlaceholderId === "string";
      const exact = unclaimed.filter((member) =>
        member.displayName.trim().toLowerCase() === myName);

      /**
       * Who this question is actually for.
       *
       * It was asked of anyone who had not claimed a name, which is every
       * ordinary member: they joined as themselves, were never a waiting
       * name, and got interrupted every time they opened the group because
       * somebody else's name was still unclaimed.
       *
       * Two people have a real question to answer. Somebody whose own name is
       * sitting in the list -- the leader typed it before they signed up, and
       * their scores are going to that row. And somebody who arrived after the
       * roster froze, who is not being scored at all unless one of these names
       * turns out to be theirs.
       */
      const frozenAt = toMillis(workspace.campaign.rosterFrozenAt);
      const joinedAt = toMillis(mine?.joinedAt ?? null);
      const arrivedAfterFreeze = frozenAt != null && (joinedAt == null || joinedAt > frozenAt);
      const arrivedJustNow = justJoined.current;
      justJoined.current = false;
      if (current()) {
        setLikelyPlaceholderId(exact.length === 1 ? exact[0].uid : null);
        setClaimPromptOpen(unclaimed.length > 0 && !alreadyClaimed &&
          (arrivedJustNow || exact.length > 0 || arrivedAfterFreeze));
      }

      // committees/{groupId}.ownerUid is the same field the server checks, so
      // the panel appears exactly when the routes would accept the action. The
      // membership hint can be stale after a migration or a re-join.
      setGroupOwnerUid(group?.ownerUid ?? null);
      setGroupIsPublic(group?.visibility === "public");
      setGroupIsVerified(group?.verified === true);

      // Leaders also see how far the group has got. This fails harmlessly
      // before the roster is frozen, when there is nothing to count yet.
      setLeaderProgress(null);
      setGroupParticipation([]);
      if (group?.ownerUid && group.ownerUid === uid) {
        try {
          const invite = await getGroupInviteCode(groupId);
          if (current()) setLeaderInvite(invite);
        } catch {
          if (current()) setLeaderInvite(null);
        }
        // Who is still to answer, by name. A leader is given this and never
        // an average, so it tells them who to chase and nothing about what
        // anybody said.
        try {
          const answered = await getCampaignParticipation(membership.campaignId);
          if (current()) {
            setGroupParticipation(answered.people);
            const voters = answered.people.filter((person) =>
              person.participation !== "cannot-vote" && person.participation !== "joined-late");
            setLeaderProgress({
              eligible: voters.length,
              started: voters.filter((person) =>
                person.participation === "submitted" || person.participation === "in-progress").length,
              submitted: voters.filter((person) => person.participation === "submitted").length,
            });
          }
        } catch {
          if (current()) {
            setGroupParticipation([]);
            setLeaderProgress(null);
          }
        }
      }
    } catch (error) {
      if (current()) setGroupError(friendlyError(error, "We couldn't load this group."));
    }
  }, [loadHistory, memberships, uid]);

  const handleLeaderState = async (
    next: "open" | "paused" | "closed",
    rosterMemberIds?: readonly string[],
  ) => {
    if (!activeMembership || !activeGroupId) return;
    setLeaderBusy(true);
    setGroupError("");
    try {
      await updateCampaignState(activeMembership.campaignId, next, { rosterMemberIds });
      captureAnalytics(next === "open" ? "evaluation_opened" : next === "paused" ? "evaluation_paused" : "evaluation_closed");
      await openGroup(activeGroupId);
    } catch (error) {
      const message = friendlyError(error, "That didn't work.");
      // A failed roster confirmation usually means somebody joined/left after
      // the dialog opened. Reload first, then keep the actionable error visible.
      await openGroup(activeGroupId);
      setGroupError(message);
    } finally {
      setLeaderBusy(false);
    }
  };

  const handleCreateGroup = async ({ fullName, groupName, visibility }: {
    fullName: string;
    groupName: string;
    visibility: "public" | "code";
  }) => {
    const name = groupName.trim();
    if (!name) return;
    setJoinBusy(true);
    setJoinError("");
    try {
      const created = await createGroup({
        name,
        visibility,
        ...(hasProfile ? {} : { displayName: fullName.trim() }),
      });
      const myGroups = await listMyGroups();
      setMemberships(myGroups);
      setHasProfile(true);
      if (!profileName && fullName.trim()) setProfileName(fullName.trim());
      setJoinOpen(false);
      setCreatedInvite({ groupName: created.group.name, joinCode: created.joinCode });
      captureAnalytics("group_created");
      if (myGroups.some((item) => item.groupId === created.group.id)) {
        await openGroup(created.group.id, myGroups);
      }
    } catch (error) {
      setJoinError(friendlyError(error, "The group wasn't created."));
    } finally {
      setJoinBusy(false);
    }
  };

  const handleJoin = async ({ fullName, joinCode }: { fullName: string; joinCode: string }) => {
    setJoinError("");
    setJoinBusy(true);
    try {
      const result = hasProfile
        ? await joinAnotherGroup(joinCode)
        : await joinGroupWithCode({ fullName, email: authUser?.email ?? "", joinCode });
      const myGroups = await listMyGroups();
      setMemberships(myGroups);
      setHasProfile(true);
      if (!profileName) setProfileName(fullName);
      setJoinOpen(false);
      if (inviteCodeRef.current) {
        inviteCodeRef.current = "";
        setInviteCode("");
        window.history.replaceState(
          null,
          "",
          locationWithoutInvite(window.location.pathname, window.location.search),
        );
      }
      // They have just walked in. If names are waiting, this is the moment to
      // ask which is theirs, whatever they typed on the way.
      justJoined.current = true;
      await openGroup(result.group.id, myGroups);
      captureAnalytics("group_joined");
    } catch (error) {
      setJoinError(friendlyError(error, "That code didn't work. Check it with your facilitator."));
      // An invite that fails silently leaves somebody on an empty dashboard
      // wondering what the link did. Show the dialog so the error, and the
      // code that caused it, are both in front of them.
      setJoinOpen(true);
    } finally {
      setJoinBusy(false);
    }
  };

  /**
   * Follow an invite link through to being in the group.
   *
   * The code is in the URL, and the name and the Google account are collected
   * on the way in, so there was nothing left to ask -- yet the last step was a
   * dialog asking for the code that was already known. It joins as soon as
   * there is a profile to join with, which for a new member is the moment
   * they finish naming themselves. The dialog is kept for the failure, where
   * there genuinely is something to fix.
   */
  useEffect(() => {
    if (!hasProfile || !inviteCode || joinBusy) return;
    if (joinedInvite.current === inviteCode) return;
    joinedInvite.current = inviteCode;
    void handleJoin({ fullName: profileName, joinCode: inviteCode });
    // handleJoin is recreated every render; the ref above is what makes this
    // run once per code rather than once per render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasProfile, inviteCode, joinBusy]);

  const handleJoinPublicGroup = async (groupId: string) => {
    setJoiningPublicId(groupId);
    setAccessError("");
    try {
      const result = await joinPublicGroup(groupId);
      const myGroups = await listMyGroups();
      setMemberships(myGroups);
      // Same as any other arrival: if names are waiting, they are asked.
      justJoined.current = true;
      await openGroup(result.group.id, myGroups);
      captureAnalytics("group_joined");
      void listPublicGroups().then(setPublicGroups).catch(() => undefined);
    } catch (error) {
      setAccessError(friendlyError(error, "That group couldn't be joined."));
    } finally {
      setJoiningPublicId("");
    }
  };

  const handleRenameProfile = async (displayName: string) => {
    setProfileBusy(true);
    setAccessError("");
    try {
      const updated = await renameCurrentProfile(displayName);
      setProfileName(updated.displayName);
      captureAnalytics("profile_renamed");
      if (activeGroupId) await openGroup(activeGroupId);
    } catch (error) {
      setAccessError(friendlyError(error, "Your name wasn't changed."));
    } finally {
      setProfileBusy(false);
    }
  };

  const handleRenameGroup = async (name: string) => {
    if (!activeGroupId) return;
    setLeaderBusy(true);
    setGroupError("");
    try {
      await renameGroup(activeGroupId, name);
      captureAnalytics("group_renamed");
      const myGroups = await listMyGroups();
      setMemberships(myGroups);
      await openGroup(activeGroupId, myGroups);
      if (adminClaim) await loadAdmin();
    } catch (error) {
      setGroupError(friendlyError(error, "The group name wasn't changed."));
    } finally {
      setLeaderBusy(false);
    }
  };

  const handleSaveName = async (fullName: string) => {
    setProfileBusy(true);
    setAccessError("");
    try {
      const saved = await renameCurrentProfile(fullName);
      setProfileName(saved.displayName);
      setHasProfile(true);
      captureAnalytics("profile_named");
      setMemberships(await listMyGroups());
    } catch (error) {
      setAccessError(friendlyError(error, "That name wasn't saved."));
    } finally {
      setProfileBusy(false);
    }
  };

  /**
   * Names the leader added before this person signed in, minus any they have
   * already taken. Their own row is what says they are done here.
   */
  const unclaimedNames = members.filter((member) => member.placeholder);

  const handleClaimName = async (memberId: string) => {
    if (!activeGroupId) return;
    setLeaderBusy(true);
    setGroupError("");
    try {
      const claimed = members.find((member) => member.uid === memberId);
      await claimPlaceholderMember(activeGroupId, memberId, { displayName: displayNameRef.current });
      // The roster name is the one everybody else is already scoring, so the
      // profile follows it rather than the other way round. renameCurrentProfile
      // carries it to every other group this person belongs to.
      if (claimed && claimed.displayName !== profileName) {
        const saved = await renameCurrentProfile(claimed.displayName);
        setProfileName(saved.displayName);
      }
      captureAnalytics("placeholder_claimed");
      setClaimPromptOpen(false);
      setMemberships(await listMyGroups());
      await openGroup(activeGroupId);
    } catch (error) {
      setGroupError(friendlyError(error, "That name wasn't claimed."));
    } finally {
      setLeaderBusy(false);
    }
  };

  const handleAddPlaceholder = async (displayName: string) => {
    if (!activeGroupId) return;
    setLeaderBusy(true);
    setGroupError("");
    try {
      await addPlaceholderMember(activeGroupId, displayName);
      captureAnalytics("placeholder_added");
      await openGroup(activeGroupId);
    } catch (error) {
      setGroupError(friendlyError(error, "That person wasn't added."));
    } finally {
      setLeaderBusy(false);
    }
  };

  const handleRemovePlaceholder = async (memberId: string, displayName: string) => {
    if (!activeGroupId) return;
    if (!window.confirm(`Remove ${displayName} from this roster?`)) return;
    setLeaderBusy(true);
    setGroupError("");
    try {
      await removePlaceholderMember(activeGroupId, memberId);
      await openGroup(activeGroupId);
    } catch (error) {
      setGroupError(friendlyError(error, "That person wasn't removed."));
    } finally {
      setLeaderBusy(false);
    }
  };

  const handleRemoveMember = async (uid: string, displayName: string) => {
    if (!activeGroupId) return;
    if (!window.confirm(`Remove ${displayName} from this group? They stop being able to score.`)) return;
    setLeaderBusy(true);
    setGroupError("");
    try {
      await setUserGroupMembership(uid, activeGroupId, false);
      captureAnalytics("member_removed");
      await openGroup(activeGroupId);
    } catch (error) {
      setGroupError(friendlyError(error, "That person wasn't removed."));
    } finally {
      setLeaderBusy(false);
    }
  };

  const handleLeaveGroup = async () => {
    if (!activeGroupId) return;
    setLeaveBusy(true);
    setGroupError("");
    try {
      await leaveGroup(activeGroupId);
      captureAnalytics("group_left");
      const updated = await listMyGroups();
      setMemberships(updated);
      setLeaveDialogOpen(false);
      setView("dashboard");
      setActiveGroupId(null);
      setCampaign(null);
      setTargets([]);
      setCriteria([]);
    } catch (error) {
      setGroupError(friendlyError(error, "You couldn't leave this group."));
    } finally {
      setLeaveBusy(false);
    }
  };

  const handleTransferLeadership = async (uid: string, displayName: string) => {
    if (!activeGroupId) return;
    // Handing over is one-way for the person doing it: afterwards they are an
    // ordinary member and cannot take it back themselves.
    if (!window.confirm(`Make ${displayName} the leader of this group? You will become a regular member.`)) return;
    setLeaderBusy(true);
    setGroupError("");
    try {
      await transferGroupLeadership(activeGroupId, uid);
      captureAnalytics("leadership_transferred");
      setMemberships(await listMyGroups());
      await openGroup(activeGroupId);
    } catch (error) {
      setGroupError(friendlyError(error, "Leadership wasn't transferred."));
    } finally {
      setLeaderBusy(false);
    }
  };

  const handleSetVisibility = async (visibility: "public" | "code") => {
    if (!activeGroupId) return;
    setLeaderBusy(true);
    setGroupError("");
    try {
      await setGroupVisibility(activeGroupId, visibility);
      setGroupIsPublic(visibility === "public");
      captureAnalytics(visibility === "public" ? "group_listed" : "group_unlisted");
    } catch (error) {
      setGroupError(friendlyError(error, "That didn't change."));
    } finally {
      setLeaderBusy(false);
    }
  };

  const handleToggleJoinCode = async (active: boolean) => {
    if (!activeGroupId) return;
    setLeaderBusy(true);
    setGroupError("");
    try {
      setLeaderInvite(await setGroupInviteActive(activeGroupId, active));
      captureAnalytics(active ? "join_code_resumed" : "join_code_paused");
    } catch (error) {
      setGroupError(friendlyError(error, active ? "The code wasn't reopened." : "The code wasn't paused."));
    } finally {
      setLeaderBusy(false);
    }
  };

  /**
   * A leader asking for their event to be run again.
   *
   * It changes nothing on its own: an administrator answers, and until they
   * do the group's evaluation is exactly where it was. The flag is what keeps
   * the panel from inviting a second request that the server would refuse.
   */
  const handleRequestRedo = async (reason: string) => {
    if (!activeGroupId) return;
    setLeaderBusy(true);
    setGroupError("");
    try {
      await requestGroupRedo(activeGroupId, reason);
      setRedoPending(true);
      captureAnalytics("redo_requested");
    } catch (error) {
      setGroupError(friendlyError(error, "That request wasn't sent."));
    } finally {
      setLeaderBusy(false);
    }
  };

  const handleReorderRoster = async (memberIds: readonly string[]) => {
    if (!activeGroupId) return;
    setLeaderBusy(true);
    setGroupError("");
    try {
      await reorderGroupRoster(activeGroupId, memberIds);
      await openGroup(activeGroupId);
    } catch (error) {
      setGroupError(friendlyError(error, "That order wasn't saved."));
    } finally {
      setLeaderBusy(false);
    }
  };

  const handleSelectEvent = async (eventId: string) => {
    if (!activeGroupId) return;
    setLeaderBusy(true);
    setGroupError("");
    try {
      await selectGroupEvent(activeGroupId, eventId);
      captureAnalytics("event_selected");
      const myGroups = await listMyGroups();
      setMemberships(myGroups);
      await openGroup(activeGroupId, myGroups);
      if (adminClaim) await loadAdmin();
    } catch (error) {
      setGroupError(friendlyError(error, "The event couldn't be selected."));
    } finally {
      setLeaderBusy(false);
    }
  };

  /* ---------- scoring ---------- */

  const persistDraft = useCallback(async (nextAnswers: BallotAnswers, touched: Set<string>) => {
    if (!activeMembership || !activeGroupId || !campaign) return;
    setSaveState("saving");
    const write = draftQueue.current.catch(() => undefined).then(() => saveCampaignDraft({
      campaignId: activeMembership.campaignId,
      committeeId: activeGroupId,
      targets,
      criteria,
      answers: nextAnswers,
      rubricVersion: campaign.rubricVersion,
      touchedScoreKeys: [...touched],
    }));
    draftQueue.current = write;
    try {
      await write;
      if (draftQueue.current === write) setSaveState("saved");
    } catch (error) {
      if (draftQueue.current === write) setSaveState("error");
      setGroupError(friendlyError(error, "Your last score didn't save. Try again."));
    }
  }, [activeGroupId, activeMembership, campaign, criteria, targets]);

  /**
   * Filling one person's five criteria used to send five writes, each carrying
   * the whole answers map, and a five-person group meant twenty-five round
   * trips on campus data. The queue above kept them in order but nothing
   * merged them, so all but the last of a quick run were already stale on
   * arrival. Taps inside this window collapse into one write.
   *
   * Short enough that a deliberate tapper still saves on every choice, and
   * every exit flushes, so no score waits on the timer to be kept.
   */
  const DRAFT_COALESCE_MS = 600;

  const flushDraft = useCallback(() => {
    if (draftTimer.current !== null) {
      window.clearTimeout(draftTimer.current);
      draftTimer.current = null;
    }
    const latest = draftPending.current;
    draftPending.current = null;
    if (latest) void persistDraft(latest.answers, latest.touched);
  }, [persistDraft]);

  const scheduleDraft = useCallback((nextAnswers: BallotAnswers, touched: Set<string>) => {
    draftPending.current = { answers: nextAnswers, touched };
    // Not saved yet, and the pill should not claim otherwise.
    setSaveState("saving");
    if (draftTimer.current !== null) window.clearTimeout(draftTimer.current);
    draftTimer.current = window.setTimeout(() => {
      draftTimer.current = null;
      const latest = draftPending.current;
      draftPending.current = null;
      if (latest) void persistDraft(latest.answers, latest.touched);
    }, DRAFT_COALESCE_MS);
  }, [persistDraft]);

  // Backgrounding the tab, locking the phone, or following a link all end the
  // page without warning. Whatever is still waiting on the timer goes now.
  useEffect(() => {
    const onHidden = () => { if (document.visibilityState === "hidden") flushDraft(); };
    document.addEventListener("visibilitychange", onHidden);
    window.addEventListener("pagehide", flushDraft);
    return () => {
      document.removeEventListener("visibilitychange", onHidden);
      window.removeEventListener("pagehide", flushDraft);
    };
  }, [flushDraft]);

  const setScore = (targetId: string, criterionId: string, score: number) => {
    // The ceiling belongs to the criterion, not to this file. An open campaign
    // keeps whatever scale it froze, so a hard-coded 10 here would quietly let
    // a stale client write a score its own rubric cannot represent.
    const top = criteria.find((criterion) => criterion.id === criterionId)?.max ?? DEFAULT_SCALE_TOP;
    const safe = Math.max(1, Math.min(top, Math.round(score)));
    const nextAnswers = cloneAnswers(answers);
    nextAnswers[targetId] = { ...(nextAnswers[targetId] ?? {}), [criterionId]: safe };
    const nextChanged = new Set(changed);
    nextChanged.add(scoreKey(targetId, criterionId));
    setAnswers(nextAnswers);
    setChanged(nextChanged);
    scheduleDraft(nextAnswers, nextChanged);
  };

  const goToTarget = (index: number) => {
    const clamped = Math.max(0, Math.min(targets.length - 1, index));
    // Leaving this person settles what was scored on them, so the save state
    // is truthful before the next sheet slides in.
    flushDraft();
    setSlideFrom(clamped > activeIndex ? 12 : -12);
    setActiveIndex(clamped);
  };

  const handleSubmit = async () => {
    if (!acknowledged || !activeMembership || !activeGroupId || !campaign) return;
    // The ballot carries every answer itself, but a submit can fail; flushing
    // first means the draft still holds the scores if it does.
    flushDraft();
    setSubmitError("");
    setSubmitting(true);
    try {
      // Every cell has to have been chosen. Filling the gaps here would send
      // scores on somebody's behalf that they never gave.
      const complete: BallotAnswers = {};
      for (const target of targets) {
        complete[target.id] = {};
        for (const criterion of criteria) {
          const score = answers[target.id]?.[criterion.id];
          if (typeof score !== "number") {
            setSubmitError("Every person needs a score for every criterion before this can be sent.");
            return;
          }
          complete[target.id][criterion.id] = score;
        }
      }
      const { alreadySubmitted } = await submitCampaignBallot({
        campaignId: activeMembership.campaignId,
        committeeId: activeGroupId,
        targets,
        criteria,
        answers: complete,
        rubricVersion: campaign.rubricVersion,
        touchedScoreKeys: [...changed],
      });
      setAnswers(complete);
      // A ballot already on file is never overwritten, so these scores went
      // nowhere. Saying "submitted" here would be a confirmation for something
      // that did not happen.
      if (alreadySubmitted) {
        setSubmitError("You already submitted this evaluation, so these scores were not recorded. Your first answers stand.");
        return;
      }
      captureAnalytics("ballot_submitted");
      setGroupView("done");
      // The event this member just answered belongs in their history straight
      // away, not after they leave the group and come back.
      void loadHistory(activeGroupId);
    } catch (error) {
      setSubmitError(friendlyError(error, "Your evaluation didn't send. Try again."));
    } finally {
      setSubmitting(false);
    }
  };

  /* ---------- admin ---------- */

  const selectAdminGroup = useCallback(async (groupId: string, campaignOverride?: string) => {
    // Moving to a different group drops what belonged to the last one, so its
    // roster is never on screen under another group's name. Refreshing the
    // same group keeps it, so acting on one does not blink it empty.
    if (groupId !== adminGroupId) {
      setAdminCampaign(null);
      setAdminTargets([]);
      setAdminMembers([]);
      setAdminParticipation([]);
      setAdminGroupHistory([]);
    }
    setAdminGroupId(groupId);
    setAdminError("");
    setAdminResults(null);
    const campaignId = campaignOverride ?? groups.find((group) => group.id === groupId)?.campaignId
      ?? joinCodes.find((code) => code.committeeId === groupId)?.campaignId;
    if (!campaignId) {
      setAdminError("This group has no evaluation attached.");
      return;
    }
    try {
      const workspace = await loadCampaignWorkspace(campaignId);
      setAdminCampaign(workspace.campaign);
      setAdminTargets(workspace.targets);
      setAdminCriteria(workspace.criteria);
      setAdminMembers(await listGroupMembers(groupId));
      try {
        setAdminResults(await getCampaignResults(campaignId) as AdminResults);
      } catch {
        setAdminResults(null);
      }
      // Its own request and its own failure: a roster that loads without the
      // chips is worth more than a dialog that refuses to open because one
      // extra read was denied.
      try {
        setAdminParticipation((await getCampaignParticipation(campaignId)).people);
      } catch {
        setAdminParticipation([]);
      }
      try {
        setAdminGroupHistory((await listMyGroupEvaluations(groupId)).entries);
      } catch {
        setAdminGroupHistory([]);
      }
    } catch (error) {
      setAdminError(friendlyError(error, "That group's evaluation didn't load."));
    }
  }, [groups, joinCodes, adminGroupId]);

  const adminAction = async (run: () => Promise<unknown>) => {
    setAdminBusy(true);
    try {
      await run();
      await loadAdmin();
      if (adminGroupId) await selectAdminGroup(adminGroupId);
    } catch (error) {
      const message = friendlyError(error, "That didn't work.");
      await loadAdmin();
      if (adminGroupId) await selectAdminGroup(adminGroupId);
      setAdminError(message);
    } finally {
      setAdminBusy(false);
    }
  };

  /* ---------- render ---------- */

  if (!configured) {
    return (
      <main className="access" id="main-content">
        <div className="access-card">
          <h1>Not available right now</h1>
          <p>This evaluation isn&apos;t configured yet. Ask an administrator to finish setup.</p>
        </div>
      </main>
    );
  }

  if (phase !== "ready" || !authUser) {
    // Somebody who was signed in a moment ago is waiting on Firebase, not
    // being asked to sign in again. Only offer the door once the answer is
    // actually "signed out", or when this browser never had a session.
    if (restoring && phase === "loading") return <RestoringView />;
    return <AccessView onGoogle={handleGoogle} busy={accessBusy} error={accessError} />;
  }

  // Signing in proves who the account is; it does not say who the person is.
  // Every roster and score sheet reads by name, so the app does not open
  // until there is one. This is also the only way an account without a group
  // can exist at all, which is what makes it visible to administrators.
  if (!hasProfile) {
    return (
      <NameYourselfView
        email={authUser.email}
        busy={profileBusy}
        error={accessError}
        onSave={(fullName) => void handleSaveName(fullName)}
        onSignOut={handleSignOut}
      />
    );
  }

  const status = statusChip(campaignState);
  const activeTarget = targets[activeIndex];

  return (
    <div className="app">
      <a className="skip-link" href="#main-content">Skip to content</a>
      <Sidebar
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        displayName={profileName || authUser.displayName}
        email={authUser.email}
        groups={memberships}
        activeGroupId={activeGroupId}
        view={view}
        canAdmin={adminClaim}
        onSelectGroup={(groupId) => void openGroup(groupId)}
        onDashboard={() => { setView("dashboard"); setMenuOpen(false); }}
        onAdmin={() => { setView("admin"); setMenuOpen(false); void loadAdmin(); }}
        onJoin={() => { setJoinError(""); setJoinOpen(true); setMenuOpen(false); }}
        onSignOut={handleSignOut}
        onRenameProfile={(name) => void handleRenameProfile(name)}
        profileBusy={profileBusy}
      />

      <div className="main">
        <TopBar
          displayName={profileName || authUser?.displayName || ""}
          email={authUser?.email || ""}
          onRenameProfile={(name) => void handleRenameProfile(name)}
          profileBusy={profileBusy}
        />
        <main className="page" id="main-content">
          {view === "dashboard" ? (
            <GroupsDashboard
              groups={memberships}
              // A group they are already in is not one they can join.
              publicGroups={publicGroups.filter((group) =>
                !memberships.some((membership) => membership.groupId === group.id))}
              joiningId={joiningPublicId}
              error={accessError}
              onOpen={(groupId) => void openGroup(groupId)}
              onJoin={() => { setJoinError(""); setJoinOpen(true); }}
              onJoinPublic={(groupId) => void handleJoinPublicGroup(groupId)}
            />
          ) : view === "admin" ? (
            <AdminConsole
              groups={groups}
              joinCodes={joinCodes}
              selectedGroupId={adminGroupId}
              campaign={adminCampaign}
              campaignState={adminCampaign ? effectiveCampaignStatus(adminCampaign) : "draft"}
              targets={adminTargets}
              criteria={adminCriteria}
              members={adminMembers}
              participation={adminParticipation}
              results={adminResults}
              globalTargets={globalTargets}
              events={events}
              eventResults={eventResults}
              users={adminUsers}
              usersTruncated={adminUsersTruncated}
              usersDegraded={adminUsersDegraded}
              usersErrorCode={adminUsersError}
              currentUid={authUser.uid}
              busy={adminBusy}
              error={adminError}
              onSelectGroup={(groupId) => void selectAdminGroup(groupId)}
              // An administrator sets a group up for other people. Joining it
              // would put them on the roster their members are scored on.
              onCreateGroup={(name, visibility) => void adminAction(() =>
                createGroup({ name, join: false, visibility }))}
              onAddPlaceholder={(displayName) => void adminAction(async () => {
                if (!adminGroupId) throw new Error("Pick a group first.");
                await addPlaceholderMember(adminGroupId, displayName);
                captureAnalytics("placeholder_added");
              })}
              onRemovePlaceholder={(memberId, displayName) => void adminAction(async () => {
                if (!adminGroupId) throw new Error("Pick a group first.");
                if (!window.confirm(`Remove ${displayName} from this roster?`)) return;
                await removePlaceholderMember(adminGroupId, memberId);
              })}
              onSetLeader={(uid, displayName) => void adminAction(async () => {
                if (!adminGroupId) throw new Error("Pick a group first.");
                if (!window.confirm(`Make ${displayName} the leader of this group?`)) return;
                await transferGroupLeadership(adminGroupId, uid);
                captureAnalytics("leadership_transferred");
              })}
              onRemoveMember={(uid, displayName, leader) => void adminAction(async () => {
                if (!adminGroupId) throw new Error("Pick a group first.");
                // Removing the leader is allowed and is the reason this says
                // what it costs: the group keeps running, but nobody on its
                // roster can open or close it until another is named.
                const warning = leader
                  ? `Remove ${displayName} from this group? They lead it, so it is left with no leader until you name another.`
                  : `Remove ${displayName} from this group?`;
                if (!window.confirm(warning)) return;
                await setUserGroupMembership(uid, adminGroupId, false);
                captureAnalytics("member_removed");
              })}
              onSetGroupVisibility={(groupId, visibility) => void adminAction(async () => {
                await setGroupVisibility(groupId, visibility);
                captureAnalytics(visibility === "public" ? "group_listed" : "group_unlisted");
              })}
              onSetGroupVerified={(groupId, verified) => void adminAction(async () => {
                await setGroupVerified(groupId, verified);
                captureAnalytics(verified ? "group_verified" : "group_unverified");
              })}
              onSetGroupJoinsOpen={(groupId, active) => void adminAction(async () => {
                await setGroupInviteActive(groupId, active);
                captureAnalytics(active ? "join_code_resumed" : "join_code_paused");
              })}
              groupHistory={adminGroupHistory}
              onViewRun={(campaignId, title) => void (async () => {
                try {
                  const [workspace, results] = await Promise.all([
                    loadCampaignWorkspace(campaignId),
                    getCampaignResults(campaignId),
                  ]);
                  setRunView({
                    campaignId,
                    title,
                    groupName: groups.find((group) => group.id === adminGroupId)?.name ?? "Group",
                    runVersion: workspace.campaign.runVersion ?? 1,
                    targets: workspace.targets,
                    criteria: workspace.criteria,
                    results: results as AdminResults,
                  });
                } catch (error) {
                  setAdminError(friendlyError(error, "Those results didn't load."));
                }
              })()}
              redos={redos}
              onRedoGroup={(groupId, reason) => void adminAction(async () => {
                await requestGroupRedo(groupId, reason);
                captureAnalytics("evaluation_redone");
              })}
              onDecideRedo={(requestId, decision, groupName) => void adminAction(async () => {
                // Approving supersedes a run people have already answered, so
                // it asks; declining only closes the request.
                if (decision === "approved" &&
                    !window.confirm(`Run this event again for ${groupName}? Their current run is archived and they start over with a fresh roster. Nothing is deleted.`)) return;
                await decideRedo(requestId, decision);
                captureAnalytics(decision === "approved" ? "evaluation_redone" : "redo_declined");
              })}
              onOpenRun={(run) => void (async () => {
                try {
                  // The workspace carries the names the aggregates are keyed
                  // by; Rules let an administrator read an archived campaign,
                  // which is what a superseded run is.
                  const [workspace, results] = await Promise.all([
                    loadCampaignWorkspace(run.campaignId),
                    getCampaignResults(run.campaignId),
                  ]);
                  setRunView({
                    campaignId: run.campaignId,
                    title: run.title,
                    groupName: run.groupName,
                    runVersion: run.runVersion,
                    targets: workspace.targets,
                    criteria: workspace.criteria,
                    results: results as AdminResults,
                  });
                } catch (error) {
                  setAdminError(friendlyError(error, "That run's results didn't load."));
                }
              })()}
              runView={runView}
              onCloseRun={() => setRunView(null)}
              onStateChange={(next, rosterMemberIds) => void adminAction(async () => {
                const campaignId = adminCampaign?.id;
                if (!campaignId) throw new Error("Pick a group first.");
                await updateCampaignState(campaignId, next, { rosterMemberIds });
                captureAnalytics(next === "open" ? "evaluation_opened" : next === "paused" ? "evaluation_paused" : "evaluation_closed");
              })}
              onAddGlobalTarget={(input) => void adminAction(async () => {
                await addGlobalTarget(input);
                captureAnalytics("global_officer_added");
              })}
              onToggleGlobalTarget={(targetId, active) => void adminAction(() => setGlobalTargetActive(targetId, active))}
              onRemoveGlobalTarget={(targetId) => void adminAction(() => removeGlobalTarget(targetId))}
              onReorderGlobalTargets={(ids) => adminAction(async () => {
                // Officers lead every group's sheet, so this is the order the
                // whole chapter scores them in.
                await reorderGlobalTargets(ids);
                captureAnalytics("officers_reordered");
              })}
              onCreateEvent={(title) => void adminAction(async () => {
                await createEvent(title);
                captureAnalytics("event_created");
              })}
              onRenameEvent={(eventId, title) => void adminAction(async () => {
                // The campaigns created from this event copied its title, so
                // the route carries the new one to them as well.
                await renameEvent(eventId, title);
                captureAnalytics("event_renamed");
              })}
              onSetEventDeadline={(eventId, endsAt) => void adminAction(async () => {
                // Every group running this event copied the deadline, so the
                // route carries the new one to all of them at once.
                await setEventDeadline(eventId, endsAt);
                captureAnalytics(endsAt ? "event_deadline_set" : "event_deadline_cleared");
              })}
              onArchiveEvent={(eventId, archived) => void adminAction(async () => {
                await setEventActive(eventId, !archived);
                captureAnalytics("event_archived");
              })}
              onCloseEvent={(eventId) => void adminAction(async () => {
                await closeEventEverywhere(eventId);
                captureAnalytics("evaluation_closed");
              })}
              onSelectEvent={(eventId) => void (async () => {
                if (!adminGroupId) {
                  setAdminError("Pick a group first.");
                  return;
                }
                try {
                  const selected = await selectGroupEvent(adminGroupId, eventId);
                  captureAnalytics("event_selected");
                  await loadAdmin();
                  await selectAdminGroup(adminGroupId, selected.campaignId);
                } catch (error) {
                  setAdminError(friendlyError(error, "The event couldn't be selected."));
                }
              })()}
              onLoadEventResults={(eventId) => void getEventResults(eventId).then(setEventResults).catch((error) => {
                setAdminError(friendlyError(error, "Event results didn't load."));
              })}
              onRenameGroup={(name) => void adminAction(async () => {
                if (!adminGroupId) throw new Error("Pick a group first.");
                await renameGroup(adminGroupId, name);
              })}
              onSetUserAdmin={(uid, admin) => void adminAction(async () => {
                await setUserAdmin(uid, admin);
                captureAnalytics(admin ? "admin_granted" : "admin_revoked");
              })}
              onSetUserMembership={(uid, groupId, active) => void adminAction(() =>
                setUserGroupMembership(uid, groupId, active))}
              onArchiveGroup={(groupId, archived) => void adminAction(() =>
                setGroupArchived(groupId, archived))}
              onLinkOfficerEmail={(targetId, email) => void adminAction(async () => {
                // The route holds an address that has not signed in yet as a
                // pending link, so this is the same call either way.
                await linkGlobalTarget(targetId, email ? { email } : null);
                captureAnalytics(email ? "officer_linked" : "officer_unlinked");
              })}
              onLinkOfficer={(uid, targetId) => void adminAction(async () => {
                // Moving a link is two writes: one account may only back one
                // officer record, so the old seat is cleared before the new one
                // is claimed.
                const previous = adminUsers.find((user) => user.uid === uid)?.globalTargetId ?? null;
                if (previous && previous !== targetId) await linkGlobalTarget(previous, null);
                if (targetId) await linkGlobalTarget(targetId, { uid });
                captureAnalytics(targetId ? "officer_linked" : "officer_unlinked");
              })}
            />
          ) : (
            <>
              <button className="page-back" type="button" onClick={() => setView("dashboard")}>
                <Icon name="arrow-left" size={15} />
                All groups
              </button>
              <div className="page-head">
                <div>
                  <h1>{activeMembership?.groupName ?? "Group"}</h1>
                  <div className="meta-row">
                    <span className={status.className}><span className="dot" />{status.label}</span>
                    {/* Members were told the status of something they could not
                        see the name of. The event is the thing being evaluated,
                        so it belongs next to the state of it. */}
                    {campaign ? (
                      <span>Event <strong>{campaign.eventId ? campaign.title : "None selected yet"}</strong></span>
                    ) : null}
                    <span>Closes <strong>{formatWindow(campaign?.endsAt)}</strong></span>
                  </div>
                </div>
                <div className="page-actions">
                  {leadsActiveGroup && groupView === "score" ? (
                    <button
                      className="btn btn--sm"
                      type="button"
                      aria-expanded={managing}
                      onClick={() => setManaging((open) => !open)}
                    >
                      <Icon name="settings" size={14} />
                      {managing ? "Hide group controls" : "Group controls"}
                    </button>
                  ) : null}
                  {!leadsActiveGroup ? (
                    <button
                      className="btn btn--danger btn--sm"
                      type="button"
                      onClick={() => setLeaveDialogOpen(true)}
                    >
                      <Icon name="log-out" size={14} />
                      Leave group
                    </button>
                  ) : null}
                </div>
              </div>

              {groupError ? <p className="notice notice--error" role="alert">{groupError}</p> : null}

              {showLeaderPanel ? (
                <LeaderPanel
                  key={activeGroupId}
                  groupName={activeMembership?.groupName ?? "Group"}
                  events={events}
                  currentEventId={campaign?.eventId}
                  status={campaignState}
                  frozen={Boolean(campaign?.rosterFrozenAt)}
                  memberIds={members.map((member) => member.uid)}
                  progress={leaderProgress}
                  joinCode={leaderInvite?.joinCode ?? null}
                  joinCodeActive={leaderInvite?.active ?? false}
                  busy={leaderBusy}
                  onStateChange={(next, rosterMemberIds) => void handleLeaderState(next, rosterMemberIds)}
                  onToggleJoinCode={(active) => void handleToggleJoinCode(active)}
                  onCopyInvite={() => {
                    const code = leaderInvite?.joinCode;
                    if (!code) return;
                    const link = buildGroupInviteUrl(window.location.origin, code);
                    void navigator.clipboard.writeText(link).then(
                      () => { setInviteCopied(true); setCodeCopied(false); },
                      () => setGroupError("The invite link couldn't be copied. Copy the group code instead."),
                    );
                  }}
                  onCopyCode={() => {
                    const code = leaderInvite?.joinCode;
                    if (!code) return;
                    void navigator.clipboard.writeText(code).then(
                      () => { setCodeCopied(true); setInviteCopied(false); },
                      () => setGroupError("The group code couldn't be copied. Select it and copy it manually."),
                    );
                  }}
                  inviteCopied={inviteCopied}
                  codeCopied={codeCopied}
                  onRenameGroup={(name) => void handleRenameGroup(name)}
                  onSelectEvent={(eventId) => void handleSelectEvent(eventId)}
                  isPublic={groupIsPublic}
                  onSetVisibility={(visibility) => void handleSetVisibility(visibility)}
                  verified={groupIsVerified}
                  onRequestRedo={(reason) => void handleRequestRedo(reason)}
                  redoPending={redoPending}
                />
              ) : null}

              {/* Submitting ends the scoring, not the membership. The
                  confirmation is a panel here rather than a page of its own,
                  so the roster and the event history stay reachable. */}
              {groupView === "done" ? (
                <>
                  <DonePanel />
                  <RosterPanel
                    members={members}
                    frozen={Boolean(campaign?.rosterFrozenAt)}
                    ownerUid={groupOwnerUid}
                    participation={groupParticipation}
                    manageable={leadsActiveGroup}
                    busy={leaderBusy}
                    onRemove={(uid, name) => void handleRemoveMember(uid, name)}
                    onTransfer={(uid, name) => void handleTransferLeadership(uid, name)}
                    onRemovePlaceholder={(memberId, name) => void handleRemovePlaceholder(memberId, name)}
                    onAddPlaceholder={(name) => void handleAddPlaceholder(name)}
                    orderLocked={campaignState === "open" || campaignState === "paused"}
                    onReorder={handleReorderRoster}
                  />
                </>
              ) : groupView === "score" && activeTarget ? (
                <ScoreSheet
                  targets={targets}
                  target={activeTarget}
                  targetIndex={activeIndex}
                  criteria={criteria}
                  answers={answers}
                  changed={changed}
                  saveState={saveState}
                  disabled={!scoringOpen}
                  disabledMessage="Scoring is closed right now."
                  slideFrom={slideFrom}
                  onSelectTarget={goToTarget}
                  onScoreChange={(criterionId, score) => setScore(activeTarget.id, criterionId, score)}
                  onPrevious={() => goToTarget(activeIndex - 1)}
                  onNext={() => goToTarget(activeIndex + 1)}
                  onSubmit={() => void handleSubmit()}
                  acknowledged={acknowledged}
                  setAcknowledged={setAcknowledged}
                  submitting={submitting}
                  submitError={submitError}
                />
              ) : (
                <>
                  {/* A leader has the Open evaluation button and the sentence
                      explaining it a few centimetres above this, so repeating
                      it here was a second copy of their own panel colliding
                      with the first. They are told nothing; everybody else is
                      told what is happening and who can change it. */}
                  {campaignState !== "draft" || !leadsActiveGroup ? (
                    <p className="notice notice--info" role="status">
                      {joinedAfterCampaignOpened
                        ? "You cannot answer this evaluation because it opened before you joined. Its roster was already locked, so nobody in this run is scoring you either. You will be included when your group opens its next evaluation."
                        : campaignState === "paused" ? "Paused by your leader. Your saved scores are safe, and you can carry on when they resume it."
                        : campaignState === "closed" ? "This evaluation is closed. Nothing more can be submitted."
                        : campaignState === "archived" ? "This evaluation is no longer available."
                        : "Scoring hasn't started. Your group leader opens it, so ask them, or an administrator, if you think it should be open by now. Nothing is needed from you until then."}
                    </p>
                  ) : null}
                  <RosterPanel
                    members={members}
                    frozen={Boolean(campaign?.rosterFrozenAt)}
                    ownerUid={groupOwnerUid}
                    participation={groupParticipation}
                    manageable={leadsActiveGroup}
                    busy={leaderBusy}
                    onRemove={(uid, name) => void handleRemoveMember(uid, name)}
                    onTransfer={(uid, name) => void handleTransferLeadership(uid, name)}
                    onRemovePlaceholder={(memberId, name) => void handleRemovePlaceholder(memberId, name)}
                    onAddPlaceholder={(name) => void handleAddPlaceholder(name)}
                    orderLocked={campaignState === "open" || campaignState === "paused"}
                    onReorder={handleReorderRoster}
                  />
                </>
              )}

              <EvaluationHistoryPanel
                entries={history}
                loading={historyLoading}
                error={historyError}
              />
            </>
          )}
        </main>

        {/* Inside the content column, never a child of the .app grid: a third
            grid item would claim the content cell and push .main to row two
            whenever the bar is not display:none. */}
        <BottomNav
          view={view}
          canAdmin={adminClaim}
          onGroups={() => setView("dashboard")}
          onAdmin={() => { setView("admin"); void loadAdmin(); }}
          onMore={() => setMenuOpen(true)}
        />
      </div>

      {joinOpen ? (
        <JoinGroupDialog
          key={inviteCode || "manual"}
          needsName={!hasProfile}
          initialJoinCode={inviteCode}
          busy={joinBusy}
          error={joinError}
          onClose={() => setJoinOpen(false)}
          onJoin={(values) => void handleJoin(values)}
          onCreate={(values) => void handleCreateGroup(values)}
        />
      ) : null}

      {/* Asked as soon as somebody lands in a group that was set up before
          they signed in, rather than sitting in the page behind the sheet. */}
      {claimPromptOpen && unclaimedNames.length > 0 ? (
        <ClaimNameDialog
          groupName={activeMembership?.groupName ?? "This group"}
          placeholders={unclaimedNames}
          likelyId={likelyPlaceholderId}
          busy={leaderBusy}
          onClaim={(memberId) => void handleClaimName(memberId)}
          onDecline={() => setClaimPromptOpen(false)}
        />
      ) : null}

      {leaveDialogOpen && activeMembership ? (
        <LeaveGroupDialog
          groupName={activeMembership.groupName}
          busy={leaveBusy}
          onConfirm={() => void handleLeaveGroup()}
          onCancel={() => setLeaveDialogOpen(false)}
        />
      ) : null}

      {createdInvite ? (
        <ShareInviteDialog
          groupName={createdInvite.groupName}
          joinCode={createdInvite.joinCode}
          inviteUrl={buildGroupInviteUrl(window.location.origin, createdInvite.joinCode)}
          onClose={() => setCreatedInvite(null)}
        />
      ) : null}

    </div>
  );
}
