"use client";

import Image from "next/image";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { createDefaultBallotAnswers, effectiveCampaignStatus } from "../lib/evaluation";
import {
  completeMemberOnboarding,
  getCampaignResults,
  getCurrentMemberProfile,
  isAdminClaim,
  listCommittees,
  listGroupMembers,
  listJoinCodes,
  listMyGroupMembers,
  loadCampaignWorkspace,
  observeAuth,
  saveCampaignDraft,
  signInWithGoogle,
  signOutCurrentUser,
  submitCampaignBallot,
  updateCampaignState,
} from "../lib/firebase";
import type {
  BallotAnswers,
  CampaignDraft,
  CampaignRecord,
  CampaignStatus,
  CampaignTarget,
  CommitteeMemberWithId,
  CommitteeAggregate,
  CommitteeRecord,
  CriterionAggregate,
  JoinCodeRecord,
  RubricCriterion,
} from "../lib/types";

type AppMode = "auth" | "voter" | "review" | "submitted" | "admin";
type AuthMode = "access" | "onboarding";
type PreviewRole = "voter" | "admin";
type SaveState = "idle" | "saving" | "saved" | "error";
type CampaignState = Extract<CampaignStatus, "open" | "paused" | "closed" | "scheduled" | "draft" | "archived">;


const TARGETS: CampaignTarget[] = [
  { id: "alex-rivera", displayName: "Alex Rivera", role: "president", order: 0, active: true },
  { id: "maya-santos", displayName: "Maya Santos", role: "execom", order: 1, active: true },
  { id: "noah-cruz", displayName: "Noah Cruz", role: "execom", order: 2, active: true },
  { id: "lia-mendoza", displayName: "Lia Mendoza", role: "execom", order: 3, active: true },
  { id: "carlo-reyes", displayName: "Carlo Reyes", role: "execom", order: 4, active: true },
  { id: "sam-torres", displayName: "Sam Torres", role: "execom", order: 5, active: true },
];

/** The labels below mirror the supplied ICpEP spreadsheet rubric exactly. */
const CRITERIA: RubricCriterion[] = [
  [
    "attendance",
    "Attendance of meetings",
    "How consistently did this member attend scheduled meetings?",
  ],
  [
    "presentation",
    "Quality of presentation for meetings",
    "How clear, prepared, and useful were this member's meeting presentations?",
  ],
  [
    "participation",
    "Active participation during discussions",
    "How actively did this member contribute during discussions?",
  ],
  [
    "respect",
    "Respect for team members' opinions",
    "How respectfully did this member engage with differing opinions?",
  ],
  [
    "deadlines",
    "Ability to meet deadlines for work in progress & submissions",
    "How reliably did this member meet agreed deadlines and submissions?",
  ],
  [
    "project-execution",
    "Contribution to project execution & achievement",
    "How much did this member help the committee deliver its project goals?",
  ],
  [
    "report-writing",
    "Contribution to report writing",
    "How meaningfully did this member contribute to reports and documentation?",
  ],
  [
    "leadership-initiative",
    "Leadership / initiative",
    "How often did this member take ownership and move useful work forward?",
  ],
  [
    "creative-approach",
    "Creative approach",
    "How constructively did this member apply creative approaches to challenges?",
  ],
  [
    "project-knowledge",
    "Knowledge and understanding of project",
    "How well did this member understand the project's goals and status?",
  ],
].map(([id, label, prompt], order) => ({
  id,
  label,
  prompt,
  order,
  active: true,
  min: 1,
  max: 10,
}));

const DEMO_DEFAULT_ANSWERS = createDefaultBallotAnswers(TARGETS, CRITERIA);
const DEMO_GROUP_MEMBERS: CommitteeMemberWithId[] = TARGETS.map((target) => ({
  uid: `demo-${target.id}`,
  displayName: target.displayName,
  position: target.role,
  active: true,
  joinedAt: "2026-08-01T00:00:00.000Z",
  joinedByCodeId: "DEMO-GROUP",
}));

type LiveWorkspace = {
  campaign: CampaignRecord;
  targets: CampaignTarget[];
  criteria: RubricCriterion[];
  draft: (CampaignDraft & { touchedScoreKeys?: string[] }) | null;
};

type LiveResults = {
  campaignId: string;
  eligibleCount: number | null;
  startedCount: number | null;
  submittedCount: number | null;
  completionRate: number | null;
  populationSuppressed?: boolean;
  aggregates: CriterionAggregate[];
  committeeAggregates?: CommitteeAggregate[];
};

function configuredCampaignId(): string {
  if (typeof process === "undefined") return "";
  return process.env.NEXT_PUBLIC_FIREBASE_CAMPAIGN_ID?.trim() ?? "";
}

function formatTimestamp(value: unknown): string {
  if (!value) return "Not scheduled";
  const milliseconds = value instanceof Date
    ? value.getTime()
    : typeof value === "object" && value !== null && "toMillis" in value && typeof value.toMillis === "function"
      ? value.toMillis()
      : typeof value === "object" && value !== null && "seconds" in value
        ? Number(value.seconds) * 1000
        : new Date(String(value)).getTime();
  const date = new Date(milliseconds);
  return Number.isNaN(date.getTime()) ? "Not scheduled" : date.toLocaleString("en-PH", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Manila",
  });
}

function cloneAnswers(source: BallotAnswers): BallotAnswers {
  return Object.fromEntries(
    Object.entries(source).map(([targetId, scores]) => [targetId, { ...scores }]),
  );
}

function scoreKey(targetId: string, criterionId: string): string {
  return `${targetId}__${criterionId}`;
}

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

function safeAuthError(error: unknown): string {
  const code = typeof error === "object" && error !== null && "code" in error ? String(error.code) : "";
  if (code.includes("popup-closed") || code.includes("cancelled-popup")) return "Google access was cancelled.";
  if (code.includes("popup-blocked")) return "The Google access window was blocked. Allow pop-ups and try again.";
  if (code.includes("account-exists-with-different-credential")) {
    return "Google access could not be completed. Try again or ask an administrator for account help.";
  }
  if (code.includes("too-many-requests")) return "Too many attempts. Wait a moment and try again.";
  return "Google access could not be completed. Try again.";
}

function formatCount(count: number): string {
  return `${count} changed`;
}

function roleLabel(role: CampaignTarget["role"]): string {
  const value = String(role);
  if (value === "president") return "President";
  if (value === "execom") return "ExeCom";
  return "Member";
}

function roleMark(role: CampaignTarget["role"]): string {
  const value = String(role);
  if (value === "president") return "P";
  if (value === "execom") return "E";
  return "M";
}

function Icon({ name, size = 18 }: { name: "arrow-left" | "arrow-right" | "check" | "copy" | "lock" | "spark" | "close"; size?: number }) {
  const common = {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
  };
  if (name === "arrow-left") return <svg {...common}><path d="m15 18-6-6 6-6" /><path d="M9 12h10" /></svg>;
  if (name === "arrow-right") return <svg {...common}><path d="m9 18 6-6-6-6" /><path d="M5 12h10" /></svg>;
  if (name === "check") return <svg {...common}><path d="m5 12 4 4L19 6" /></svg>;
  if (name === "copy") return <svg {...common}><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" /></svg>;
  if (name === "lock") return <svg {...common}><rect x="4" y="10" width="16" height="11" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3" /></svg>;
  if (name === "spark") return <svg {...common}><path d="m12 3 1.4 5.6L19 10l-5.6 1.4L12 17l-1.4-5.6L5 10l5.6-1.4L12 3Z" /><path d="m19 16 .6 2.4L22 19l-2.4.6L19 22l-.6-2.4L16 19l2.4-.6L19 16Z" /></svg>;
  return <svg {...common}><path d="m6 6 12 12M18 6 6 18" /></svg>;
}

function StatusDot({ status }: { status: "live" | "demo" | "saved" | "changed" }) {
  return <span className={`status-dot status-dot--${status}`} aria-hidden="true" />;
}

function AppHeader({
  mode,
  setMode,
  demo,
  previewRole,
  setPreviewRole,
  authUser,
  onSignOut,
  canAdmin,
  onAdminDenied,
}: {
  mode: AppMode;
  setMode: (mode: AppMode) => void;
  demo: boolean;
  previewRole: PreviewRole;
  setPreviewRole: (role: PreviewRole) => void;
  authUser: { displayName?: string | null; email?: string | null } | null;
  onSignOut: () => void;
  canAdmin: boolean;
  onAdminDenied: () => void;
}) {
  return (
    <header className="app-header">
      <a className="skip-link" href="#main-content">Skip to workbook</a>
      <div className="app-bar">
        <a className="brand-lockup" href="#main-content" aria-label="ICpEP Member Evaluation home">
          {/* Supplied club artwork is a local static identity asset. */}
          <Image src="/brand/icpeplogo.jpg" alt="ICpEP" className="brand-logo" width={56} height={56} priority />
          <span className="brand-copy">
            <strong>ICpEP</strong>
            <span>Member evaluation</span>
          </span>
        </a>
        <div className="app-bar-tools">
          <span className={`mode-badge ${demo ? "mode-badge--demo" : "mode-badge--live"}`}>
            <StatusDot status={demo ? "demo" : "live"} />
            {demo ? "Demo mode · no persistence" : "Live Firebase"}
          </span>
          {demo ? (
            <label className="preview-switch">
              <span>Preview as</span>
              <select
                value={previewRole}
                onChange={(event) => {
                  const next = event.target.value as PreviewRole;
                  setPreviewRole(next);
                  setMode(next === "admin" ? "admin" : "voter");
                }}
                aria-label="Choose demo preview role"
              >
                <option value="voter">Voter</option>
                <option value="admin">Admin</option>
              </select>
            </label>
          ) : authUser ? (
            <button className="quiet-button" type="button" onClick={onSignOut}>Sign out</button>
          ) : null}
        </div>
      </div>
      <div className="app-nav-row">
        <nav className="app-nav" aria-label="Application sections">
          <button className={mode === "auth" ? "nav-button nav-button--active" : "nav-button"} type="button" onClick={() => setMode("auth")}>Access</button>
          <button
            className={`${mode === "voter" || mode === "review" || mode === "submitted" ? "nav-button nav-button--active" : "nav-button"} ${!demo && !authUser ? "nav-button--locked" : ""}`}
            type="button"
            aria-disabled={!demo && !authUser}
            onClick={() => {
              if (!demo && !authUser) {
                setMode("auth");
                return;
              }
              setMode("voter");
            }}
          >Group workbook</button>
          <button className={`${mode === "admin" ? "nav-button nav-button--active" : "nav-button"} ${!canAdmin ? "nav-button--locked" : ""}`} type="button" aria-disabled={!canAdmin} onClick={() => { if (canAdmin) setMode("admin"); else onAdminDenied(); }}>Admin console</button>
        </nav>
        <p className="confidential-note"><Icon name="lock" size={14} /> Confidential ballot · one submission</p>
      </div>
    </header>
  );
}

function DemoNotice({ children }: { children: React.ReactNode }) {
  return <div className="demo-notice" role="status"><StatusDot status="demo" /><span>{children}</span></div>;
}

function AuthPanel({
  authMode,
  form,
  setForm,
  onGoogle,
  onSubmit,
  onSignOut,
  busy,
  authError,
  live,
  authUser,
}: {
  authMode: AuthMode;
  form: { fullName: string; joinCode: string };
  setForm: (form: { fullName: string; joinCode: string }) => void;
  onGoogle: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onSignOut: () => void;
  busy: boolean;
  authError: string;
  live: boolean;
  authUser: { displayName?: string | null; email?: string | null } | null;
}) {
  const isOnboarding = authMode === "onboarding";
  return (
    <section className="auth-layout" aria-labelledby="auth-heading">
      <div className="auth-intro">
        <span className="section-meta"><Icon name="spark" size={14} /> ICpEP group workspace</span>
        <h1 id="auth-heading">A clear score sheet for the people doing the work.</h1>
        <p>Use one group code to join your shared roster. When the facilitator opens the campaign, everyone in the group evaluates the same people and your final ballot stays confidential.</p>
        <dl className="auth-facts">
          <div><dt>1</dt><dd>shared group roster</dd></div>
          <div><dt>10</dt><dd>criteria per person</dd></div>
          <div><dt>1–10</dt><dd>score range</dd></div>
        </dl>
      </div>
      <div className="auth-panel glass-surface">
        {isOnboarding ? (
          <>
            <span className="section-meta">Complete group access</span>
            <h2>Join your evaluation group</h2>
            <p className="muted-copy">Your Google account is connected. Add the name your group will recognize and the code shared by your facilitator.</p>
          </>
        ) : (
          <>
            <div className="panel-kicker-row">
              <span className="section-meta">Private member workspace</span>
              <span className="secure-chip"><Icon name="lock" size={13} /> secure</span>
            </div>
            <h2>Continue with Google</h2>
            <p className="muted-copy">Use your Google account to access a group roster. Your identity stays with Google.</p>
          </>
        )}
        {authError ? <p className="form-error" role="alert">{authError}</p> : null}
        {authUser && !isOnboarding ? (
          <div className="signed-in-row">
            <div><strong>{authUser.displayName || "Google member"}</strong><span>{authUser.email}</span></div>
            <button type="button" className="quiet-button" onClick={onSignOut}>Sign out</button>
          </div>
        ) : null}
        {!authUser || isOnboarding ? (
          <>
            {!isOnboarding ? (
              <button className="google-button google-button--primary" type="button" onClick={onGoogle} disabled={busy}>
                <Image src="/brand/google-g-logo.png" alt="" className="google-mark" width={32} height={33} />
                {busy ? "Connecting…" : "Continue with Google"}
                <Icon name="arrow-right" size={17} />
              </button>
            ) : null}
            {isOnboarding ? (
              <form className="auth-form" onSubmit={onSubmit}>
                <label>
                  <span>Your display name</span>
                  <input required autoComplete="name" value={form.fullName} onChange={(event) => setForm({ ...form, fullName: event.target.value })} placeholder="e.g. Jamie Dela Cruz" />
                </label>
                <label>
                  <span>Group code</span>
                  <input required autoComplete="off" value={form.joinCode} onChange={(event) => setForm({ ...form, joinCode: event.target.value.toUpperCase() })} placeholder="e.g. ICPEP-26" />
                  <small>Everyone entering this code joins one shared roster. Your facilitator controls who receives it.</small>
                </label>
                <button className="primary-button primary-button--wide" type="submit" disabled={busy}>
                  {busy ? "Joining group…" : "Join group roster"}
                  <Icon name="arrow-right" size={17} />
                </button>
              </form>
            ) : null}
          </>
        ) : null}
        {!live ? <DemoNotice>Demo access is a preview only. No Google account, group roster, ballot, or personal data is saved.</DemoNotice> : null}
      </div>
    </section>
  );
}

function MemberRail({
  targets,
  activeIndex,
  answers,
  changed,
  onSelect,
}: {
  targets: readonly CampaignTarget[];
  activeIndex: number;
  answers: BallotAnswers;
  changed: Set<string>;
  onSelect: (index: number) => void;
}) {
  return (
    <section className="member-rail glass-surface" aria-labelledby="member-rail-heading">
      <div className="section-label-row">
        <div><span className="section-meta">Group roster</span><h2 id="member-rail-heading">Evaluate each member</h2></div>
        <span className="position-count">{activeIndex + 1} / {targets.length}</span>
      </div>
      <p className="roster-context">Everyone who joins with this group code appears in one shared roster. The facilitator freezes this list when the campaign opens.</p>
      <div className="member-scroller" role="list" aria-label="Group roster members">
        {targets.map((target, index) => {
          const changedCount = Object.keys(answers[target.id] ?? {}).filter((criterionId) => changed.has(scoreKey(target.id, criterionId))).length;
          const active = index === activeIndex;
          return (
            <div role="listitem" key={target.id}>
              <button
                className={`member-tab ${active ? "member-tab--active" : ""}`}
                type="button"
                aria-current={active ? "true" : undefined}
                onClick={() => onSelect(index)}
              >
                <span className="member-tab-top"><span className={`role-mark role-mark--${target.role}`}>{roleMark(target.role)}</span><span>{roleLabel(target.role)}</span><StatusDot status={changedCount > 0 ? "changed" : "saved"} /></span>
                <strong>{target.displayName}</strong>
                <span className="member-tab-meta">{changedCount ? formatCount(changedCount) : "Default 10s"}</span>
              </button>
            </div>
          );
        })}
      </div>
      <p className="rail-hint">Swipe or choose a member. Every score starts at <strong>10</strong>; changed cells remain marked for review.</p>
    </section>
  );
}

function RosterEmptyState({ admin = false }: { admin?: boolean }) {
  return (
    <section className="roster-empty glass-surface" role="status" aria-labelledby="roster-empty-heading">
      <div className="roster-empty-mark" aria-hidden="true"><Icon name="spark" size={22} /></div>
      <div>
        <h2 id="roster-empty-heading">{admin ? "No group roster yet" : "Your group roster is not ready"}</h2>
        <p>{admin ? "Share a group code, then wait for members to join. Their positions and names will appear here before you open the campaign." : "Ask your facilitator to share the group code and finish the roster. Scoring starts after the facilitator opens the campaign."}</p>
      </div>
    </section>
  );
}

function GroupRosterPreview({ members, frozen }: { members: readonly CommitteeMemberWithId[]; frozen: boolean }) {
  return (
    <section className="roster-preview glass-surface" aria-labelledby="group-roster-heading">
      <div className="section-label-row">
        <div><span className="section-meta">{frozen ? "Frozen campaign roster" : "People currently in this group"}</span><h2 id="group-roster-heading">{members.length} {members.length === 1 ? "member" : "members"}</h2></div>
        <span className="position-count">{frozen ? "locked" : "live"}</span>
      </div>
      <p className="roster-context">{frozen ? "This snapshot is the list everyone evaluates for this campaign." : "Members using the same group code collect here before the facilitator opens and freezes the campaign."}</p>
      {members.length ? <ul className="roster-list">{members.map((member) => <li key={member.uid}><span className="roster-avatar" aria-hidden="true">{member.displayName.slice(0, 1).toUpperCase()}</span><span><strong>{member.displayName}</strong><small>{roleLabel(member.position as CampaignTarget["role"])}</small></span><StatusDot status="saved" /></li>)}</ul> : <RosterEmptyState />}
    </section>
  );
}

function ScorePicker({
  criterion,
  value,
  onCancel,
  onSet,
  promptId,
}: {
  criterion: RubricCriterion;
  value: number;
  onCancel: () => void;
  onSet: (score: number) => void;
  promptId?: string;
}) {
  const [draftScore, setDraftScore] = useState(value);
  const selectRef = useRef<HTMLSelectElement>(null);
  const dialogRef = useRef<HTMLElement>(null);
  useEffect(() => {
    selectRef.current?.focus();
  }, []);

  useEffect(() => {
    const listener = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Tab") {
        const dialog = dialogRef.current;
        if (!dialog) return;
        const focusable = Array.from(dialog.querySelectorAll<HTMLElement>(
          'button:not([disabled]), select:not([disabled]), input:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
        ));
        if (!focusable.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        onCancel();
      } else if (event.key === "ArrowUp" || event.key === "ArrowRight") {
        event.preventDefault();
        setDraftScore((score) => Math.min(10, score + 1));
      } else if (event.key === "ArrowDown" || event.key === "ArrowLeft") {
        event.preventDefault();
        setDraftScore((score) => Math.max(1, score - 1));
      } else if (event.key === "Enter") {
        event.preventDefault();
        onSet(draftScore);
      }
    };
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, [draftScore, onCancel, onSet]);

  return (
    <div className="picker-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onCancel(); }}>
      <section ref={dialogRef} className="score-picker glass-surface" role="dialog" aria-modal="true" aria-labelledby="score-picker-heading" aria-describedby={promptId ?? "score-picker-prompt"}>
        <div className="picker-grabber" aria-hidden="true" />
        <div className="picker-heading"><span className="section-meta">Score this criterion</span><h2 id="score-picker-heading">{criterion.label}</h2><p id={promptId ?? "score-picker-prompt"}>{criterion.prompt}</p></div>
        <div className="wheel-row">
          <button className="step-button" type="button" aria-label="Decrease score" onClick={() => setDraftScore((score) => Math.max(1, score - 1))}>−</button>
          <div className="wheel-column" aria-live="polite">
            <span className="wheel-neighbor">{draftScore === 1 ? "—" : draftScore - 1}</span>
            <span className="wheel-current">{draftScore}</span>
            <span className="wheel-neighbor">{draftScore === 10 ? "—" : draftScore + 1}</span>
          </div>
          <button className="step-button" type="button" aria-label="Increase score" onClick={() => setDraftScore((score) => Math.min(10, score + 1))}>+</button>
        </div>
        <div className="picker-scale"><span>1 · needs attention</span><span>10 · strong</span></div>
        <label className="native-score-label">
          <span>Keyboard / screen reader score</span>
          <select ref={selectRef} value={draftScore} onChange={(event) => setDraftScore(Number(event.target.value))} aria-label={`Select score for ${criterion.label}`}>
            {Array.from({ length: 10 }, (_, index) => index + 1).map((score) => <option key={score} value={score}>{score}</option>)}
          </select>
        </label>
        <div className="picker-actions"><button className="secondary-button" type="button" onClick={onCancel}>Cancel</button><button className="primary-button" type="button" onClick={() => onSet(draftScore)}>Set score</button></div>
        <p className="picker-keyboard-hint">Use ↑ ↓ or ← → to adjust · Enter to set · Escape to cancel</p>
      </section>
    </div>
  );
}

function Workbook({
  target,
  criteria,
  targetIndex,
  totalTargets,
  answers,
  changed,
  saveState,
  scoringDisabled,
  disabledMessage,
  onOpenPicker,
  onPrevious,
  onNext,
  onReview,
  onSwipe,
}: {
  target: CampaignTarget;
  criteria: readonly RubricCriterion[];
  targetIndex: number;
  totalTargets: number;
  answers: BallotAnswers;
  changed: Set<string>;
  saveState: SaveState;
  scoringDisabled?: boolean;
  disabledMessage?: string;
  onOpenPicker: (criterion: RubricCriterion, trigger: HTMLButtonElement) => void;
  onPrevious: () => void;
  onNext: () => void;
  onReview: () => void;
  onSwipe: (delta: number) => void;
}) {
  const touchStart = useRef<number | null>(null);
  const changedCount = criteria.filter((criterion) => changed.has(scoreKey(target.id, criterion.id))).length;
  return (
    <section className="workbook glass-surface" aria-labelledby="workbook-heading" onTouchStart={(event) => { touchStart.current = event.touches[0]?.clientX ?? null; }} onTouchEnd={(event) => { if (touchStart.current == null) return; const delta = (event.changedTouches[0]?.clientX ?? touchStart.current) - touchStart.current; if (Math.abs(delta) > 44) onSwipe(delta); touchStart.current = null; }}>
      <div className="workbook-heading-row">
        <div><span className="section-meta">Target {targetIndex + 1} of {totalTargets}</span><h2 id="workbook-heading" tabIndex={-1}>{target.displayName} <span aria-hidden="true">·</span> <span>{roleLabel(target.role)}</span></h2><p className="workbook-subtitle">Every value began at <strong>10</strong>. {changedCount ? `${changedCount} of ${criteria.length} changed.` : "No values changed yet."}</p></div>
        <span className="default-badge"><StatusDot status={changedCount ? "changed" : "saved"} />{changedCount ? `${changedCount} changed` : "Default score: 10"}</span>
      </div>
      <div className="table-wrap">
        <table className="score-table">
          <caption className="sr-only">Scores for {target.displayName}. All scores began at 10.</caption>
          <thead><tr><th scope="col" className="number-col">#</th><th scope="col">Criteria</th><th scope="col" className="score-col">Score</th></tr></thead>
          <tbody>{criteria.map((criterion, index) => {
            const score = answers[target.id]?.[criterion.id] ?? 10;
            const isChanged = changed.has(scoreKey(target.id, criterion.id));
            return <tr className={isChanged ? "score-row score-row--changed" : "score-row"} key={criterion.id}><td className="number-col">{index + 1}</td><th scope="row"><span>{criterion.label}</span>{isChanged ? <small>changed from default</small> : null}</th><td className="score-col"><button className={`score-button ${isChanged ? "score-button--changed" : ""}`} type="button" disabled={scoringDisabled} onClick={(event) => onOpenPicker(criterion, event.currentTarget)} aria-label={`${criterion.label}, score ${score}. ${isChanged ? "Changed from default 10" : "Default 10"}`}><span>{score}</span><span className="score-edit">Edit</span></button></td></tr>;
          })}</tbody>
        </table>
      </div>
      <div className="workbook-footer">
        <button className="secondary-button" type="button" onClick={onPrevious} disabled={targetIndex === 0 || scoringDisabled}><Icon name="arrow-left" size={18} />Previous</button>
        <div className="save-status" aria-live="polite"><StatusDot status={saveState === "error" ? "changed" : saveState === "saved" ? "saved" : "demo"} /><span>{saveState === "saving" ? "Saving draft…" : saveState === "saved" ? "Saved" : saveState === "error" ? "Save needs attention" : "Demo draft · local only"}</span></div>
        <button className="primary-button" type="button" onClick={targetIndex === totalTargets - 1 ? onReview : onNext} disabled={scoringDisabled}>{targetIndex === totalTargets - 1 ? "Review all" : "Next member"}<Icon name="arrow-right" size={18} /></button>
      </div>
      <div className="review-prompt"><span><strong>{totalTargets * criteria.length} scores</strong> in this ballot</span>{scoringDisabled ? <span role="status">{disabledMessage ?? "Scoring is unavailable while this campaign is not open."}</span> : <button type="button" className="text-button" onClick={onReview}>Review before submit <Icon name="arrow-right" size={15} /></button>}</div>
      <span className="sr-only" aria-live="polite">Target {targetIndex + 1} of {totalTargets}: {target.displayName}</span>
    </section>
  );
}

function ReviewView({
  targets,
  criteria,
  answers,
  changed,
  acknowledged,
  setAcknowledged,
  onBack,
  onSubmit,
  submitting,
  error,
}: {
  targets: readonly CampaignTarget[];
  criteria: readonly RubricCriterion[];
  answers: BallotAnswers;
  changed: Set<string>;
  acknowledged: boolean;
  setAcknowledged: (value: boolean) => void;
  onBack: () => void;
  onSubmit: () => void;
  submitting: boolean;
  error: string;
}) {
  const changedTotal = changed.size;
  return (
    <section className="review-view glass-surface" aria-labelledby="review-heading">
      <div className="review-heading"><span className="section-meta">Finish review</span><h1 id="review-heading">Review every score before you submit.</h1><p>All {targets.length * criteria.length} values began at <strong>10</strong>. {changedTotal ? `${changedTotal} changed value${changedTotal === 1 ? "" : "s"} are marked.` : "No values have changed from the default."}</p></div>
      <div className="review-summary-banner"><StatusDot status="saved" /><div><strong>Defaults began at 10</strong><span>Untouched values stay at 10; a value changed back to 10 is still marked as changed.</span></div></div>
      <div className="review-tables">{targets.map((target) => <section className="review-target" key={target.id} aria-labelledby={`review-${target.id}`}><div className="review-target-heading"><h2 id={`review-${target.id}`}>{target.displayName}</h2><span>{roleLabel(target.role)} · {criteria.filter((criterion) => changed.has(scoreKey(target.id, criterion.id))).length} changed</span></div><div className="table-wrap"><table className="review-table"><thead><tr><th scope="col">#</th><th scope="col">Criteria</th><th scope="col">Score</th></tr></thead><tbody>{criteria.map((criterion, index) => { const score = answers[target.id]?.[criterion.id] ?? 10; const isChanged = changed.has(scoreKey(target.id, criterion.id)); return <tr className={isChanged ? "score-row--changed" : ""} key={criterion.id}><td>{index + 1}</td><th scope="row">{criterion.label}</th><td><strong>{score}</strong>{isChanged ? <small>changed</small> : null}</td></tr>; })}</tbody></table></div></section>)}</div>
      {error ? <p className="form-error" role="alert">{error}</p> : null}
      <div className="review-check"><input id="review-acknowledgement" type="checkbox" aria-describedby="review-ack-copy" checked={acknowledged} onChange={(event) => setAcknowledged(event.target.checked)} /><label htmlFor="review-acknowledgement" id="review-ack-copy"><strong>I reviewed all targets and scores.</strong><small>I understand this is one confidential submission for the current campaign and cannot be edited after sending.</small></label></div>
      <div className="review-actions"><button className="secondary-button" type="button" onClick={onBack}><Icon name="arrow-left" size={18} />Back to workbook</button><button className="primary-button" type="button" disabled={!acknowledged || submitting} onClick={onSubmit}>{submitting ? "Submitting securely…" : "Submit confidential ballot"}<Icon name="lock" size={17} /></button></div>
    </section>
  );
}

function SubmittedView({ onRestart, campaign, live }: { onRestart: () => void; campaign: CampaignRecord | null; live: boolean }) {
  return <section className="submitted-view glass-surface" aria-labelledby="submitted-heading"><div className="submitted-icon"><Icon name="check" size={32} /></div><span className="section-meta">Ballot received</span><h1 id="submitted-heading">Thank you for reviewing your group.</h1><p>Your confidential ballot is complete. Individual scores will not be shown to members or ordinary admin views; only privacy-safe aggregates can be reported.</p><div className="submitted-meta"><span><strong>Campaign</strong><small>{campaign?.title ?? "Demo evaluation preview"}{campaign ? ` · rubric ${campaign.rubricVersion}` : ""}</small></span><span><strong>Status</strong><small>{live ? "Final submission recorded" : "Demo submission only · not saved"}</small></span></div><button type="button" className="secondary-button" onClick={onRestart}>{live ? "Return to campaign" : "Return to workbook preview"}</button></section>;
}

function AdminConsole({
  campaign,
  campaignState,
  targets,
  groupMembers,
  criteria,
  committees,
  joinCodes,
  results,
  joinCodeVisible,
  setJoinCodeVisible,
  copyJoinCode,
  copyNotice,
  liveError,
  live,
  canAdmin,
  onStateChange,
  onLiveLimitation,
}: {
  campaign: CampaignRecord | null;
  campaignState: CampaignState;
  targets: readonly CampaignTarget[];
  groupMembers: readonly CommitteeMemberWithId[];
  criteria: readonly RubricCriterion[];
  committees: readonly CommitteeRecord[];
  joinCodes: readonly JoinCodeRecord[];
  results: LiveResults | null;
  joinCodeVisible: boolean;
  setJoinCodeVisible: (visible: boolean) => void;
  copyJoinCode: () => void;
  copyNotice: string;
  liveError: string;
  live: boolean;
  canAdmin: boolean;
  onStateChange: (state: Extract<CampaignState, "open" | "paused" | "closed">) => void;
  onLiveLimitation: () => void;
}) {
  if (live && !canAdmin) {
    return <section className="admin-console" aria-labelledby="admin-heading"><div className="admin-heading-row"><div><span className="section-meta">Facilitator access</span><h1 id="admin-heading">Admin console</h1><p>Admin controls are protected by a trusted Firebase ID-token claim. This Google account is not provisioned for admin access.</p></div><span className="campaign-status campaign-status--paused"><StatusDot status="changed" />Access required</span></div><section className="admin-section glass-surface admin-locked" aria-live="polite"><h2>Admin claim required</h2><p>Ask an ICpEP facilitator to provision the admin claim, then refresh your Google session to update the token. Group workbooks remain available to eligible members.</p><button className="secondary-button" type="button" onClick={onLiveLimitation}>Why is this locked?</button></section></section>;
  }
  const controls = [
    { id: "open", label: "Open campaign", description: "Accept new drafts and final ballots." },
    { id: "paused", label: "Pause campaign", description: "Keep drafts safe while stopping submissions." },
    { id: "closed", label: "Close campaign", description: "Stop all writes after the review window." },
  ] as const;
  const statusLabel = campaignState === "open" ? "Open" : campaignState === "paused" ? "Paused" : campaignState === "closed" ? "Closed" : campaignState === "scheduled" ? "Scheduled" : campaignState === "archived" ? "Archived" : "Draft";
  const activeCode = joinCodes.find((code) => code.active) ?? joinCodes[0];
  const aggregateRows = results?.aggregates ?? [];
  return (
    <section className="admin-console" aria-labelledby="admin-heading">
      <div className="admin-heading-row"><div><span className="section-meta">Facilitator view</span><h1 id="admin-heading">{campaign?.title ?? "Campaign controls"}</h1><p>{campaign?.description ?? "Keep the window, roster, rubric, and privacy threshold legible in one table-oriented console."}</p></div><span className={`campaign-status campaign-status--${campaignState}`}><StatusDot status={campaignState === "open" ? "live" : "changed"} />{statusLabel}</span></div>
      {!live ? <DemoNotice>Demo admin console · metrics and controls are illustrative. Nothing here writes to Firebase.</DemoNotice> : null}
      {live && liveError ? <p className="live-error" role="alert">{liveError}</p> : null}
      <section className="admin-section glass-surface" aria-labelledby="window-heading"><div className="admin-section-heading"><div><span className="section-meta">01 · campaign window</span><h2 id="window-heading">Open / pause / close</h2></div><span className="mono-label">Asia/Manila · UTC+8</span></div><p className="section-explainer">Opening freezes the active group roster. Everyone who joined with the same group code then evaluates the same people; pausing stops new score writes without changing the frozen list.</p><div className="control-strip">{controls.map((control) => <button key={control.id} className={`control-button ${campaignState === control.id ? "control-button--active" : ""}`} type="button" disabled={campaignState === control.id} onClick={() => onStateChange(control.id)}><span><strong>{control.label}</strong><small>{control.description}</small></span>{campaignState === control.id ? <Icon name="check" size={18} /> : null}</button>)}</div><dl className="schedule-grid"><div><dt>Schedule</dt><dd>{formatTimestamp(campaign?.startsAt)} → {formatTimestamp(campaign?.endsAt)}</dd></div><div><dt>Eligibility</dt><dd>{campaign?.eligibleCommitteeIds?.length ? `${campaign.eligibleCommitteeIds.length} eligible group${campaign.eligibleCommitteeIds.length === 1 ? "" : "s"}` : "No eligible groups configured"}</dd></div><div><dt>Final ballot</dt><dd>One per member · immutable after submit</dd></div></dl></section>
      <section className="admin-section glass-surface" aria-labelledby="access-heading"><div className="admin-section-heading"><div><span className="section-meta">02 · group access</span><h2 id="access-heading">Group code and eligibility</h2></div><button type="button" className="quiet-button" onClick={() => setJoinCodeVisible(!joinCodeVisible)} disabled={!activeCode}>{joinCodeVisible ? "Hide code" : "Reveal code"}</button></div><p className="section-explainer">A group code is a free join key, like a Microsoft Teams team code: share it with the people who should be in one roster. It grants no administrative access.</p><div className="join-code-row">{activeCode ? <><code>{joinCodeVisible ? activeCode.id : "••••••••"}</code><button className="secondary-button" type="button" onClick={copyJoinCode}><Icon name="copy" size={16} />Copy group code</button></> : <span className="empty-state">No group code configured. Create one before inviting members.</span>}{copyNotice ? <span className="copy-notice" role="status">{copyNotice}</span> : null}</div><table className="admin-table"><caption className="sr-only">Eligible groups</caption><thead><tr><th scope="col">Group</th><th scope="col">Status</th><th scope="col">Eligibility</th></tr></thead><tbody>{committees.length ? committees.map((committee) => <tr key={committee.id}><th scope="row">{committee.name}</th><td>{committee.active ? "Active" : "Inactive"}</td><td>{(() => { const eligible = committee.active && campaign?.eligibleCommitteeIds?.includes(committee.id); return <span className="inline-status"><StatusDot status={eligible ? "saved" : "changed"} />{eligible ? "Eligible" : "Not eligible"}</span>; })()}</td></tr>) : <tr><td colSpan={3} className="empty-state">No groups configured. A group appears after its first member is enrolled.</td></tr>}</tbody></table></section>
      <section className="admin-section glass-surface" aria-labelledby="roster-heading"><div className="admin-section-heading"><div><span className="section-meta">03 · frozen group roster</span><h2 id="roster-heading">People members will evaluate</h2></div><span className="mono-label">{targets.length || groupMembers.length} {(targets.length || groupMembers.length) === 1 ? "person" : "people"}</span></div><p className="section-explainer">The roster is shared by the group code. Confirm names and positions before opening; after open, this snapshot stays fixed for the campaign.</p>{targets.length ? <table className="admin-table"><thead><tr><th scope="col">Person</th><th scope="col">Position</th><th scope="col">Included</th></tr></thead><tbody>{targets.map((target) => <tr key={target.id}><th scope="row">{target.displayName}</th><td>{roleLabel(target.role)}</td><td><span className="inline-status"><StatusDot status="saved" />{target.active ? "Yes" : "No"}</span></td></tr>)}</tbody></table> : <GroupRosterPreview members={groupMembers} frozen={false} />}</section>
      <section className="admin-section glass-surface" aria-labelledby="rubric-heading"><div className="admin-section-heading"><div><span className="section-meta">04 · rubric</span><h2 id="rubric-heading">{criteria.length} criteria · version {campaign?.rubricVersion ?? "—"}</h2></div><span className="mono-label">Scale 1–10</span></div>{criteria.length ? <ol className="criteria-list">{criteria.map((criterion) => <li key={criterion.id}><span>{criterion.order + 1}</span><strong>{criterion.label}</strong><small>{criterion.prompt}</small></li>)}</ol> : <p className="empty-state">No rubric criteria configured.</p>}</section>
      <section className="admin-section glass-surface" aria-labelledby="metrics-heading"><div className="admin-section-heading"><div><span className="section-meta">05 · privacy-safe results</span><h2 id="metrics-heading">Aggregate progress and scores</h2></div><span className="privacy-chip">Suppression threshold k&lt;{campaign?.minRespondents ?? 5}</span></div>{results ? <><table className="metrics-table"><thead><tr><th scope="col">Eligible</th><th scope="col">Started</th><th scope="col">Submitted</th><th scope="col">Completion</th></tr></thead><tbody><tr><td>{results.eligibleCount ?? "—"}</td><td>{results.startedCount ?? "—"}</td><td>{results.submittedCount ?? "—"}</td><td>{results.completionRate == null ? "—" : `${(results.completionRate * 100).toFixed(1)}%`}</td></tr></tbody></table><p className="table-note">{results.populationSuppressed ? "Participation counts are hidden until at least the campaign threshold is met." : "Results never expose names, emails, UIDs, or raw ballot rows."}</p><div className="aggregate-wrap"><table className="admin-table"><caption>Aggregate target / criterion results</caption><thead><tr><th scope="col">Target</th><th scope="col">Criterion</th><th scope="col">n</th><th scope="col">Mean</th></tr></thead><tbody>{aggregateRows.length ? aggregateRows.map((aggregate) => { const target = targets.find((item) => item.id === aggregate.targetId); const criterion = criteria.find((item) => item.id === aggregate.criterionId); return <tr key={`${aggregate.targetId}-${aggregate.criterionId}`}><th scope="row">{target?.displayName ?? aggregate.targetId}</th><td>{criterion?.label ?? aggregate.criterionId}</td><td>{aggregate.suppressed ? <span className="suppressed">Suppressed (k&lt;{campaign?.minRespondents ?? 5})</span> : aggregate.n == null ? "—" : aggregate.n}</td><td>{aggregate.suppressed || aggregate.mean == null ? "—" : aggregate.mean.toFixed(1)}</td></tr>; }) : <tr><td colSpan={4} className="empty-state">No aggregate results yet.</td></tr>}</tbody></table></div></> : <p className="empty-state">Results are not available yet.</p>}</section>
    </section>
  );
}

export default function Home() {
  const firebaseConfigured = isFirebaseConfigured();
  const campaignId = configuredCampaignId();
  const live = firebaseConfigured;
  const liveConfigurationError = live && !campaignId ? "Firebase is configured, but NEXT_PUBLIC_FIREBASE_CAMPAIGN_ID is missing. Add it before accessing a live campaign." : "";
  const [mode, setMode] = useState<AppMode>(() => (live ? "auth" : "voter"));
  const [previewRole, setPreviewRole] = useState<PreviewRole>("voter");
  const [activeIndex, setActiveIndex] = useState(0);
  const [targets, setTargets] = useState<CampaignTarget[]>(() => [...TARGETS]);
  const [groupMembers, setGroupMembers] = useState<CommitteeMemberWithId[]>(() => live ? [] : DEMO_GROUP_MEMBERS);
  const [criteria, setCriteria] = useState<RubricCriterion[]>(() => [...CRITERIA]);
  const [campaign, setCampaign] = useState<CampaignRecord | null>(null);
  const [ballotSubmitted, setBallotSubmitted] = useState(false);
  const [answers, setAnswers] = useState<BallotAnswers>(() => cloneAnswers(DEMO_DEFAULT_ANSWERS));
  const [changed, setChanged] = useState<Set<string>>(() => new Set());
  const [picker, setPicker] = useState<{ criterion: RubricCriterion; targetId: string } | null>(null);
  const pickerTriggerRef = useRef<HTMLButtonElement | null>(null);
  const draftWriteQueue = useRef<Promise<void>>(Promise.resolve());
  const previousEffectiveState = useRef<CampaignState | null>(null);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [authMode, setAuthMode] = useState<AuthMode>("access");
  const [authForm, setAuthForm] = useState({ fullName: "", joinCode: "" });
  const [authError, setAuthError] = useState("");
  const [authBusy, setAuthBusy] = useState(false);
  const [authUser, setAuthUser] = useState<{ uid: string; displayName?: string | null; email?: string | null } | null>(null);
  const [adminClaim, setAdminClaim] = useState(false);
  const [committeeId, setCommitteeId] = useState("");
  const [acknowledged, setAcknowledged] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [campaignState, setCampaignState] = useState<CampaignState>(() => live ? "draft" : "open");
  const [, setClockTick] = useState(0);
  const [joinCodes, setJoinCodes] = useState<JoinCodeRecord[]>([]);
  const [committees, setCommittees] = useState<CommitteeRecord[]>([]);
  const [results, setResults] = useState<LiveResults | null>(null);
  const [joinCodeVisible, setJoinCodeVisible] = useState(false);
  const [copyNotice, setCopyNotice] = useState("");
  const [liveError, setLiveError] = useState(liveConfigurationError);

  const applyWorkspace = useCallback((workspace: LiveWorkspace) => {
    const nextTargets = workspace.targets.filter((target) => target.active).sort((a, b) => a.order - b.order);
    const nextCriteria = workspace.criteria.filter((criterion) => criterion.active).sort((a, b) => a.order - b.order);
    const defaults = createDefaultBallotAnswers(nextTargets, nextCriteria);
    const draftAnswers = workspace.draft?.answers ?? {};
    for (const target of nextTargets) {
      for (const criterion of nextCriteria) {
        const value = draftAnswers[target.id]?.[criterion.id];
        if (typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 10) {
          defaults[target.id][criterion.id] = value;
        }
      }
    }
    setCampaign(workspace.campaign);
    setCampaignState(effectiveCampaignStatus(workspace.campaign) as CampaignState);
    setTargets(nextTargets);
    setCriteria(nextCriteria);
    setAnswers(defaults);
    setChanged(new Set(workspace.draft?.touchedScoreKeys ?? []));
    setBallotSubmitted(workspace.draft?.state === "submitted");
    setSaveState(workspace.draft ? "saved" : "idle");
    setActiveIndex((index) => Math.min(index, Math.max(0, nextTargets.length - 1)));
  }, []);

  const refreshAdminData = useCallback(async (adminOverride = adminClaim) => {
    if (!live || !campaignId || !adminOverride) return;
    try {
      const [nextJoinCodes, nextCommittees, nextResults] = await Promise.all([
        listJoinCodes(),
        listCommittees(),
        getCampaignResults(campaignId),
      ]);
      setJoinCodes(nextJoinCodes);
      setCommittees(nextCommittees);
      setResults(nextResults as LiveResults);
      const groupId = nextJoinCodes.find((code) => code.active)?.committeeId
        ?? nextJoinCodes[0]?.committeeId;
      if (groupId) {
        try {
          setGroupMembers(await listGroupMembers(groupId));
        } catch {
          setGroupMembers([]);
        }
      }
    } catch (error) {
      setLiveError(error instanceof Error ? error.message : "Admin campaign data could not be loaded.");
    }
  }, [adminClaim, campaignId, live]);

  const refreshWorkspace = useCallback(async (adminOverride = adminClaim): Promise<LiveWorkspace | null> => {
    if (!live || !campaignId) return null;
    try {
      let workspace = await loadCampaignWorkspace(campaignId) as LiveWorkspace;
      const expectedCellCount = workspace.targets.length * workspace.criteria.length;
      const savedCellCount = workspace.draft
        ? workspace.targets.reduce((total, target) => total + workspace.criteria.filter((criterion) =>
          Number.isInteger(workspace.draft?.answers?.[target.id]?.[criterion.id]) &&
          Number(workspace.draft?.answers?.[target.id]?.[criterion.id]) >= 1 &&
          Number(workspace.draft?.answers?.[target.id]?.[criterion.id]) <= 10,
        ).length, 0)
        : 0;
      if (!adminOverride && effectiveCampaignStatus(workspace.campaign) === "open" &&
          (!workspace.draft || (workspace.draft.state === "draft" && savedCellCount !== expectedCellCount))) {
        setSaveState("saving");
        const repairedAnswers = createDefaultBallotAnswers(workspace.targets, workspace.criteria);
        for (const target of workspace.targets) {
          for (const criterion of workspace.criteria) {
            const savedValue = workspace.draft?.answers?.[target.id]?.[criterion.id];
            if (typeof savedValue === "number" && Number.isInteger(savedValue) && savedValue >= 1 && savedValue <= 10) {
              repairedAnswers[target.id][criterion.id] = savedValue;
            }
          }
        }
        await saveCampaignDraft({
          campaignId,
          targets: workspace.targets,
          criteria: workspace.criteria,
          answers: repairedAnswers,
          rubricVersion: workspace.campaign.rubricVersion,
          touchedScoreKeys: workspace.draft?.touchedScoreKeys ?? [],
        });
        workspace = await loadCampaignWorkspace(campaignId) as LiveWorkspace;
      }
      applyWorkspace(workspace);
      if (!adminOverride) {
        try {
          setGroupMembers(await listMyGroupMembers());
        } catch {
          setGroupMembers([]);
        }
      }
      setLiveError("");
      await refreshAdminData(adminOverride);
      return workspace;
    } catch (error) {
      setLiveError(error instanceof Error ? error.message : "The live campaign could not be loaded.");
      return null;
    }
  }, [adminClaim, applyWorkspace, campaignId, live, refreshAdminData]);

  useEffect(() => {
    if (!live || !campaignId) return;
    let unsubscribe: (() => void) | undefined;
    try {
      unsubscribe = observeAuth(async (user) => {
        if (!user) {
          setAuthUser(null);
          setAdminClaim(false);
          setCampaign(null);
          setBallotSubmitted(false);
          setMode("auth");
          return;
        }
        setAuthUser({ uid: user.uid, displayName: user.displayName, email: user.email });
        try {
          const admin = await isAdminClaim(user, true);
          setAdminClaim(admin);
          const profile = await getCurrentMemberProfile();
          if (profile) {
            setCommitteeId(profile.committeeId);
            setAuthMode("access");
          } else if (!admin) {
            setAuthMode("onboarding");
            setAuthForm((form) => ({ ...form, fullName: user.displayName ?? form.fullName }));
            setMode("auth");
            return;
          }
          const workspace = await refreshWorkspace(admin);
          setMode(admin ? "admin" : workspace?.draft?.state === "submitted" ? "submitted" : "voter");
        } catch (error) {
          setAdminClaim(false);
          setLiveError(error instanceof Error ? error.message : "Member profile or campaign data could not be loaded.");
          setMode("auth");
        }
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Firebase configuration could not be loaded.";
      if (typeof window !== "undefined") window.setTimeout(() => setLiveError(message), 0);
    }
    return () => unsubscribe?.();
  }, [campaignId, live, refreshWorkspace]);

  useEffect(() => {
    if (!live || !campaign) return;
    const timer = window.setInterval(() => setClockTick((tick) => tick + 1), 30_000);
    return () => window.clearInterval(timer);
  }, [campaign, live]);

  const persistDraft = useCallback(async (nextAnswers: BallotAnswers, touched: Set<string>) => {
    if (!live) {
      setSaveState("idle");
      return;
    }
    if (!authUser || !campaign || !campaignId) {
      setSaveState("error");
      setLiveError("Continue with Google and load a live campaign before saving a draft.");
      return;
    }
    setSaveState("saving");
    const queuedWrite = draftWriteQueue.current
      .catch(() => undefined)
      .then(() => saveCampaignDraft({ campaignId, targets, criteria, answers: nextAnswers, rubricVersion: campaign.rubricVersion, touchedScoreKeys: [...touched] }));
    draftWriteQueue.current = queuedWrite;
    try {
      await queuedWrite;
      if (draftWriteQueue.current === queuedWrite) setSaveState("saved");
      setLiveError("");
    } catch (error) {
      if (draftWriteQueue.current === queuedWrite) setSaveState("error");
      setLiveError(error instanceof Error ? error.message : "The draft could not be saved. Try again.");
    }
  }, [authUser, campaign, campaignId, criteria, live, targets]);

  const updateScore = useCallback((targetId: string, criterionId: string, score: number) => {
    const safeScore = Math.max(1, Math.min(10, Math.round(score)));
    const nextAnswers = cloneAnswers(answers);
    nextAnswers[targetId] = { ...(nextAnswers[targetId] ?? {}), [criterionId]: safeScore };
    const nextChanged = new Set(changed);
    nextChanged.add(scoreKey(targetId, criterionId));
    setAnswers(nextAnswers);
    setChanged(nextChanged);
    void persistDraft(nextAnswers, nextChanged);
  }, [answers, changed, persistDraft]);

  const handleAuthSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setAuthError("");
    if (!live) {
      setMode("voter");
      setPreviewRole("voter");
      setLiveError("Demo access only — no account was created and no data is saved.");
      return;
    }
    if (!campaignId) {
      setAuthError(liveConfigurationError);
      return;
    }
    setAuthBusy(true);
    try {
      if (authMode === "onboarding") {
        await completeMemberOnboarding({ fullName: authForm.fullName, email: authUser?.email ?? "", joinCode: authForm.joinCode });
      }
      const signedInProfile = await getCurrentMemberProfile();
      const signedInAdmin = await isAdminClaim();
      setAdminClaim(signedInAdmin);
      if (!signedInProfile && !signedInAdmin) {
        setAuthMode("onboarding");
        setAuthForm((form) => ({ ...form, fullName: form.fullName || "" }));
        setMode("auth");
        return;
      }
      if (signedInProfile) setCommitteeId(signedInProfile.committeeId);
      const workspace = await refreshWorkspace(signedInAdmin);
      setMode(signedInAdmin ? "admin" : workspace?.draft?.state === "submitted" ? "submitted" : "voter");
    } catch (error) {
      setAuthError(safeAuthError(error));
    } finally {
      setAuthBusy(false);
    }
  };

  const handleGoogle = async () => {
    setAuthError("");
    if (!live) {
      setMode("voter");
      setPreviewRole("voter");
      setLiveError("Demo Google access only — no account or profile was created and no data is saved.");
      return;
    }
    if (!campaignId) {
      setAuthError(liveConfigurationError);
      return;
    }
    setAuthBusy(true);
    try {
      const user = await signInWithGoogle();
      if (!user) return;
      setAuthUser({ uid: user.uid, displayName: user.displayName, email: user.email });
      const profile = await getCurrentMemberProfile();
      const admin = await isAdminClaim(user, true);
      setAdminClaim(admin);
      if (!profile && !admin) {
        setAuthMode("onboarding");
        setAuthForm((form) => ({ ...form, fullName: user.displayName ?? "" }));
        setMode("auth");
      } else {
        if (profile) setCommitteeId(profile.committeeId);
        const workspace = await refreshWorkspace(admin);
        setMode(admin ? "admin" : workspace?.draft?.state === "submitted" ? "submitted" : "voter");
      }
    } catch (error) {
      setAuthError(safeAuthError(error));
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOut = async () => {
    if (!live) {
      setAuthUser(null);
      setMode("auth");
      return;
    }
    try {
      await signOutCurrentUser();
      setAuthUser(null);
      setAdminClaim(false);
      setBallotSubmitted(false);
      setMode("auth");
    } catch (error) {
      setLiveError(error instanceof Error ? error.message : "Sign out failed.");
    }
  };

  const handleSubmit = async () => {
    setSubmitError("");
    if (!acknowledged) return;
    setSubmitting(true);
    try {
      const completeAnswers = createDefaultBallotAnswers(targets, criteria);
      for (const target of targets) {
        for (const criterion of criteria) completeAnswers[target.id][criterion.id] = answers[target.id]?.[criterion.id] ?? 10;
      }
      setAnswers(completeAnswers);
      if (live) {
        if (!authUser || !campaign || !campaignId) throw new Error("Continue with Google and load the live campaign before submitting.");
        const effectiveStatus = effectiveCampaignStatus(campaign);
        if (effectiveStatus !== "open") throw new Error(`This campaign is ${effectiveStatus}; scoring and submission are unavailable.`);
        setSaveState("saving");
        await submitCampaignBallot({ campaignId, targets, criteria, answers: completeAnswers, rubricVersion: campaign.rubricVersion, touchedScoreKeys: [...changed], committeeId });
        setSaveState("saved");
        setBallotSubmitted(true);
      }
      setMode("submitted");
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : "Your ballot could not be submitted. Review and try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const copyJoinCode = async () => {
    const activeCode = joinCodes.find((code) => code.active) ?? joinCodes[0];
    if (!activeCode) {
      setCopyNotice("No join code is configured.");
      return;
    }
    try {
      if (!navigator.clipboard) throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(activeCode.id);
      setCopyNotice("Join code copied");
    } catch {
      setCopyNotice(`Code: ${activeCode.id}`);
    }
  };

  const onAdminStateChange = async (nextState: Extract<CampaignState, "open" | "paused" | "closed">) => {
    if (!live) {
      setCampaignState(nextState);
      return;
    }
    if (!campaignId) {
      setLiveError(liveConfigurationError);
      return;
    }
    try {
      await updateCampaignState(campaignId, nextState);
      setCampaignState(nextState);
      await refreshWorkspace(adminClaim);
    } catch (error) {
      setLiveError(error instanceof Error ? error.message : "Campaign state could not be updated.");
    }
  };

  const activeTarget = targets[activeIndex] ?? targets[0];
  const canAdmin = !live || adminClaim;
  const effectiveState = campaign ? effectiveCampaignStatus(campaign) as CampaignState : campaignState;
  useEffect(() => {
    const previous = previousEffectiveState.current;
    previousEffectiveState.current = effectiveState;
    if (live && campaign && !adminClaim && effectiveState === "open" && previous !== "open") {
      void refreshWorkspace(false);
    }
  }, [adminClaim, campaign, effectiveState, live, refreshWorkspace]);
  const scoringDisabled = live && (!campaign || effectiveState !== "open" || ballotSubmitted);
  const visibleMode: AppMode = live && (!authUser || !campaign) && mode !== "auth" ? "auth" : live && mode === "admin" && !canAdmin ? "auth" : mode;
  const openPicker = (criterion: RubricCriterion, trigger: HTMLButtonElement) => {
    if (scoringDisabled || !activeTarget) return;
    pickerTriggerRef.current = trigger;
    setPicker({ targetId: activeTarget.id, criterion });
  };
  const closePicker = () => {
    setPicker(null);
    if (typeof window !== "undefined") window.requestAnimationFrame(() => pickerTriggerRef.current?.focus());
  };
  const goToTarget = (index: number) => setActiveIndex(Math.max(0, Math.min(Math.max(0, targets.length - 1), index)));
  const campaignTitle = campaign?.title ?? (live ? "Live campaign" : "ICpEP group evaluation");
  const statusText = ballotSubmitted ? "submitted" : effectiveState === "open" ? "open" : effectiveState === "paused" ? "paused" : effectiveState === "closed" ? "closed" : effectiveState === "scheduled" ? "scheduled" : effectiveState === "archived" ? "archived" : "draft";

  const modeView = visibleMode === "auth" ? (
    <AuthPanel authMode={authMode} form={authForm} setForm={setAuthForm} onGoogle={handleGoogle} onSubmit={handleAuthSubmit} onSignOut={handleSignOut} busy={authBusy} authError={authError || liveError} live={live} authUser={authUser} />
  ) : visibleMode === "admin" ? (
    <AdminConsole campaign={campaign} campaignState={effectiveState} targets={targets} groupMembers={groupMembers} criteria={criteria} committees={committees} joinCodes={joinCodes} results={results} joinCodeVisible={joinCodeVisible} setJoinCodeVisible={setJoinCodeVisible} copyJoinCode={copyJoinCode} copyNotice={copyNotice} liveError={liveError} live={live} canAdmin={canAdmin} onStateChange={onAdminStateChange} onLiveLimitation={() => setLiveError("Admin access requires a trusted Firebase admin claim.")} />
  ) : visibleMode === "review" ? (
    <ReviewView targets={targets} criteria={criteria} answers={answers} changed={changed} acknowledged={acknowledged} setAcknowledged={setAcknowledged} onBack={() => setMode("voter")} onSubmit={handleSubmit} submitting={submitting} error={submitError} />
  ) : visibleMode === "submitted" ? (
    <SubmittedView campaign={campaign} live={live} onRestart={() => { setAcknowledged(false); if (live) void handleSignOut(); else setMode("voter"); }} />
  ) : (
    <>
      <section className="campaign-intro" aria-labelledby="campaign-heading"><div><span className="section-meta">{campaign ? `${campaign.rubricVersion} · confidential peer review` : "2026 · confidential peer review"}</span><h1 id="campaign-heading">{campaignTitle}</h1><p>{campaign?.description ?? "Score each person in your shared group roster against the same criteria. Work member by member; your draft stays private until you submit."}</p></div><div className="campaign-meta"><span className="campaign-open"><StatusDot status={effectiveState === "open" ? "live" : "changed"} />Campaign {statusText}</span><span>Window · {formatTimestamp(campaign?.startsAt)} → {formatTimestamp(campaign?.endsAt)}</span><span>{committeeId ? `Group · ${committeeId}` : "Group · not assigned"}</span></div></section>
      {!live ? <DemoNotice>Demo workspace — these people, scores, counts, and controls are illustrative. Firebase is not configured, so nothing is persisted.</DemoNotice> : liveError ? <p className="live-error" role="alert">{liveError}</p> : scoringDisabled ? <p className="live-limitation" role="status">This campaign is {statusText}. Scores and submissions are unavailable until a facilitator opens it.</p> : null}
      {!live || !campaign || effectiveState === "draft" || effectiveState === "scheduled" ? <GroupRosterPreview members={groupMembers} frozen={Boolean(campaign?.rosterFrozenAt)} /> : null}
      {activeTarget && targets.length ? <><MemberRail targets={targets} activeIndex={activeIndex} answers={answers} changed={changed} onSelect={(index) => { setActiveIndex(index); setMode("voter"); }} /><Workbook target={activeTarget} criteria={criteria} targetIndex={activeIndex} totalTargets={targets.length} answers={answers} changed={changed} saveState={saveState} scoringDisabled={scoringDisabled} disabledMessage={`Campaign is ${statusText}.`} onOpenPicker={openPicker} onPrevious={() => goToTarget(activeIndex - 1)} onNext={() => goToTarget(activeIndex + 1)} onReview={() => setMode("review")} onSwipe={(delta) => goToTarget(activeIndex + (delta < 0 ? 1 : -1))} /></> : !groupMembers.length ? <RosterEmptyState /> : null}
    </>
  );

  return (
    <div className="app-frame">
      <AppHeader mode={visibleMode} setMode={setMode} demo={!live} previewRole={previewRole} setPreviewRole={setPreviewRole} authUser={authUser} onSignOut={handleSignOut} canAdmin={canAdmin} onAdminDenied={() => { setAuthError("Admin access requires a trusted Firebase admin claim. Contact a provisioned facilitator, then sign back in."); setMode("auth"); }} />
      <main id="main-content" className="app-main">{modeView}</main>
      <footer className="app-footer"><span>ICpEP Member Evaluation</span><span>Private by design · Demo data is clearly labelled</span><button type="button" className="footer-link" onClick={() => setMode("auth")}>{authUser ? "Account" : "Access"}</button></footer>
      {picker ? <ScorePicker criterion={picker.criterion} value={answers[picker.targetId]?.[picker.criterion.id] ?? 10} onCancel={closePicker} onSet={(score) => { updateScore(picker.targetId, picker.criterion.id, score); closePicker(); }} /> : null}
      <div className="sr-only" aria-label="Preview state summary">Access starts with Google. New members then provide a display name and group code; everyone using a code joins one roster. Admin console includes Open campaign, Pause campaign, Close campaign controls, group code, frozen roster, criteria list, and privacy threshold k&lt;5.</div>
    </div>
  );
}
