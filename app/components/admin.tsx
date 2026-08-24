"use client";

import { Fragment, useRef, useState, type FormEvent } from "react";
import { Icon } from "./icons";
import { AddPlaceholderForm, InlineRename, ParticipationSummary, positionLabel, RedoReasonDialog, RosterConfirmationDialog, rosterParticipationChip, statusChip, targetTitle } from "./evaluate";
import { csvFilename, downloadCsv, toCsv, type CsvValue } from "../../lib/csv";
import { isJoinCodeUsable } from "../../lib/evaluation";
import { useModalDialog } from "./use-modal-dialog";
import { rowAtPoint, useEdgeAutoScroll } from "./use-edge-autoscroll";
import { buildGroupInviteUrl } from "../../lib/invites";
import type {
  AdminUserRecord,
  CampaignParticipant,
  CampaignRecord,
  CampaignStatus,
  CampaignTarget,
  CommitteeMemberWithId,
  CommitteeRecord,
  CriterionAggregate,
  EventRecord,
  EventResults,
  GlobalTargetWithId,
  JoinCodeRecord,
  MemberEvaluationHistoryEntry,
  RedoOverview,
  RedoRequestRecord,
  RubricCriterion,
  SupersededRun,
} from "../../lib/types";

/** One superseded run, loaded so its numbers can be read back. */
export interface RunView {
  campaignId: string;
  title: string;
  groupName: string;
  runVersion: number;
  targets: readonly CampaignTarget[];
  criteria: readonly RubricCriterion[];
  results: AdminResults;
}

export interface AdminResults {
  eligibleCount: number | null;
  startedCount: number | null;
  submittedCount: number | null;
  completionRate: number | null;
  populationSuppressed?: boolean;
  aggregates: CriterionAggregate[];
  /** Participation only: how many have answered, never who or what. */
  progress?: { eligible: number; started: number; submitted: number };
}

/**
 * Which of the three states an officer's account link is in.
 *
 * Separating "pending" from "not linked" is the whole point: the two look
 * identical on a roster -- the officer appears as their own row rather than
 * merged with their member row -- but one is waiting for a person and the
 * other is waiting for an administrator.
 */
function officerLinkState(person: GlobalTargetWithId): { label: string; className: string } {
  if (person.linkedUid) return { label: "Linked", className: "chip chip--ok" };
  if (person.linkedEmail) return { label: "Pending sign-in", className: "chip chip--warn" };
  return { label: "Not linked", className: "chip" };
}

/**
 * Attach a Google account to a club-wide person, or move the link elsewhere.
 *
 * The list is restricted to officer records so the choice is always "which
 * seat does this person hold", never "invent a new officer from a member".
 */
function LinkOfficerDialog({
  user,
  globalTargets,
  busy,
  onCancel,
  onLink,
}: {
  user: AdminUserRecord;
  globalTargets: readonly GlobalTargetWithId[];
  busy: boolean;
  onCancel: () => void;
  onLink: (targetId: string | null) => void;
}) {
  const [choice, setChoice] = useState(user.globalTargetId ?? "");
  const dialogRef = useModalDialog<HTMLDivElement>({ onClose: onCancel, busy });
  const taken = new Set(globalTargets
    .filter((person) => person.linkedUid && person.linkedUid !== user.uid)
    .map((person) => person.id));

  return (
    <div className="dialog-backdrop dialog-backdrop--workspace" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget && !busy) onCancel();
    }}>
      <div ref={dialogRef} tabIndex={-1} className="dialog" role="dialog" aria-modal="true" aria-labelledby="link-officer-title">
        <div className="dialog-head">
          <div>
            <h2 id="link-officer-title">Link a club-wide person</h2>
            <p>{user.displayName} · {user.email}</p>
          </div>
        </div>
        <div className="dialog-body">
          <label className="field">
            <span>Club-wide person</span>
            <select className="select" value={choice} disabled={busy} onChange={(event) => setChoice(event.target.value)}>
              <option value="">Not linked</option>
              {globalTargets.map((person) => (
                <option key={person.id} value={person.id} disabled={taken.has(person.id)}>
                  {person.displayName}{person.title ? ` · ${person.title}` : ""}{taken.has(person.id) ? " (already linked)" : ""}
                </option>
              ))}
            </select>
          </label>
          <p className="notice notice--info">
            Linking merges this person into one roster row instead of two the next time a group opens.
            Evaluations that are already frozen keep the roster they opened with.
          </p>
        </div>
        <div className="dialog-foot">
          <button className="btn" type="button" onClick={onCancel} disabled={busy}>Cancel</button>
          <button
            className="btn btn--primary"
            type="button"
            disabled={busy || choice === (user.globalTargetId ?? "")}
            onClick={() => onLink(choice || null)}
          >
            {busy ? "Saving…" : choice ? "Link account" : "Remove link"}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * The Google account behind a club-wide officer, in whichever of its three
 * states it is in.
 *
 * The address is accepted before that person has ever opened the app, which is
 * the point: officers are configured ahead of an evaluation, and waiting for
 * each of them to sign in first was the thing that made this look broken. An
 * address with no account yet is held as pending and resolves itself the first
 * time that Google account arrives.
 */
/** Chosen in the select when the account has not signed in yet. */
const LINK_BY_ADDRESS = "__address__";

function OfficerLinkDialog({
  person,
  users,
  taken,
  busy,
  onCancel,
  onSave,
  onUnlink,
}: {
  person: GlobalTargetWithId;
  /** Accounts the directory knows about, to pick from. */
  users: readonly AdminUserRecord[];
  /** Addresses already spoken for by another officer record. */
  taken: ReadonlySet<string>;
  busy: boolean;
  onCancel: () => void;
  onSave: (email: string) => void;
  onUnlink: () => void;
}) {
  const current = (person.linkedEmail ?? "").toLowerCase();
  // Somebody pre-linked to an address that has not signed in is not in the
  // directory, so the select opens on the manual field holding their address
  // rather than on a list that cannot contain them.
  const known = users.some((user) => user.email.toLowerCase() === current);
  const [choice, setChoice] = useState(current && !known ? LINK_BY_ADDRESS : current);
  const [email, setEmail] = useState(current && !known ? person.linkedEmail ?? "" : "");
  const emailRef = useRef<HTMLInputElement>(null);
  const dialogRef = useModalDialog<HTMLDivElement>({
    onClose: onCancel,
    busy,
    // Only when the manual field is the thing being asked for; otherwise the
    // select is the first control and keeps focus itself.
    ...(choice === LINK_BY_ADDRESS ? { initialFocus: emailRef } : {}),
  });
  const state = officerLinkState(person);
  const trimmed = (choice === LINK_BY_ADDRESS ? email : choice).trim().toLowerCase();
  const changed = trimmed !== current;

  return (
    <div className="dialog-backdrop dialog-backdrop--workspace" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget && !busy) onCancel();
    }}>
      <div ref={dialogRef} tabIndex={-1} className="dialog" role="dialog" aria-modal="true" aria-labelledby="officer-link-title">
        <form onSubmit={(event) => { event.preventDefault(); if (trimmed && changed) onSave(trimmed); }}>
          <div className="dialog-head">
            <div>
              <h2 id="officer-link-title">Google account</h2>
              <p>{person.displayName}{person.title ? ` · ${person.title}` : ""}</p>
            </div>
            <span className={state.className}>{state.label}</span>
          </div>
          <div className="dialog-body">
            {/* Typing an address somebody has already given you is a spelling
                test with a silent failure: a typo is indistinguishable from an
                account that simply has not signed in, and both sit as
                "pending" until somebody works out which. Pick from the
                accounts the app already knows; type only for the person who
                genuinely is not here yet. */}
            <label className="field">
              <span>Who is this?</span>
              <select
                className="select"
                value={choice}
                disabled={busy}
                onChange={(event) => setChoice(event.target.value)}
              >
                <option value="">Nobody yet</option>
                {users.map((user) => {
                  const address = user.email.toLowerCase();
                  const spoken = taken.has(address) && address !== current;
                  return (
                    <option key={user.uid} value={address} disabled={spoken}>
                      {user.displayName} · {user.email}{spoken ? " (already linked)" : ""}
                    </option>
                  );
                })}
                <option value={LINK_BY_ADDRESS}>Someone who hasn&apos;t signed in yet…</option>
              </select>
            </label>
            {choice === LINK_BY_ADDRESS ? (
              <label className="field">
                <span>Their Google address</span>
                <input
                  ref={emailRef}
                  className="input"
                  type="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="officer@gmail.com"
                  maxLength={254}
                />
                <small>
                  Held as pending, and links itself the first time that account opens the app.
                </small>
              </label>
            ) : null}
            {/* The rule that makes a correct link look like it did nothing. */}
            <p className="notice notice--info">
              A link decides whether this officer and their group-member row merge into one person on
              the sheet. It applies at the next roster freeze. Evaluations already open keep the
              roster they opened with, and Run it again is how a frozen one is corrected.
            </p>
          </div>
          <div className="dialog-foot dialog-foot--split">
            {person.linkedEmail || person.linkedUid ? (
              <button className="btn btn--danger btn--sm" type="button" disabled={busy} onClick={onUnlink}>
                Remove link
              </button>
            ) : <span />}
            <span className="page-actions">
              <button className="btn" type="button" onClick={onCancel} disabled={busy}>Cancel</button>
              <button className="btn btn--primary" type="submit" disabled={busy || !trimmed || !changed}>
                {busy ? "Saving…" : "Save"}
              </button>
            </span>
          </div>
        </form>
      </div>
    </div>
  );
}

/**
 * One person, and everything an administrator can do about them.
 *
 * The directory row used to carry the actions itself, which meant one button
 * per group they belonged to. Somebody in seven groups got four full-width
 * red "Remove from ..." buttons wrapping over three lines, and the row for a
 * person in one group looked nothing like the row for a person in seven. The
 * row is now a row -- who they are, where they are, what they hold -- and the
 * acting happens here, where a long list of groups is a list rather than a
 * pile of buttons.
 *
 * Removing is grouped with restoring on purpose. They are the same decision
 * seen from two sides, and splitting them across two screens meant undoing
 * something you had just done was a navigation problem.
 */
function PersonDialog({
  user,
  degraded,
  isSelf,
  busy,
  onClose,
  onSetAdmin,
  onSetMembership,
  onLinkOfficer,
}: {
  user: AdminUserRecord;
  degraded: boolean;
  isSelf: boolean;
  busy: boolean;
  onClose: () => void;
  onSetAdmin: (admin: boolean) => void;
  onSetMembership: (groupId: string, groupName: string, active: boolean, leader: boolean) => void;
  onLinkOfficer: () => void;
}) {
  const dialogRef = useModalDialog<HTMLDivElement>({ onClose, busy });
  /** Why this account's access cannot be changed, or null when it can. */
  const accessBlocked = isSelf
    ? "You cannot change your own access."
    : degraded
      ? "Sign-in details are unavailable."
      : !user.signedInEver
        ? "They have not signed in yet."
        : null;

  return (
    <div className="dialog-backdrop dialog-backdrop--workspace" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget && !busy) onClose();
    }}>
      <div ref={dialogRef} tabIndex={-1} className="dialog dialog--wide" role="dialog" aria-modal="true" aria-labelledby="person-title">
        <div className="dialog-head">
          <div>
            <h2 id="person-title">{user.displayName}</h2>
            <p>{user.email}</p>
          </div>
          <button className="btn btn--ghost btn--sm" type="button" onClick={onClose} disabled={busy}>
            <Icon name="close" size={16} />
            <span className="sr-only">Close</span>
          </button>
        </div>

        <div className="dialog-body">
          <div className="dialog-section">
            <h3>Access</h3>
            <span className="user-groups">
              {user.admin ? <span className="chip chip--accent">Administrator</span> : null}
              {user.globalTargetId ? <span className="chip chip--ok">{user.globalTargetTitle ?? "Club-wide"}</span> : null}
              {!user.signedInEver && !degraded ? <span className="chip chip--warn">No account</span> : null}
              {user.signedInEver && !user.onboarded ? <span className="chip chip--warn">Signed in, never joined</span> : null}
              {!user.admin && !user.globalTargetId ? <span className="chip">Member</span> : null}
            </span>
            <span className="page-actions">
              {/* A disabled control that does not say why is a dead end. Each
                  reason is a different thing to do about it: wait, ask
                  somebody else, get them to sign in, or fix the service
                  account. */}
              <button
                className="btn btn--sm"
                type="button"
                disabled={busy || Boolean(accessBlocked)}
                title={accessBlocked ?? undefined}
                onClick={() => onSetAdmin(!user.admin)}
              >
                {user.admin ? "Revoke admin" : "Make admin"}
              </button>
              <button className="btn btn--sm" type="button" disabled={busy} onClick={onLinkOfficer}>
                <Icon name="link" size={14} />
                {user.globalTargetId ? "Change club-wide link" : "Link a club-wide person"}
              </button>
            </span>
            {accessBlocked ? <p className="caption">{accessBlocked}</p> : null}
            <p className="caption">
              Granting or revoking admin signs the person out; the change applies at their next sign-in.
            </p>
          </div>

          <div className="dialog-section">
            <h3>Groups</h3>
            {user.groups.length === 0 ? (
              <p className="notice notice--info" role="status">
                They do not belong to any group yet.
              </p>
            ) : (
              <div className="dialog-scroll">
                <div className="roster">
                  {user.groups.map((group) => (
                    <div className="roster-row" key={group.groupId}>
                      <strong>{group.groupName}</strong>
                      {group.role === "leader" ? <span className="chip chip--accent">Leads</span> : null}
                      {group.active
                        ? <span className="chip">{positionLabel(group.position)}</span>
                        : <span className="chip chip--warn">Removed</span>}
                      <span className="user-actions">
                        {group.active ? (
                          <button
                            className="btn btn--danger btn--sm"
                            type="button"
                            disabled={busy}
                            onClick={() => onSetMembership(group.groupId, group.groupName, false, group.role === "leader")}
                          >
                            Remove
                          </button>
                        ) : (
                          <button
                            className="btn btn--sm"
                            type="button"
                            disabled={busy}
                            onClick={() => onSetMembership(group.groupId, group.groupName, true, false)}
                          >
                            Restore
                          </button>
                        )}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
            <p className="caption">
              Removing somebody mid-evaluation stops them submitting, but leaves them on the list that was
              frozen when it opened, because that is what everybody else is already scoring.
            </p>
          </div>
        </div>

        <div className="dialog-foot">
          <button className="btn" type="button" onClick={onClose} disabled={busy}>Done</button>
        </div>
      </div>
    </div>
  );
}

/**
 * Every account that has signed in, with the groups it belongs to.
 *
 * There is no participation column here on purpose: this screen answers "who
 * is in the system and what can they do", never "what did this person do in an
 * evaluation". Scores stay aggregate and unattributable.
 */
function PeopleDirectory({
  users,
  truncated,
  degraded,
  errorCode,
  busy,
  onManage,
  onLink,
}: {
  users: readonly AdminUserRecord[];
  truncated: boolean;
  degraded: boolean;
  errorCode: string;
  busy: boolean;
  onManage: (user: AdminUserRecord) => void;
  onLink: (user: AdminUserRecord) => void;
}) {
  const [search, setSearch] = useState("");
  const needle = search.trim().toLowerCase();

  const shown = needle
    ? users.filter((user) => user.displayName.toLowerCase().includes(needle) ||
        user.email.toLowerCase().includes(needle) ||
        user.groups.some((group) => group.active && group.groupName.toLowerCase().includes(needle)))
    : users;

  return (
    <div className="panel">
      <div className="panel-head">
        <div>
          <h2>People</h2>
          <p>Everyone who has signed in. Scores are never shown per person.</p>
        </div>
        <span className="chip">{users.length}</span>
      </div>
      {degraded ? (
        <p className="notice notice--info" style={{ margin: 16 }} role="status">
          Sign-in details are unavailable, so accounts that have not joined a group are missing and
          admin access cannot be changed here. Grant this deployment&apos;s service account the
          Firebase Authentication Admin role.{errorCode ? ` (${errorCode})` : ""}
        </p>
      ) : null}
      <div className="panel-body panel-body--rule-below">
        <label className="field">
          <span className="sr-only">Search people</span>
          <input
            className="input"
            type="search"
            value={search}
            placeholder="Search by name, email, or group"
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
      </div>
      {shown.length === 0 ? (
        <div className="empty">
          <h2>{users.length === 0 ? "Nobody has signed in yet" : "No matches"}</h2>
          <p>{users.length === 0 ? "Accounts appear here after the first Google sign-in." : "Try a different name or group."}</p>
        </div>
      ) : (
        <div className="panel-scroll">
        <table className="table table--stack">
          <thead>
            <tr>
              <th scope="col">Person</th>
              <th scope="col">Groups</th>
              <th scope="col">Access</th>
              <th scope="col"><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            {shown.map((user) => {
              const activeGroups = user.groups.filter((group) => group.active);
              return <tr key={user.uid}>
                <th scope="row">
                  <span className="user-cell">
                    <strong>{user.displayName}</strong>
                    <span>{user.email}</span>
                  </span>
                </th>
                <td>
                  {activeGroups.length === 0 ? (
                    <span className="chip">No active groups</span>
                  ) : (
                    <span className="user-groups">
                      {activeGroups.map((group) => (
                        <span className="chip" key={group.groupId}>
                          {group.groupName}
                          {group.role === "leader" ? " · leads" : ""}
                        </span>
                      ))}
                    </span>
                  )}
                </td>
                <td>
                  <span className="user-groups">
                    {user.admin ? <span className="chip chip--accent">Admin</span> : null}
                    {user.globalTargetId ? (
                      <span className="chip chip--ok">{user.globalTargetTitle ?? "Club-wide"}</span>
                    ) : null}
                    {!user.signedInEver && !degraded ? <span className="chip chip--warn">No account</span> : null}
                    {user.signedInEver && !user.onboarded ? <span className="chip chip--warn">Not joined</span> : null}
                    {!user.admin && !user.globalTargetId && user.signedInEver && !degraded ? <span className="chip">Member</span> : null}
                  </span>
                </td>
                <td className="num">
                  <span className="user-actions">
                    {/* Linking is the one thing done often enough to earn a
                        place on the row rather than a dialog to open first. */}
                    <button className="btn btn--sm" type="button" disabled={busy} onClick={() => onLink(user)}>
                      <Icon name="link" size={14} />
                      {user.globalTargetId ? "Change link" : "Link"}
                    </button>
                    <button className="btn btn--sm" type="button" disabled={busy} onClick={() => onManage(user)}>
                      <Icon name="settings" size={14} />
                      Manage
                    </button>
                  </span>
                </td>
              </tr>;
            })}
          </tbody>
        </table>
        </div>
      )}
      <p className="table-note">
        Granting or revoking admin signs the person out; the change applies at their next sign-in.
        {truncated ? " Only the first 500 accounts are listed." : ""}
      </p>
    </div>
  );
}

/**
 * One control, the same one a leader has. Running an evaluation is one
 * decision made twice -- start it, then end it -- and pause was the least
 * understood of the three by the people who had to use it.
 */
function lifecycleControl(state: CampaignStatus) {
  if (state === "open") {
    return { next: "closed" as const, label: "Close evaluation", note: "Ends it for good. Nobody can submit afterwards." };
  }
  if (state === "paused") {
    return { next: "open" as const, label: "Resume evaluation", note: "Paused. People can score again." };
  }
  return { next: "open" as const, label: "Open evaluation", note: "Locks the roster and lets people score and submit." };
}

/** A quiet disclosure that keeps the result row's geometry unchanged. */
function CriteriaToggle({ open, controls, onToggle }: {
  open: boolean;
  controls: string;
  onToggle: () => void;
}) {
  return (
    <button
      className="criteria-toggle"
      type="button"
      aria-expanded={open}
      aria-controls={controls}
      onClick={onToggle}
    >
      <span>{open ? "Hide criteria" : "View criteria"}</span>
      <Icon name={open ? "arrow-up" : "arrow-down"} size={14} />
    </button>
  );
}

function deadlineMillis(value: unknown): number | null {
  if (value == null) return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? value.getTime() : null;
  if (typeof value === "object" && "toMillis" in value && typeof value.toMillis === "function") {
    return (value as { toMillis: () => number }).toMillis();
  }
  if (typeof value === "object" && "seconds" in value) {
    return Number((value as { seconds: number }).seconds) * 1000;
  }
  const parsed = Date.parse(String(value));
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * The `YYYY-MM-DDTHH:mm` a datetime-local input expects.
 *
 * That input reads and writes the browser's own zone, so the value is built
 * from local parts rather than the Manila string used for display. Building it
 * from the display string would move the deadline by the offset between the
 * two whenever an admin was not in Manila.
 */
function toDeadlineInput(millis: number | null): string {
  if (millis == null) return "";
  const date = new Date(millis);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
    + `T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function formatDeadline(millis: number | null): string {
  if (millis == null) return "";
  const date = new Date(millis);
  return Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleString("en-PH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Manila" });
}

/**
 * What the roster row says about an event's deadline.
 *
 * Worded without tense on purpose. Saying "closed" rather than "closes" would
 * mean reading the clock while rendering, which the server and the browser
 * answer differently; the date itself already tells a reader whether it has
 * passed.
 */
function deadlineNote(event: EventRecord): string {
  const millis = deadlineMillis(event.endsAt);
  if (millis == null) return "No closing date. Each leader closes their own group.";
  return `Closing date: ${formatDeadline(millis)}, for every group.`;
}

/**
 * The closing time every group running this event shares.
 *
 * It sits with the event, not with a group, because that is what makes it one
 * event: a chapter cannot compare groups that were given different amounts of
 * time. A leader can still close their own group early; none can run past
 * this. An event with no deadline set runs until each leader closes it.
 */
function EventDeadline({
  event,
  busy,
  onSetDeadline,
}: {
  event: EventRecord;
  busy: boolean;
  onSetDeadline: (endsAt: Date | null) => void;
}) {
  const current = deadlineMillis(event.endsAt);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [problem, setProblem] = useState("");
  const inputId = `event-deadline-${event.id}`;

  const open = () => {
    setDraft(toDeadlineInput(current));
    setProblem("");
    setEditing(true);
  };

  const submit = (submitEvent: FormEvent<HTMLFormElement>) => {
    submitEvent.preventDefault();
    if (!draft) {
      setProblem("Pick a date and time, or use Remove to take the deadline off.");
      return;
    }
    const picked = new Date(draft);
    if (Number.isNaN(picked.getTime())) {
      setProblem("That date could not be read.");
      return;
    }
    // Caught here as well as on the server so the admin is told which field is
    // wrong instead of being handed a generic rejected request.
    if (picked.getTime() <= Date.now()) {
      setProblem("Pick a time in the future.");
      return;
    }
    onSetDeadline(picked);
    setEditing(false);
  };

  if (!editing) {
    return (
      <button className="btn btn--ghost btn--sm" type="button" onClick={open} disabled={busy}>
        <Icon name="edit" size={14} />
        {current == null ? "Set closing date" : "Change closing date"}
      </button>
    );
  }

  return (
    <form className="rename-form" onSubmit={submit}>
      <label className="sr-only" htmlFor={inputId}>Closing date for {event.title}</label>
      <input
        id={inputId}
        className="input input--compact"
        type="datetime-local"
        value={draft}
        onChange={(changed) => { setDraft(changed.target.value); setProblem(""); }}
        onKeyDown={(pressed) => { if (pressed.key === "Escape") setEditing(false); }}
      />
      <button className="btn btn--sm btn--primary" type="submit" disabled={busy}>Save</button>
      {current == null ? null : (
        <button
          className="btn btn--sm"
          type="button"
          disabled={busy}
          onClick={() => { onSetDeadline(null); setEditing(false); }}
        >
          Remove
        </button>
      )}
      <button className="btn btn--sm btn--ghost" type="button" onClick={() => setEditing(false)}>Cancel</button>
      {problem ? <span className="notice notice--error" role="alert">{problem}</span> : null}
    </form>
  );
}

/**
 * A superseded run's own numbers.
 *
 * This is what makes superseding safe to do: the run that was replaced is
 * still whole, and reading it back is one click from the list of them. An
 * accidental redo costs the time of running the event again, never the
 * answers people already gave.
 */
function RunResultsDialog({
  run,
  busy,
  onClose,
}: {
  run: RunView;
  busy: boolean;
  onClose: () => void;
}) {
  const dialogRef = useModalDialog<HTMLDivElement>({ onClose, busy });
  const criterionLabel = (criterionId: string) =>
    run.criteria.find((item) => item.id === criterionId)?.label ?? criterionId;

  const rows = run.targets.flatMap((target) => {
    const cells = run.results.aggregates.filter((row) => row.targetId === target.id);
    if (cells.length === 0) return [];
    const scored = cells.filter((row) => !row.suppressed && typeof row.mean === "number");
    const suppressed = scored.length !== cells.length;
    return [{
      targetId: target.id,
      displayName: target.displayName,
      n: cells[0]?.n ?? null,
      suppressed,
      mean: suppressed ? null : scored.reduce((sum, row) => sum + (row.mean ?? 0), 0) / scored.length,
    }];
  });

  const exportRun = () => {
    const header = ["Person", "Responses", "Overall average", ...run.criteria.map((item) => item.label)];
    const csvRows: CsvValue[][] = [header];
    for (const row of rows) {
      const byCriterion = new Map(run.results.aggregates
        .filter((item) => item.targetId === row.targetId)
        .map((item) => [item.criterionId, item]));
      csvRows.push([
        row.displayName,
        row.suppressed ? "Hidden" : row.n,
        row.mean == null ? "Hidden" : Number(row.mean.toFixed(2)),
        ...run.criteria.map((item) => {
          const cell = byCriterion.get(item.id);
          if (!cell) return "";
          return cell.suppressed || cell.mean == null ? "Hidden" : Number(cell.mean.toFixed(2));
        }),
      ]);
    }
    downloadCsv(csvFilename(run.groupName, run.title, `run-${run.runVersion}`), toCsv(csvRows));
  };

  return (
    <div className="dialog-backdrop dialog-backdrop--workspace" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget && !busy) onClose();
    }}>
      <div ref={dialogRef} tabIndex={-1} className="dialog dialog--wide" role="dialog" aria-modal="true" aria-labelledby="run-results-title">
        <div className="dialog-head">
          <div>
            <h2 id="run-results-title">{run.groupName} · run {run.runVersion}</h2>
            <p>{run.title}. Replaced, and kept exactly as it was.</p>
          </div>
          <span className="chip chip--warn">Superseded</span>
        </div>
        <div className="dialog-body">
          <div className="dialog-scroll">
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">Can vote</th><th scope="col">Started</th>
                  <th scope="col">Submitted</th><th scope="col">Done</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>{run.results.eligibleCount ?? "—"}</td>
                  <td>{run.results.startedCount ?? "—"}</td>
                  <td>{run.results.submittedCount ?? "—"}</td>
                  <td>{run.results.completionRate == null ? "—" : `${Math.round(run.results.completionRate * 100)}%`}</td>
                </tr>
              </tbody>
            </table>
          </div>
          {rows.length ? (
            <div className="dialog-scroll">
              <table className="table">
                <thead>
                  <tr>
                    <th scope="col">Person</th><th scope="col">Responses</th>
                    <th scope="col">Overall average</th>
                    {run.criteria.map((item) => <th scope="col" key={item.id}>{criterionLabel(item.id)}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => {
                    const byCriterion = new Map(run.results.aggregates
                      .filter((item) => item.targetId === row.targetId)
                      .map((item) => [item.criterionId, item]));
                    return (
                      <tr key={row.targetId}>
                        <th scope="row">{row.displayName}</th>
                        <td>{row.suppressed ? "Hidden" : row.n ?? "—"}</td>
                        <td className="num">{row.mean == null ? "—" : row.mean.toFixed(2)}</td>
                        {run.criteria.map((item) => {
                          const cell = byCriterion.get(item.id);
                          return (
                            <td className="num" key={item.id}>
                              {!cell || cell.suppressed || cell.mean == null ? "—" : cell.mean.toFixed(2)}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : <p className="caption">This run was replaced before anybody scored it.</p>}
        </div>
        <div className="dialog-foot dialog-foot--split">
          {rows.length ? (
            <button className="btn btn--sm" type="button" onClick={exportRun}>
              <Icon name="copy" size={14} />
              Export to spreadsheet
            </button>
          ) : <span />}
          <button className="btn" type="button" onClick={onClose}>Done</button>
        </div>
      </div>
    </div>
  );
}

/**
 * Leaders waiting on an answer about running an event again.
 *
 * It sits at the top of the console when there is anything in it and vanishes
 * when there is not: a group that has already opened cannot fix its own
 * roster, so a leader who asks is blocked until somebody answers, and a panel
 * that is always present is one nobody reads.
 */
function RedoRequestsPanel({
  requests,
  busy,
  onDecide,
}: {
  requests: readonly RedoRequestRecord[];
  busy: boolean;
  onDecide: (requestId: string, decision: "approved" | "declined", groupName: string) => void;
}) {
  const pending = requests.filter((item) => item.status === "pending");
  if (pending.length === 0) return null;

  return (
    <div className="panel">
      <div className="panel-head">
        <div>
          <h2>Redo requests</h2>
          <p>Approving starts the event again for that group with a fresh roster. The run being replaced keeps every answer it was given.</p>
        </div>
        <span className="chip chip--warn">{pending.length} waiting</span>
      </div>
      <div className="roster">
        {pending.map((item) => (
          <div className="roster-row" key={item.id}>
            <span className="user-cell">
              <strong>{item.groupName} · {item.eventTitle}</strong>
              <span>{item.requestedByName}: “{item.reason}”</span>
            </span>
            <span className="user-actions">
              <button
                className="btn btn--sm btn--primary"
                type="button"
                disabled={busy}
                onClick={() => onDecide(item.id, "approved", item.groupName)}
              >
                Approve and redo
              </button>
              <button
                className="btn btn--danger btn--sm"
                type="button"
                disabled={busy}
                onClick={() => onDecide(item.id, "declined", item.groupName)}
              >
                Decline
              </button>
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Everything an administrator can do to one group, in front of the group they
 * picked instead of on a screen below it.
 *
 * The controls are the leader's own — the invite code, who may join, which
 * event, opening and closing, the roster — because an administrator holds the
 * same authority over every group and had almost none of the same buttons.
 * Gathering them is also what makes "Manage" mean anything: it used to select
 * a group and leave the person to go looking for the panels that had appeared
 * somewhere further down the page.
 */
function GroupManagerDialog({
  group,
  campaign,
  campaignState,
  events,
  history,
  onViewRun,
  joinCode,
  joinsOpen,
  members,
  participation,
  targets,
  criteria,
  results,
  activeGlobals,
  busy,
  inviteCopied,
  codeCopied,
  onCopyInvite,
  onCopyCode,
  onRenameGroup,
  onSetVisibility,
  onSetJoinsOpen,
  onSelectEvent,
  onStateChange,
  onAddPlaceholder,
  onRemovePlaceholder,
  onSetLeader,
  onRemoveMember,
  onRedo,
  onClose,
}: {
  group: CommitteeRecord;
  campaign: CampaignRecord | null;
  campaignState: CampaignStatus;
  events: readonly EventRecord[];
  /** Every event this group has run, newest first. */
  history: readonly MemberEvaluationHistoryEntry[];
  onViewRun: (campaignId: string, title: string) => void;
  /** The group's usable code, or its newest one once joining is closed. */
  joinCode: JoinCodeRecord | null;
  joinsOpen: boolean;
  members: readonly CommitteeMemberWithId[];
  /** Who has answered. Participation only -- never a score, never per person
   *  anywhere outside this one group's roster. */
  participation: readonly CampaignParticipant[];
  targets: readonly CampaignTarget[];
  criteria: readonly RubricCriterion[];
  results: AdminResults | null;
  activeGlobals: number;
  busy: boolean;
  inviteCopied: boolean;
  codeCopied: boolean;
  onCopyInvite: () => void;
  onCopyCode: () => void;
  onRenameGroup: (name: string) => void;
  onSetVisibility: (visibility: "public" | "code") => void;
  onSetJoinsOpen: (active: boolean) => void;
  onSelectEvent: (eventId: string) => void;
  onStateChange: (state: "open" | "paused" | "closed", rosterMemberIds?: readonly string[]) => void;
  onAddPlaceholder: (displayName: string) => void;
  onRemovePlaceholder: (memberId: string, displayName: string) => void;
  onSetLeader: (uid: string, displayName: string) => void;
  onRemoveMember: (uid: string, displayName: string, leader: boolean) => void;
  onRedo: (reason: string) => void;
  onClose: () => void;
}) {
  const [redoing, setRedoing] = useState(false);
  const [resultsRun, setResultsRun] = useState("");
  const [eventChoice, setEventChoice] = useState("");
  const [needsEvent, setNeedsEvent] = useState(false);
  const [confirmingRoster, setConfirmingRoster] = useState(false);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
  const dialogRef = useModalDialog<HTMLDivElement>({ onClose, busy });

  const status = statusChip(campaignState);
  const control = lifecycleControl(campaignState);
  const finished = campaignState === "closed" || campaignState === "archived";
  const isPublic = group.visibility === "public";
  const chosenEvent = eventChoice || group.currentEventId || "";
  const frozen = Boolean(campaign?.rosterFrozenAt);
  const leaderOnRoster = members.find((member) => member.uid === group.ownerUid) ?? null;
  const leaderNote = leaderOnRoster
    ? `Led by ${leaderOnRoster.displayName}.`
    : group.ownerUid
      ? "Led by an administrator, who is not on this roster and is never scored by this group."
      : "This group has no leader. Use Make leader on somebody who has joined.";
  const criterionLabel = (criterionId: string) =>
    criteria.find((item) => item.id === criterionId)?.label ?? criterionId;
  const toggleExpanded = (id: string) => setExpanded((current) => {
    const next = new Set(current);
    if (!next.delete(id)) next.add(id);
    return next;
  });

  /**
   * One number per person, with the criteria behind it available on demand.
   *
   * Every submitted ballot answers every criterion, so the criterion means
   * share a denominator and averaging them is the mean of all their scores.
   * One suppressed criterion suppresses the person: a partial average is a
   * different number wearing the same label.
   */
  const overallByTarget = targets.flatMap((target) => {
    const rows = results?.aggregates.filter((row) => row.targetId === target.id) ?? [];
    if (rows.length === 0) return [];
    const scored = rows.filter((row) => !row.suppressed && typeof row.mean === "number");
    const suppressed = scored.length !== rows.length;
    return [{
      targetId: target.id,
      displayName: target.displayName,
      n: rows[0]?.n ?? null,
      suppressed,
      mean: suppressed ? null : scored.reduce((sum, row) => sum + (row.mean ?? 0), 0) / scored.length,
    }];
  });

  /**
   * The group's people down the rows, their overall average first, then one
   * column per criterion. A spreadsheet is where the breakdown belongs, so the
   * export carries everything the expanded rows show.
   *
   * "Hidden" is written where a value is suppressed, never a blank: an empty
   * cell in a spreadsheet reads as "nobody scored this" rather than "this is
   * withheld", and the two are different facts.
   */
  const exportGroupResults = () => {
    const header = ["Person", "Responses", "Overall average", ...criteria.map((item) => item.label)];
    const rows: CsvValue[][] = [header];
    for (const row of overallByTarget) {
      const byCriterion = new Map((results?.aggregates ?? [])
        .filter((item) => item.targetId === row.targetId)
        .map((item) => [item.criterionId, item]));
      rows.push([
        row.displayName,
        row.suppressed ? "Hidden" : row.n,
        row.mean == null ? "Hidden" : Number(row.mean.toFixed(2)),
        ...criteria.map((item) => {
          const cell = byCriterion.get(item.id);
          if (!cell) return "";
          return cell.suppressed || cell.mean == null ? "Hidden" : Number(cell.mean.toFixed(2));
        }),
      ]);
    }
    downloadCsv(csvFilename(group.name, campaign?.title ?? "", "results"), toCsv(rows));
  };

  return (
    <>
      <div className="dialog-backdrop dialog-backdrop--workspace" role="presentation" onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}>
        <div ref={dialogRef} tabIndex={-1} className="dialog dialog--wide" role="dialog" aria-modal="true" aria-labelledby="manage-group-title">
          <div className="dialog-head">
            <div>
              <h2 id="manage-group-title">{group.name}</h2>
              <p>{frozen ? "The roster is locked for this event." : "Opening locks the roster as it stands."}</p>
            </div>
            <span className="page-actions">
              <span className={status.className}><span className="dot" />{status.label}</span>
              <button className="btn btn--ghost btn--sm" type="button" onClick={onClose} disabled={busy}>
                <Icon name="close" size={16} />
                <span className="sr-only">Close group settings</span>
              </button>
            </span>
          </div>

          <div className="dialog-body">
            <div className="dialog-section">
              <h3>Group</h3>
              <span className="page-actions">
                <InlineRename label="Group name" noun="group" value={group.name} busy={busy} onRename={onRenameGroup} />
              </span>
            </div>

            {/* The same three decisions a leader makes about their door: who
                has the code, whether the group can be found without it, and
                whether it is still taking people. An administrator held the
                authority for all three and could only ever copy the code. */}
            <div className="dialog-section">
              <h3>Who can join</h3>
              {joinCode ? (
                <>
                  <div className="code-row">
                    <code className="code">{joinCode.id}</code>
                    <button className="btn btn--primary" type="button" onClick={onCopyInvite} disabled={!joinsOpen}>
                      <Icon name="link" size={16} />
                      {inviteCopied ? "Link copied" : "Copy invite link"}
                    </button>
                    <button className="btn" type="button" onClick={onCopyCode} disabled={!joinsOpen}>
                      <Icon name="copy" size={14} />
                      {codeCopied ? "Code copied" : "Copy code"}
                    </button>
                    <button className="btn" type="button" disabled={busy} onClick={() => onSetJoinsOpen(!joinsOpen)}>
                      <Icon name={joinsOpen ? "lock" : "plus"} size={14} />
                      {joinsOpen ? "Stop new joins" : "Reopen joining"}
                    </button>
                    {/* Both options on screen, one of them lit. A single button
                        labelled "Public" cannot say whether that is the state
                        it is in or the state it would move to, and the answer
                        decides who can find the group. */}
                    <span className="segmented" role="group" aria-label="Who can find this group">
                      <button
                        type="button"
                        disabled={busy}
                        aria-pressed={isPublic}
                        onClick={() => onSetVisibility("public")}
                      >
                        <Icon name="group" size={14} />
                        Public
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        aria-pressed={!isPublic}
                        onClick={() => onSetVisibility("code")}
                      >
                        <Icon name="lock" size={14} />
                        Private
                      </button>
                    </span>
                    <span className="caption">
                      {members.length} {members.length === 1 ? "person has" : "people have"} joined
                      {activeGlobals ? ` · ${activeGlobals} club-wide ${activeGlobals === 1 ? "person" : "people"} will be added` : ""}
                    </span>
                  </div>
                  {!joinsOpen ? (
                    <p className="caption">Closed to new joins. People already in the group are unaffected.</p>
                  ) : null}
                </>
              ) : (
                <p className="notice notice--info" role="status">
                  This group has no invite code, so nobody can join it.
                </p>
              )}
            </div>

            <div className="dialog-section">
              <h3>Evaluation event</h3>
              {group.verified !== true ? (
                <p className="notice notice--info" role="status">
                  This group is not verified, so its leader cannot pick an event. You can still set one
                  here. Verify it from the Groups table to hand that back to them.
                </p>
              ) : null}
              <form className="inline-form" onSubmit={(event) => {
                event.preventDefault();
                if (chosenEvent) onSelectEvent(chosenEvent);
              }}>
                <label className="field">
                  <span className="sr-only">Evaluation event</span>
                  <select
                    className="select"
                    value={chosenEvent}
                    disabled={busy}
                    onChange={(event) => { setEventChoice(event.target.value); setNeedsEvent(false); }}
                    required
                  >
                    <option value="">Select an event</option>
                    {events.filter((event) => event.active).map((event) => (
                      <option key={event.id} value={event.id}>{event.title}</option>
                    ))}
                  </select>
                </label>
                <button className="btn btn--primary" type="submit" disabled={busy || !chosenEvent}>Use event</button>
              </form>
              {needsEvent ? (
                <p className="notice notice--error" role="alert">
                  Choose an evaluation event and press Use event before opening.
                </p>
              ) : null}
            </div>

            {/* The roster, whether or not the evaluation has opened.
                Opening used to replace this list with the frozen target list,
                which took the roster and the leader's name off the screen at
                exactly the point an administrator most wants them: an open
                evaluation is when somebody asks who is actually in this group
                and who is running it. */}
            <div className="dialog-section">
              <h3>Members</h3>
              <p>
                {leaderNote}
                {frozen
                  ? " The list being evaluated was frozen when this opened, and changing the roster now does not change it."
                  : " This becomes the list being evaluated when you open."}
              </p>
              {!frozen ? (
                /* A group can be built before anybody signs in: the names go in
                   here, and each person claims their own when they do. */
                <AddPlaceholderForm busy={busy} onAdd={onAddPlaceholder} />
              ) : null}
              {participation.length ? <ParticipationSummary people={participation} /> : null}
              {members.length ? (
                <div className="dialog-scroll">
                  <div className="roster">
                    {members.map((member) => {
                      const leads = member.uid === group.ownerUid;
                      return (
                        <div className="roster-row" key={member.uid}>
                          <strong>{member.displayName}</strong>
                          {leads ? <span className="chip chip--accent">Leader</span> : null}
                          {member.placeholder
                            ? <span className="chip chip--warn">Not signed in yet</span>
                            : <span className="chip">{positionLabel(member.position)}</span>}
                          {/* Whether they have answered, never what they
                              answered. "Nobody linked" is a different problem
                              from "has not answered yet": no reminder produces
                              a ballot from a row with no account behind it. */}
                          {(() => {
                            const state = participation.find((person) => person.uid === member.uid);
                            if (!state) return null;
                            const chip = rosterParticipationChip(state.participation);
                            return <span className={chip.className} title={chip.note}>{chip.label}</span>;
                          })()}
                          <span className="user-actions">
                            {/* Only an account can lead: a name waiting to be
                                claimed has nobody behind it to open or close
                                anything. */}
                            {!member.placeholder && !leads ? (
                              <button
                                className="btn btn--sm"
                                type="button"
                                disabled={busy}
                                onClick={() => onSetLeader(member.uid, member.displayName)}
                              >
                                Make leader
                              </button>
                            ) : null}
                            <button
                              className="btn btn--danger btn--sm"
                              type="button"
                              disabled={busy}
                              onClick={() => member.placeholder
                                ? onRemovePlaceholder(member.uid, member.displayName)
                                : onRemoveMember(member.uid, member.displayName, leads)}
                            >
                              Remove
                            </button>
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <p className="notice notice--info" role="status">Nobody has joined yet. Share the code above.</p>
              )}
            </div>

            {targets.length ? (
              <div className="dialog-section">
                <h3>People being evaluated</h3>
                <p>Locked in when this opened. Club-wide officers are added to every group.</p>
                <div className="dialog-scroll">
                  <table className="table">
                    <thead>
                      <tr><th scope="col">Name</th><th scope="col">Position</th><th scope="col">Source</th></tr>
                    </thead>
                    <tbody>
                      {targets.map((target) => (
                        <tr key={target.id}>
                          <th scope="row">{target.displayName}</th>
                          <td>{targetTitle(target)}</td>
                          <td>{target.metadata?.source === "global" ? "Club-wide" : "This group"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : null}

            {/* Only once the roster has been frozen: before that the roster
                is still editable, so the fix is to correct it and open, not to
                supersede a run nobody has answered. */}
            {frozen ? (
              <div className="dialog-section">
                <h3>Run it again</h3>
                <p>
                  Starts this event over for this group with a fresh roster. The run being replaced is
                  archived rather than deleted, so every answer it was given stays readable on the
                  Archive screen.
                </p>
                <span className="page-actions">
                  <button className="btn" type="button" disabled={busy} onClick={() => setRedoing(true)}>
                    <Icon name="arrow-left" size={14} />
                    Run this event again
                  </button>
                </span>
              </div>
            ) : null}

            <div className="dialog-section">
              <h3>Results</h3>
              {/* Individual responses are still never shown. With only a few
                  respondents an average can be worked back to one of them, so
                  this no longer claims otherwise. */}
              <p>
                Responses are never linked to names. Only averages are shown, and they stay hidden until at least {Math.max(3, campaign?.minRespondents ?? 0)} people submit.
              </p>
              {/* Reading an old event's results is not the same act as
                  changing which event the group is running, so it does not
                  share that control. Picking here opens the numbers; picking
                  above moves the group. */}
              {history.length > 1 ? (
                <form className="inline-form" onSubmit={(submitted) => {
                  submitted.preventDefault();
                  const run = history.find((entry) => entry.campaignId === resultsRun);
                  if (run) onViewRun(run.campaignId, run.eventId ? run.title : "No event selected yet");
                }}>
                  <label className="field">
                    <span>Results from an earlier event</span>
                    <select
                      className="select"
                      value={resultsRun}
                      onChange={(changed) => setResultsRun(changed.target.value)}
                      required
                    >
                      <option value="">Select an event this group has run</option>
                      {history.map((entry) => (
                        <option key={entry.campaignId} value={entry.campaignId}>
                          {entry.eventId ? entry.title : "No event selected yet"}
                          {entry.current ? " (current)" : ""}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button className="btn" type="submit" disabled={busy || !resultsRun}>View results</button>
                </form>
              ) : null}
              {results ? (
                <>
                  <div className="dialog-scroll">
                    <table className="table">
                      <thead>
                        <tr>
                          <th scope="col">Can vote</th><th scope="col">Started</th>
                          <th scope="col">Submitted</th><th scope="col">Done</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr>
                          <td>{results.eligibleCount ?? "—"}</td>
                          <td>{results.startedCount ?? "—"}</td>
                          <td>{results.submittedCount ?? "—"}</td>
                          <td>{results.completionRate == null ? "—" : `${Math.round(results.completionRate * 100)}%`}</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                  {overallByTarget.length ? (
                    <>
                      <span className="page-actions">
                        <button className="btn btn--sm" type="button" onClick={exportGroupResults}>
                          <Icon name="copy" size={14} />
                          Export to spreadsheet
                        </button>
                      </span>
                      <div className="dialog-scroll">
                        <table className="table table--results">
                          <thead>
                            <tr>
                              <th scope="col">Person</th>
                              <th scope="col">Responses</th><th scope="col">Overall average</th>
                              <th scope="col"><span className="sr-only">Criteria</span></th>
                            </tr>
                          </thead>
                          <tbody>
                            {overallByTarget.map((row) => {
                              const open = expanded.has(row.targetId);
                              const detailId = `group-criteria-${row.targetId}`;
                              return (
                                <Fragment key={row.targetId}>
                                  <tr>
                                    <th scope="row">{row.displayName}</th>
                                    <td>{row.suppressed ? "Hidden" : row.n ?? "—"}</td>
                                    <td className="num">{row.mean == null ? "—" : row.mean.toFixed(2)}</td>
                                    <td className="num">
                                      <CriteriaToggle open={open} controls={detailId}
                                        onToggle={() => toggleExpanded(row.targetId)} />
                                    </td>
                                  </tr>
                                  {open ? (
                                    <tr className="detail-row">
                                      <td colSpan={4}>
                                        <div className="criteria-panel" id={detailId}>
                                          <table className="table table--nested">
                                            <thead><tr><th scope="col">Criterion</th><th scope="col">Responses</th><th scope="col">Average</th></tr></thead>
                                            <tbody>
                                              {results.aggregates.filter((item) => item.targetId === row.targetId).map((item) => (
                                                <tr key={item.criterionId}>
                                                  <th scope="row">{criterionLabel(item.criterionId)}</th>
                                                  <td>{item.suppressed ? "Hidden" : item.n ?? "—"}</td>
                                                  <td className="num">{item.suppressed || item.mean == null ? "—" : item.mean.toFixed(2)}</td>
                                                </tr>
                                              ))}
                                            </tbody>
                                          </table>
                                        </div>
                                      </td>
                                    </tr>
                                  ) : null}
                                </Fragment>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </>
                  ) : <p className="caption">No scores yet.</p>}
                </>
              ) : <p className="caption">Results load once the evaluation has been opened.</p>}
            </div>
          </div>

          {finished ? (
            <div className="dialog-foot dialog-foot--split">
              <p className="caption">This evaluation is closed. Pick another event above to run this group again.</p>
              <button className="btn" type="button" onClick={onClose}>Done</button>
            </div>
          ) : (
            <div className="dialog-foot dialog-foot--split">
              {/* How many have answered, so closing is a decision rather than
                  a guess. It carries no score and names nobody. */}
              {results?.progress ? (
                <p className="caption">
                  <strong>{results.progress.submitted}</strong> of {results.progress.eligible} submitted
                  {results.progress.started > results.progress.submitted
                    ? ` · ${results.progress.started - results.progress.submitted} in progress`
                    : ""}
                  {results.progress.eligible > 0 && results.progress.submitted >= results.progress.eligible
                    ? " · everyone has answered"
                    : ""}
                </p>
              ) : <p className="caption">{control.note}</p>}
              <span className="page-actions">
                <button className="btn" type="button" onClick={onClose} disabled={busy}>Done</button>
                <button
                  className="btn btn--primary"
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    // Opening without an event is refused by the server anyway.
                    // Ask here so the answer arrives before the roster is
                    // confirmed rather than after.
                    if (control.next === "open" && !chosenEvent) {
                      setNeedsEvent(true);
                      return;
                    }
                    if (control.next === "closed") {
                      if (!window.confirm("Close this evaluation? Nobody can submit afterwards, and it cannot be reopened.")) return;
                      onStateChange("closed");
                      return;
                    }
                    if (!frozen) setConfirmingRoster(true);
                    else onStateChange("open");
                  }}
                >
                  {control.label}
                </button>
              </span>
            </div>
          )}
        </div>
      </div>

      {confirmingRoster ? (
        <RosterConfirmationDialog
          memberIds={members.map((member) => member.uid)}
          busy={busy}
          onCancel={() => setConfirmingRoster(false)}
          onConfirm={() => {
            setConfirmingRoster(false);
            onStateChange("open", members.map((member) => member.uid));
          }}
        />
      ) : null}

      {redoing ? (
        <RedoReasonDialog
          groupName={group.name}
          eventTitle={campaign?.title ?? "This event"}
          needsApproval={false}
          busy={busy}
          onCancel={() => setRedoing(false)}
          onConfirm={(reason) => {
            setRedoing(false);
            onRedo(reason);
          }}
        />
      ) : null}
    </>
  );
}

/**
 * Everything taken out of circulation, on a screen of its own.
 *
 * Archiving is deactivation, never deletion, so archived groups and events go
 * on existing and go on needing somewhere to be restored from. Leaving them
 * inline meant a console that only ever grew: a chapter running four events a
 * year for three years carries a dozen dead rows above the one it is actually
 * using. They live here instead, and the console lists only what is live.
 */
function ArchiveView({
  groups,
  joinCodes,
  events,
  users,
  superseded,
  busy,
  onArchiveGroup,
  onArchiveEvent,
  onRestoreMembership,
  onOpenRun,
}: {
  groups: readonly CommitteeRecord[];
  joinCodes: readonly JoinCodeRecord[];
  events: readonly EventRecord[];
  users: readonly AdminUserRecord[];
  superseded: readonly SupersededRun[];
  busy: boolean;
  onArchiveGroup: (groupId: string, archived: boolean) => void;
  onArchiveEvent: (eventId: string, archived: boolean) => void;
  onRestoreMembership: (uid: string, groupId: string) => void;
  onOpenRun: (run: SupersededRun) => void;
}) {
  const archivedGroups = groups.filter((group) => group.active === false);
  const archivedEvents = events.filter((event) => event.active === false);
  // One row per person per group they were taken out of, because that pair is
  // what a restore acts on. An account removed from two groups is two rows.
  const removals = users.flatMap((user) => user.groups
    .filter((group) => !group.active)
    .map((group) => ({ user, group })));

  const runDate = (iso: string | null) => {
    if (!iso) return "";
    const date = new Date(iso);
    return Number.isNaN(date.getTime())
      ? ""
      : date.toLocaleString("en-PH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Manila" });
  };

  return (
    <>
      {/* First, because it is the only thing on this screen somebody arrives
          looking for: a run was replaced and they want to know what was in it. */}
      <div className="panel">
        <div className="panel-head">
          <div>
            <h2>Replaced runs</h2>
            <p>Events a group ran again. Each of these keeps every answer it was given. Nothing was deleted to make room for the run that replaced it.</p>
          </div>
          <span className="chip">{superseded.length}</span>
        </div>
        {superseded.length === 0 ? (
          <div className="empty">
            <h2>Nothing has been replaced</h2>
            <p>Running an event again archives the run it replaces, and it appears here.</p>
          </div>
        ) : (
          <div className="panel-scroll">
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">Group</th><th scope="col">Event</th>
                  <th scope="col">Why</th><th scope="col">Replaced</th>
                  <th scope="col"><span className="sr-only">Results</span></th>
                </tr>
              </thead>
              <tbody>
                {superseded.map((run) => (
                  <tr key={run.campaignId}>
                    <th scope="row">
                      <span className="user-cell">
                        <strong>{run.groupName}</strong>
                        <span>Run {run.runVersion}</span>
                      </span>
                    </th>
                    <td>{run.title}</td>
                    <td>{run.reason || "—"}</td>
                    <td>{runDate(run.supersededAt) || "—"}</td>
                    <td className="num">
                      <button className="btn btn--sm" type="button" disabled={busy} onClick={() => onOpenRun(run)}>
                        View results
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="panel">
        <div className="panel-head">
          <div>
            <h2>Archived groups</h2>
            <p>Their evaluations, rosters and results are all still here. Restoring puts the group back on its members&apos; dashboards.</p>
          </div>
          <span className="chip">{archivedGroups.length}</span>
        </div>
        {archivedGroups.length === 0 ? (
          <div className="empty">
            <h2>No archived groups</h2>
            <p>Archive one from the console when a committee has finished with it.</p>
          </div>
        ) : (
          <>
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">Group</th><th scope="col">Code</th>
                  <th scope="col"><span className="sr-only">Restore</span></th>
                </tr>
              </thead>
              <tbody>
                {archivedGroups.map((group) => {
                  const code = joinCodes.find((item) => item.committeeId === group.id);
                  return (
                    <tr key={group.id}>
                      <th scope="row">{group.name}</th>
                      <td>{code ? <code className="code">{code.id}</code> : <span className="chip chip--warn">No code</span>}</td>
                      <td className="num">
                        <button className="btn btn--sm" type="button" disabled={busy} onClick={() => onArchiveGroup(group.id, false)}>
                          Restore
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="table-note">
              Archiving closed each group&apos;s invite code, and restoring the group does not reopen it. Whether
              the roster should grow again is a separate decision, made from Manage.
            </p>
          </>
        )}
      </div>

      <div className="panel">
        <div className="panel-head">
          <div>
            <h2>Archived events</h2>
            <p>No group can select one, and the results they already produced stay readable from the console.</p>
          </div>
          <span className="chip">{archivedEvents.length}</span>
        </div>
        {archivedEvents.length === 0 ? (
          <div className="empty">
            <h2>No archived events</h2>
            <p>Archive an event from the console once every group has finished running it.</p>
          </div>
        ) : (
          <div className="roster">
            {archivedEvents.map((event) => (
              <div className="roster-row" key={event.id}>
                <strong>{event.title}</strong>
                <span className="user-actions">
                  <button className="btn btn--sm" type="button" disabled={busy} onClick={() => onArchiveEvent(event.id, false)}>
                    Restore
                  </button>
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="panel">
        <div className="panel-head">
          <div>
            <h2>Removed from a group</h2>
            <p>They keep their account and every other group. Restoring does not put anybody back onto a roster that has already been frozen.</p>
          </div>
          <span className="chip">{removals.length}</span>
        </div>
        {removals.length === 0 ? (
          <div className="empty">
            <h2>Nobody has been removed</h2>
            <p>People taken out of a group, from People or from Manage, appear here.</p>
          </div>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Person</th><th scope="col">Group</th>
                <th scope="col"><span className="sr-only">Restore</span></th>
              </tr>
            </thead>
            <tbody>
              {removals.map(({ user, group }) => (
                <tr key={`${user.uid}-${group.groupId}`}>
                  <th scope="row">
                    <span className="user-cell">
                      <strong>{user.displayName}</strong>
                      <span>{user.email}</span>
                    </span>
                  </th>
                  <td>{group.groupName}</td>
                  <td className="num">
                    <button
                      className="btn btn--sm"
                      type="button"
                      disabled={busy}
                      onClick={() => onRestoreMembership(user.uid, group.groupId)}
                    >
                      Restore to {group.groupName}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}

export function AdminConsole({
  groups,
  joinCodes,
  selectedGroupId,
  campaign,
  campaignState,
  targets,
  members,
  participation,
  criteria,
  results,
  globalTargets,
  events,
  eventResults,
  users,
  usersTruncated,
  usersDegraded,
  usersErrorCode,
  currentUid,
  busy,
  error,
  onSelectGroup,
  onCreateGroup,
  onStateChange,
  onAddGlobalTarget,
  onToggleGlobalTarget,
  onRemoveGlobalTarget,
  onReorderGlobalTargets,
  onCreateEvent,
  onRenameEvent,
  onSetEventDeadline,
  onArchiveEvent,
  onCloseEvent,
  onAddPlaceholder,
  onRemovePlaceholder,
  onSetLeader,
  onRemoveMember,
  onSelectEvent,
  onLoadEventResults,
  onRenameGroup,
  onSetUserAdmin,
  onSetUserMembership,
  onLinkOfficer,
  onLinkOfficerEmail,
  onArchiveGroup,
  onSetGroupVisibility,
  onSetGroupJoinsOpen,
  onSetGroupVerified,
  groupHistory,
  onViewRun,
  redos,
  onRedoGroup,
  onDecideRedo,
  onOpenRun,
  runView,
  onCloseRun,
}: {
  groups: readonly CommitteeRecord[];
  joinCodes: readonly JoinCodeRecord[];
  selectedGroupId: string | null;
  campaign: CampaignRecord | null;
  campaignState: CampaignStatus;
  targets: readonly CampaignTarget[];
  members: readonly CommitteeMemberWithId[];
  participation: readonly CampaignParticipant[];
  criteria: readonly RubricCriterion[];
  results: AdminResults | null;
  globalTargets: readonly GlobalTargetWithId[];
  events: readonly EventRecord[];
  eventResults: EventResults | null;
  users: readonly AdminUserRecord[];
  usersTruncated: boolean;
  usersDegraded: boolean;
  usersErrorCode: string;
  currentUid: string;
  busy: boolean;
  error: string;
  onSelectGroup: (groupId: string) => void;
  onCreateGroup: (name: string, visibility: "public" | "code") => void;
  onStateChange: (state: "open" | "paused" | "closed", rosterMemberIds?: readonly string[]) => void;
  onAddGlobalTarget: (input: { displayName: string; title: string; email?: string }) => void;
  onToggleGlobalTarget: (targetId: string, active: boolean) => void;
  onRemoveGlobalTarget: (targetId: string) => void;
  onReorderGlobalTargets: (ids: readonly string[]) => Promise<void>;
  onCreateEvent: (title: string) => void;
  onRenameEvent: (eventId: string, title: string) => void;
  onSetEventDeadline: (eventId: string, endsAt: Date | null) => void;
  onArchiveEvent: (eventId: string, archived: boolean) => void;
  onCloseEvent: (eventId: string) => void;
  onAddPlaceholder: (displayName: string) => void;
  onRemovePlaceholder: (memberId: string, displayName: string) => void;
  onSetLeader: (uid: string, displayName: string) => void;
  onRemoveMember: (uid: string, displayName: string, leader: boolean) => void;
  onSelectEvent: (eventId: string) => void;
  onLoadEventResults: (eventId: string) => void;
  onRenameGroup: (name: string) => void;
  onSetUserAdmin: (uid: string, admin: boolean) => void;
  onSetUserMembership: (uid: string, groupId: string, active: boolean) => void;
  onLinkOfficer: (uid: string, targetId: string | null) => void;
  /** Set or clear an officer's address; null removes the link entirely. */
  onLinkOfficerEmail: (targetId: string, email: string | null) => void;
  onArchiveGroup: (groupId: string, archived: boolean) => void;
  onSetGroupVisibility: (groupId: string, visibility: "public" | "code") => void;
  onSetGroupJoinsOpen: (groupId: string, active: boolean) => void;
  onSetGroupVerified: (groupId: string, verified: boolean) => void;
  /** Every event the selected group has run, for reading past results. */
  groupHistory: readonly MemberEvaluationHistoryEntry[];
  onViewRun: (campaignId: string, title: string) => void;
  redos: RedoOverview | null;
  onRedoGroup: (groupId: string, reason: string) => void;
  onDecideRedo: (requestId: string, decision: "approved" | "declined", groupName: string) => void;
  onOpenRun: (run: SupersededRun) => void;
  /** A superseded run the administrator asked to read back. */
  runView: RunView | null;
  onCloseRun: () => void;
}) {
  /** The live console, or everything that has been put away. */
  const [tab, setTab] = useState<"console" | "archive">("console");
  const [managingId, setManagingId] = useState<string | null>(null);
  const [groupName, setGroupName] = useState("");
  const [publicGroup, setPublicGroup] = useState(false);
  const [personName, setPersonName] = useState("");
  const [personTitle, setPersonTitle] = useState("");
  const [personEmail, setPersonEmail] = useState("");
  const [eventTitle, setEventTitle] = useState("");
  const [resultsEvent, setResultsEvent] = useState("");
  const [copied, setCopied] = useState("");
  const [linkingUser, setLinkingUser] = useState<AdminUserRecord | null>(null);
  const [managingUser, setManagingUser] = useState<AdminUserRecord | null>(null);
  const [linkingOfficer, setLinkingOfficer] = useState<GlobalTargetWithId | null>(null);
  /** The officer currently being dragged, and the row it is hovering over. */
  const [draggingOfficer, setDraggingOfficer] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const draggingOfficerRef = useRef<string | null>(null);
  const dropTargetRef = useRef<string | null>(null);
  const [optimisticOrder, setOptimisticOrder] = useState<readonly string[] | null>(null);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
  const [cohortPage, setCohortPage] = useState(0);

  // Archiving is deactivation, so an archived group and an archived event are
  // still in these lists. The console shows what is live; the archive screen
  // shows the rest.
  const activeGroups = groups.filter((group) => group.active !== false);
  const createdMillis = (event: EventRecord) => {
    const value = event.createdAt;
    if (value == null) return 0;
    if (typeof value === "number") return value;
    if (value instanceof Date) return value.getTime();
    if (typeof value === "object" && "toMillis" in value && typeof value.toMillis === "function") {
      return (value as { toMillis: () => number }).toMillis();
    }
    if (typeof value === "object" && "seconds" in value) return Number((value as { seconds: number }).seconds) * 1000;
    const parsed = Date.parse(String(value));
    return Number.isFinite(parsed) ? parsed : 0;
  };
  const eventsByNewest = [...events].sort((left, right) =>
    createdMillis(right) - createdMillis(left) || left.title.localeCompare(right.title));
  const archivedCount = groups.filter((group) => group.active === false).length
    + events.filter((event) => !event.active).length
    + users.reduce((total, user) => total + user.groups.filter((group) => !group.active).length, 0)
    + (redos?.superseded.length ?? 0);

  /**
   * The group the dialog is for, once its evaluation has actually arrived.
   *
   * Selecting is a round trip, so the ID being managed is checked against the
   * one whose campaign, roster and results are loaded. Without that the dialog
   * opens over the previous group's roster for as long as the request takes.
   */
  const managingGroup = managingId !== null && managingId === selectedGroupId
    ? groups.find((group) => group.id === managingId) ?? null
    : null;
  const managingCodes = managingGroup
    ? joinCodes.filter((code) => code.committeeId === managingGroup.id)
    : [];
  const managingCode = managingCodes.find((code) => isJoinCodeUsable(code)) ?? managingCodes[0] ?? null;
  const managingJoinsOpen = Boolean(managingCode && isJoinCodeUsable(managingCode));
  const activeGlobals = globalTargets.filter((person) => person.active).length;

  // Move immediately so a completed drag reads as a completed action. When
  // the request settles, the parent has already reloaded authoritative order.
  const targetsById = new Map(globalTargets.map((person) => [person.id, person]));
  const orderedTargets = optimisticOrder
    ? optimisticOrder.flatMap((id) => {
      const person = targetsById.get(id);
      return person ? [person] : [];
    })
    : globalTargets;
  const commitOfficerOrder = (ids: readonly string[]) => {
    setOptimisticOrder([...ids]);
    void onReorderGlobalTargets(ids).finally(() => setOptimisticOrder(null));
  };

  /**
   * The whole list with one person lifted out and put back at another's
   * position. A drop is not a swap: dragging the eighth officer to the top
   * should leave the other seven in order behind them, which swapping does not.
   */
  const moveOfficerTo = (fromId: string, toId: string) => {
    const ids = orderedTargets.map((person) => person.id);
    const from = ids.indexOf(fromId);
    const to = ids.indexOf(toId);
    if (from < 0 || to < 0 || from === to) return ids;
    ids.splice(to, 0, ids.splice(from, 1)[0]);
    return ids;
  };

  /** The whole list with one person shifted, which is what the route takes. */
  const moveGlobalTarget = (index: number, delta: number) => {
    const ids = orderedTargets.map((person) => person.id);
    const target = index + delta;
    if (target < 0 || target >= ids.length) return ids;
    [ids[index], ids[target]] = [ids[target], ids[index]];
    return ids;
  };

  /**
   * Pointer Events make the visible handle work with a mouse, pen, or thumb.
   * Native HTML drag events never fire on most touch browsers, which left the
   * handle in the mobile UI as a control that could not do anything.
   */
  const pointOfficerAt = (clientX: number, clientY: number) => {
    const carried = draggingOfficerRef.current;
    if (!carried) return;
    const next = rowAtPoint(clientX, clientY, "tr[data-officer-id]")?.dataset.officerId ?? null;
    if (!next || next === carried || next === dropTargetRef.current) return;
    dropTargetRef.current = next;
    setDropTarget(next);
  };

  /* An officer card is taller than a third of a phone, so without this a drag
     can only ever reach the neighbour already on screen. */
  const officerScroll = useEdgeAutoScroll(pointOfficerAt);

  const finishOfficerDrag = () => {
    officerScroll.stop();
    const carried = draggingOfficerRef.current;
    const target = dropTargetRef.current;
    draggingOfficerRef.current = null;
    dropTargetRef.current = null;
    setDraggingOfficer(null);
    setDropTarget(null);
    if (carried && target && carried !== target) {
      commitOfficerOrder(moveOfficerTo(carried, target));
    }
  };

  const toggleExpanded = (id: string) => setExpanded((current) => {
    const next = new Set(current);
    if (!next.delete(id)) next.add(id);
    return next;
  });

  /**
   * The event's people split into the cohorts they were scored by: the
   * club-wide officers every group rated, then one page per group. Insertion
   * order is preserved, so officers stay first and groups stay alphabetical.
   */
  const cohorts = (() => {
    const showing = eventResults && eventResults.eventId === resultsEvent ? eventResults.everyone : [];
    const byCohort = new Map<string, typeof showing>();
    for (const person of showing) {
      const name = person.groupName ?? "Club-wide officers";
      byCohort.set(name, [...(byCohort.get(name) ?? []), person]);
    }
    return [...byCohort.entries()].map(([name, people]) => ({ name, people }));
  })();
  // A shorter event, or a different one, must not leave the pager past its end.
  const page = Math.min(cohortPage, Math.max(0, cohorts.length - 1));

  /**
   * Everyone the event scored, in one file: the officers pooled across every
   * group, then each group's own people. Criterion columns come from the
   * officers, whose rubric is the one shared across groups; a member's
   * breakdown belongs to their group's own export, where the criteria are
   * that group's.
   */
  const exportEventResults = () => {
    if (!eventResults) return;
    // Every label anybody was scored on, officers and group members alike.
    // Taking them from the officers only meant a member's breakdown had no
    // column to sit in, so the sheet showed their overall average and stopped
    // -- the one number a spreadsheet is least useful for.
    const labels = [...new Set(eventResults.everyone.flatMap((person) =>
      person.criteria.map((criterion) => criterion.label)))];
    const criteriaByPerson = new Map(eventResults.everyone.map((person) =>
      [person.id, new Map(person.criteria.map((criterion) => [criterion.label, criterion]))]));
    const rows: CsvValue[][] = [["Person", "Title", "Group", "Responses", "Overall average", ...labels]];
    for (const person of eventResults.everyone) {
      const byLabel = criteriaByPerson.get(person.id);
      rows.push([
        person.displayName,
        person.title,
        // "Club-wide" already says an officer was scored by every group,
        // so a separate column repeating the group name earned nothing.
        person.groupName ?? "Club-wide",
        person.respondentCount ?? "Hidden",
        person.overallMean == null ? "Hidden" : Number(person.overallMean.toFixed(2)),
        ...labels.map((label) => {
          const cell = byLabel?.get(label);
          if (!cell) return "";
          return cell.mean == null ? "Hidden" : Number(cell.mean.toFixed(2));
        }),
      ]);
    }
    downloadCsv(csvFilename(eventResults.eventTitle, "results"), toCsv(rows));
  };

  /** Participation only: the single admin-owned chase sheet for this event. */
  const exportEventNonParticipants = () => {
    if (!eventResults) return;
    const labels = {
      "not-started": "Not started",
      "in-progress": "Started, not sent",
      "did-not-answer": "Didn't answer",
      removed: "Removed after opening",
    } as const;
    const rows: CsvValue[][] = [["Person", "Group", "Status", "Can still answer?"]];
    for (const person of eventResults.nonParticipants ?? []) {
      rows.push([
        person.displayName,
        person.groupName,
        labels[person.status],
        person.canStillAnswer ? "Yes" : "No",
      ]);
    }
    downloadCsv(csvFilename(eventResults.eventTitle, "not-answered"), toCsv(rows));
  };

  const submitGroup = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!groupName.trim()) return;
    onCreateGroup(groupName, publicGroup ? "public" : "code");
    setGroupName("");
    setPublicGroup(false);
  };

  const submitPerson = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!personName.trim() || !personTitle.trim()) return;
    onAddGlobalTarget({ displayName: personName, title: personTitle, ...(personEmail.trim() ? { email: personEmail } : {}) });
    setPersonName("");
    setPersonTitle("");
    setPersonEmail("");
  };

  const submitEvent = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!eventTitle.trim()) return;
    onCreateEvent(eventTitle);
    setEventTitle("");
  };

  const copyValue = async (value: string, key: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(key);
    } catch {
      setCopied("");
    }
  };

  const copyInvite = (code: string) => copyValue(
    buildGroupInviteUrl(window.location.origin, code),
    `link:${code}`,
  );

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Admin console</h1>
        </div>
        {/* Two screens, both named, one lit. The archive is not a filter that
            has to be discovered on the console; it is the other half of it. */}
        <span className="segmented" role="group" aria-label="Admin screens">
          <button type="button" aria-pressed={tab === "console"} onClick={() => setTab("console")}>
            <Icon name="settings" size={14} />
            Console
          </button>
          <button type="button" aria-pressed={tab === "archive"} onClick={() => setTab("archive")}>
            <Icon name="lock" size={14} />
            Archive{archivedCount ? ` · ${archivedCount}` : ""}
          </button>
        </span>
      </div>

      {error ? <p className="notice notice--error" role="alert">{error}</p> : null}

      {tab === "archive" ? (
        <ArchiveView
          groups={groups}
          joinCodes={joinCodes}
          events={events}
          users={users}
          superseded={redos?.superseded ?? []}
          busy={busy}
          onArchiveGroup={onArchiveGroup}
          onArchiveEvent={onArchiveEvent}
          onRestoreMembership={(uid, groupId) => onSetUserMembership(uid, groupId, true)}
          onOpenRun={onOpenRun}
        />
      ) : (
        <>
      <RedoRequestsPanel
        requests={redos?.requests ?? []}
        busy={busy}
        onDecide={onDecideRedo}
      />

      <div className="panel">
        <div className="panel-head">
          <div>
            <h2>Events</h2>
            <p>Create an event once, then each reusable group selects it.</p>
          </div>
          <span className="chip">{events.filter((event) => event.active).length}</span>
        </div>
        <div className="panel-body">
          <form className="inline-form" onSubmit={submitEvent}>
            <label className="field">
              <span>New event</span>
              <input className="input" value={eventTitle} onChange={(event) => setEventTitle(event.target.value)} placeholder="General Assembly 2026" maxLength={120} required />
            </label>
            <button className="btn btn--primary" type="submit"><Icon name="plus" size={16} />Create event</button>
          </form>
        </div>
        {events.some((event) => event.active) ? (
          <div className="roster">
            {events.filter((event) => event.active).map((event) => (
              <div className="roster-row" key={event.id}>
                <span className="user-cell">
                  <strong>{event.title}</strong>
                  <span>{deadlineNote(event)}</span>
                </span>
                <span className="user-actions">
                  <InlineRename
                    label="Event name"
                    noun="event"
                    value={event.title}
                    busy={busy}
                    onRename={(title) => onRenameEvent(event.id, title)}
                  />
                  <EventDeadline
                    event={event}
                    busy={busy}
                    onSetDeadline={(endsAt) => onSetEventDeadline(event.id, endsAt)}
                  />
                  {/* Closing every group's evaluation at once cannot be taken
                      back, so it asks. Archiving can, so it does not. */}
                  <button
                    className="btn btn--sm"
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      if (!window.confirm(`Close ${event.title} for every group? Nobody can submit afterwards, and it cannot be reopened.`)) return;
                      onCloseEvent(event.id);
                    }}
                  >
                    Close everywhere
                  </button>
                  <button
                    className="btn btn--sm"
                    type="button"
                    disabled={busy}
                    onClick={() => onArchiveEvent(event.id, true)}
                  >
                    Archive
                  </button>
                </span>
              </div>
            ))}
          </div>
        ) : null}
        <div className="panel-body panel-body--rule-above">
          {/* Results are read for archived events too: an event is archived
              once it is over, which is exactly when somebody wants them. */}
          <form className="inline-form" onSubmit={(event) => { event.preventDefault(); if (resultsEvent) onLoadEventResults(resultsEvent); }}>
            <label className="field">
              <span>Global officer results</span>
              <select className="select" value={resultsEvent} onChange={(event) => setResultsEvent(event.target.value)} required>
                <option value="">Select an event</option>
                {/* Newest first: the event somebody wants results for is almost
                    always the one that just finished, and listing by title put
                    it wherever the alphabet happened to leave it. */}
                {eventsByNewest.map((event) => (
                  <option key={event.id} value={event.id}>{event.title}{event.active ? "" : " (archived)"}</option>
                ))}
              </select>
            </label>
            <button className="btn" type="submit">View results</button>
          </form>
          {eventResults && eventResults.eventId === resultsEvent ? (
            <div className="event-results">
              <p className="table-note">
                <strong>{eventResults.eventTitle}</strong> · {eventResults.uniqueRespondentCount ?? "Hidden"} unique respondents · one response per Google account
              </p>
              <div className="panel-body" style={{ paddingInline: 0 }}>
                <span className="user-actions">
                  <button className="btn btn--sm" type="button" onClick={exportEventResults} disabled={!eventResults.people.length}>
                    <Icon name="copy" size={14} />
                    Export results
                  </button>
                  <button className="btn btn--sm" type="button" onClick={exportEventNonParticipants}>
                    <Icon name="copy" size={14} />
                    Export who hasn&apos;t answered ({eventResults.nonParticipants?.length ?? 0})
                  </button>
                </span>
              </div>
              {/* The overall average is the result; the ten criteria behind it
                  are detail, so they open per person instead of filling the
                  table with ten rows each. */}
              {eventResults.people.length ? (
                <>
                  {/* The scroller is the wrapper, never the table itself. A
                      table carrying its own min-width cannot also be the thing
                      that scrolls it: min-width beats max-width, so the table
                      grew to 640px inside a 313px panel and the panel simply
                      cropped the average column off the side of the phone. */}
                  <div className="panel-scroll">
                  <table className="table table--results">
                    <thead>
                      <tr>
                        <th scope="col">Officer</th><th scope="col">Responses</th>
                        <th scope="col">Overall average</th>
                        <th scope="col"><span className="sr-only">Criteria</span></th>
                      </tr>
                    </thead>
                    <tbody>{eventResults.people.map((person) => {
                      const open = expanded.has(person.globalTargetId);
                      const detailId = `officer-criteria-${person.globalTargetId}`;
                      return (
                        <Fragment key={person.globalTargetId}>
                          <tr>
                            <th scope="row">
                              <span className="user-cell">
                                <strong>{person.displayName}</strong>
                                <span>{person.title}</span>
                              </span>
                            </th>
                            <td>{person.respondentCount ?? "Hidden"}</td>
                            <td className="num">{person.overallMean == null ? "—" : person.overallMean.toFixed(2)}</td>
                            <td className="num">
                              <CriteriaToggle open={open} controls={detailId}
                                onToggle={() => toggleExpanded(person.globalTargetId)} />
                            </td>
                          </tr>
                          {open ? (
                            <tr className="detail-row">
                              <td colSpan={4}>
                                <div className="criteria-panel" id={detailId}>
                                  <table className="table table--nested">
                                    <thead><tr><th scope="col">Criterion</th><th scope="col">Responses</th><th scope="col">Average</th></tr></thead>
                                    <tbody>{person.criteria.map((criterion) => (
                                      <tr key={criterion.criterionId}>
                                        <th scope="row">{criterion.label}</th>
                                        <td>{criterion.respondentCount ?? "Hidden"}</td>
                                        <td className="num">{criterion.mean == null ? "—" : criterion.mean.toFixed(2)}</td>
                                      </tr>
                                    ))}</tbody>
                                  </table>
                                </div>
                              </td>
                            </tr>
                          ) : null}
                        </Fragment>
                      );
                    })}</tbody>
                  </table>
                  </div>
                </>
              ) : <p className="table-note">No officer ratings have been submitted for this event.</p>}
              {/* The officers above are the club-wide people every group
                  scores. This is the whole event: those officers plus each
                  group's own members, one number each. */}
              {cohorts.length ? (
                <>
                  {/* A chapter-wide event is every group's roster in one list,
                      which is hundreds of rows. It reads a cohort at a time --
                      the club-wide officers, then each group -- because that
                      is the unit somebody actually compares within. The export
                      still carries all of them. */}
                  {/* The name is as long as the group is called, so anything
                      after it moved every time the page changed -- the arrow
                      you just pressed was somewhere else before you could
                      press it again. The name takes the slack and the pager
                      keeps the right edge. */}
                  <div className="cohort-head">
                    <strong>{cohorts[page]?.name}</strong>
                    <span className="chip">{cohorts[page]?.people.length} {cohorts[page]?.people.length === 1 ? "person" : "people"}</span>
                    {cohorts.length > 1 ? (
                      <span className="cohort-pager">
                        <button
                          className="btn btn--sm"
                          type="button"
                          disabled={page === 0}
                          onClick={() => setCohortPage(page - 1)}
                        >
                          <Icon name="arrow-left" size={14} />
                          <span className="sr-only">Previous group</span>
                        </button>
                        <span className="caption">
                          {page + 1} of {cohorts.length}
                        </span>
                        <button
                          className="btn btn--sm"
                          type="button"
                          disabled={page >= cohorts.length - 1}
                          onClick={() => setCohortPage(page + 1)}
                        >
                          <span className="sr-only">Next group</span>
                          <Icon name="arrow-right" size={14} />
                        </button>
                      </span>
                    ) : null}
                  </div>
                  <div className="panel-scroll">
                  <table className="table table--results table--results-wide">
                    <thead>
                      <tr>
                        <th scope="col">Person</th><th scope="col">Group</th>
                        <th scope="col">Responses</th><th scope="col">Overall average</th>
                        <th scope="col"><span className="sr-only">Criteria</span></th>
                      </tr>
                    </thead>
                    <tbody>{(cohorts[page]?.people ?? []).map((person) => {
                      const rowKey = `${person.kind}-${person.id}`;
                      const open = expanded.has(rowKey);
                      const detailId = `person-criteria-${rowKey.replace(/[^A-Za-z0-9_-]/g, "-")}`;
                      return (
                      <Fragment key={rowKey}>
                      <tr>
                        <th scope="row">
                          <span className="user-cell">
                            <strong>{person.displayName}</strong>
                            <span>{person.title}</span>
                          </span>
                        </th>
                        <td>
                          {person.groupName
                            ? person.groupName
                            : <span className="chip chip--accent">Club-wide</span>}
                        </td>
                        <td>{person.respondentCount ?? "Hidden"}</td>
                        <td className="num">{person.overallMean == null ? "—" : person.overallMean.toFixed(2)}</td>
                        <td className="num">
                          {person.criteria.length ? (
                            <CriteriaToggle open={open} controls={detailId}
                              onToggle={() => toggleExpanded(rowKey)} />
                          ) : null}
                        </td>
                      </tr>
                      {open ? (
                        <tr className="detail-row">
                          <td colSpan={5}>
                            <div className="criteria-panel" id={detailId}>
                              <table className="table table--nested">
                                <thead><tr><th scope="col">Criterion</th><th scope="col">Responses</th><th scope="col">Average</th></tr></thead>
                                <tbody>{person.criteria.map((criterion) => (
                                  <tr key={criterion.criterionId}>
                                    <th scope="row">{criterion.label}</th>
                                    <td>{criterion.respondentCount ?? "Hidden"}</td>
                                    <td className="num">{criterion.mean == null ? "—" : criterion.mean.toFixed(2)}</td>
                                  </tr>
                                ))}</tbody>
                              </table>
                            </div>
                          </td>
                        </tr>
                      ) : null}
                      </Fragment>
                      );
                    })}</tbody>
                  </table>
                  </div>
                </>
              ) : null}
              <p className="notice notice--info">
                Responses are never linked to names. Averages remain hidden until at least {eventResults.minimumRespondents} unique respondents submit.
              </p>
            </div>
          ) : null}
        </div>
      </div>

      <div className="panel">
        <div className="panel-head">
          <div>
            <h2>Groups</h2>
            <p>Manage opens the group&apos;s own controls: who can join, which event, the roster, and its results.</p>
          </div>
          <span className="chip">{activeGroups.length}</span>
        </div>
        {activeGroups.length === 0 ? (
          <div className="empty">
            <h2>No groups yet</h2>
            <p>Make one below, then share its code.</p>
          </div>
        ) : (
          <div className="panel-scroll">
          <table className="table table--stack">
            <thead>
              <tr>
                <th scope="col">Group</th>
                <th scope="col">Code</th>
                <th scope="col">Who can join</th>
                <th scope="col">Verified</th>
                <th scope="col"><span className="sr-only">Manage</span></th>
              </tr>
            </thead>
            <tbody>
              {activeGroups.map((group) => {
                const code = joinCodes.find((item) => item.committeeId === group.id && item.active)
                  ?? joinCodes.find((item) => item.committeeId === group.id);
                return (
                  <tr key={group.id}>
                    <th scope="row">{group.name}</th>
                    <td>
                      {code ? (
                        <span className="code-row">
                          <code className="code">{code.id}</code>
                          <button className="btn btn--ghost btn--sm" type="button" onClick={() => void copyInvite(code.id)}>
                            <Icon name="link" size={14} />
                            {copied === `link:${code.id}` ? "Link copied" : "Invite link"}
                          </button>
                          <button
                            className="btn btn--ghost btn--sm"
                            type="button"
                            onClick={() => void copyValue(code.id, `code:${code.id}`)}
                          >
                            <Icon name="copy" size={14} />
                            {copied === `code:${code.id}` ? "Code copied" : "Code"}
                          </button>
                        </span>
                      ) : <span className="chip chip--warn">No code</span>}
                    </td>
                    <td>
                      {group.visibility === "public"
                        ? <span className="chip chip--accent">Anyone</span>
                        : <span className="chip">Code only</span>}
                    </td>
                    <td>
                      {/* Anybody signed in can make a group, so this is the
                          line between the collection and the chapter: a
                          verified group may run an event, and an unverified one
                          may do everything else. One judgement per committee
                          rather than one per event. */}
                      <button
                        className="btn btn--sm"
                        type="button"
                        disabled={busy}
                        aria-pressed={group.verified === true}
                        title={group.verified === true
                          ? "A real committee. Its leader can pick chapter events."
                          : "Not verified. It cannot run a chapter event until you say it is real."}
                        onClick={() => onSetGroupVerified(group.id, group.verified !== true)}
                      >
                        {group.verified === true
                          ? <><Icon name="check" size={14} />Verified</>
                          : "Verify"}
                      </button>
                    </td>
                    <td className="num">
                      <span className="user-actions">
                        <button
                          className="btn btn--sm btn--primary"
                          type="button"
                          onClick={() => { onSelectGroup(group.id); setManagingId(group.id); }}
                        >
                          <Icon name="settings" size={14} />
                          Manage
                        </button>
                        <button
                          className="btn btn--danger btn--sm"
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            if (!window.confirm(`Archive ${group.name}? It stops accepting scores and drops off its members' dashboards. Nothing is deleted, and you can restore it from the Archive.`)) return;
                            onArchiveGroup(group.id, true);
                          }}
                        >
                          Archive
                        </button>
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          </div>
        )}
        <div className="panel-body panel-body--rule-above">
          <form className="inline-form" onSubmit={submitGroup}>
            <label className="field">
              <span>New group</span>
              <input
                className="input"
                value={groupName}
                onChange={(event) => setGroupName(event.target.value)}
                placeholder="Research and Development Committee"
                maxLength={120}
              />
            </label>
            <button className="btn btn--primary" type="submit">
              <Icon name="plus" size={16} />
              Create group
            </button>
            {/* An administrator sets a group up for other people; they are
                never joined to it. This only decides whether members can find
                it without being sent the code. */}
            <label className="check-inline" style={{ flex: "1 1 100%" }}>
              <input
                type="checkbox"
                checked={publicGroup}
                onChange={(event) => setPublicGroup(event.target.checked)}
              />
              <span>Public group. Anyone can find and join it.</span>
            </label>
          </form>
          <p className="caption" style={{ marginTop: 10 }}>
            You lead every group you make here without joining it, so nobody scores you in it. Hand it to a
            member with Make leader once they have joined.
          </p>
        </div>
      </div>

      <div className="panel">
        <div className="panel-head">
          <div>
            <h2>Club-wide people</h2>
            <p>
              Added to every group&apos;s roster when it opens, in this order. Drag the handle to move someone,
              or use the arrows. Evaluations already open keep the order they were opened with.
            </p>
          </div>
          <span className="chip">{activeGlobals} active</span>
        </div>
        {globalTargets.length ? (
          <table className="table table--stack table--officers">
            <thead>
              <tr>
                <th scope="col">Name</th><th scope="col">Position</th>
                <th scope="col">Google account</th>
                <th scope="col">In every group</th>
                <th scope="col"><span className="sr-only">Order and removal</span></th>
              </tr>
            </thead>
            <tbody>
              {orderedTargets.map((person, index) => (
                <tr
                  key={person.id}
                  data-officer-id={person.id}
                  data-dragging={draggingOfficer === person.id ? "true" : undefined}
                  data-drop-target={dropTarget === person.id && draggingOfficer !== person.id ? "true" : undefined}
                >
                  <th className="officer-name" scope="row">{person.displayName}</th>
                  <td className="officer-role">{person.title ?? positionLabel(person.position)}</td>
                  <td className="officer-link">
                    {/* The state and the address that produced it, because
                        "pending" without the address is untestable: an
                        administrator cannot tell a typo from a person who has
                        simply not signed in yet. */}
                    <span className="user-cell">
                      <button
                        className="btn btn--ghost btn--sm"
                        type="button"
                        disabled={busy}
                        onClick={() => setLinkingOfficer(person)}
                        style={{ justifyContent: "flex-start", paddingInline: 0 }}
                      >
                        <span className={officerLinkState(person).className}>{officerLinkState(person).label}</span>
                      </button>
                      {person.linkedEmail ? <span>{person.linkedEmail}</span> : null}
                    </span>
                  </td>
                  <td className="officer-active">
                    <button
                      className="btn btn--sm officer-active-toggle"
                      type="button"
                      aria-pressed={person.active}
                      onClick={() => onToggleGlobalTarget(person.id, !person.active)}
                    >
                      {person.active ? "Included" : "Excluded"}
                    </button>
                  </td>
                  <td className="num officer-order">
                    <span className="user-actions officer-actions">
                      {/* Dragging is the fast way and cannot be the only way.
                          It does not fire on touch and has no meaning to a
                          screen reader, so the same handle takes the arrow
                          keys, and the two step buttons stay for a thumb.
                          Ordering an eight-person list by pressing a button
                          fourteen times was the complaint; taking the other
                          two routes away would be the next one. */}
                      <span
                        className="drag-handle"
                        role="button"
                        tabIndex={busy ? -1 : 0}
                        aria-label={`Drag to reorder ${person.displayName}. Position ${index + 1} of ${orderedTargets.length}. Use the arrow keys.`}
                        onPointerDown={(event) => {
                          if (busy || (event.pointerType === "mouse" && event.button !== 0)) return;
                          event.preventDefault();
                          draggingOfficerRef.current = person.id;
                          dropTargetRef.current = person.id;
                          setDraggingOfficer(person.id);
                          setDropTarget(person.id);
                          officerScroll.begin(event.currentTarget, event.currentTarget.closest("tbody"));
                          event.currentTarget.setPointerCapture(event.pointerId);
                        }}
                        onPointerMove={(event) => officerScroll.update(event.clientX, event.clientY)}
                        onPointerUp={(event) => {
                          if (event.currentTarget.hasPointerCapture(event.pointerId)) {
                            event.currentTarget.releasePointerCapture(event.pointerId);
                          }
                          finishOfficerDrag();
                        }}
                        onPointerCancel={finishOfficerDrag}
                        onKeyDown={(event) => {
                          if (busy) return;
                          const delta = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
                          if (delta === 0) return;
                          event.preventDefault();
                          commitOfficerOrder(moveGlobalTarget(index, delta));
                        }}
                      >
                        <Icon name="grip" size={17} />
                      </span>
                      <button
                        className="btn btn--sm"
                        type="button"
                        disabled={busy || index === 0}
                        aria-label={`Move ${person.displayName} earlier`}
                        onClick={() => commitOfficerOrder(moveGlobalTarget(index, -1))}
                      >
                        <Icon name="arrow-up" size={14} />
                      </button>
                      <button
                        className="btn btn--sm"
                        type="button"
                        disabled={busy || index === orderedTargets.length - 1}
                        aria-label={`Move ${person.displayName} later`}
                        onClick={() => commitOfficerOrder(moveGlobalTarget(index, 1))}
                      >
                        <Icon name="arrow-down" size={14} />
                      </button>
                      <button className="btn btn--danger btn--sm" type="button" disabled={busy} onClick={() => onRemoveGlobalTarget(person.id)}>
                        Remove
                      </button>
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <div className="empty">
            <h2>No club-wide people</h2>
            <p>Add officers with any title, such as President, Ex-President, or VP for Research.</p>
          </div>
        )}
        <div className="panel-body panel-body--rule-above">
          <form className="inline-form" onSubmit={submitPerson}>
            <label className="field">
              <span>Full name</span>
              <input
                className="input"
                value={personName}
                onChange={(event) => setPersonName(event.target.value)}
                placeholder="Maya Santos"
                maxLength={120}
              />
            </label>
            <label className="field">
              <span>Title</span>
              <input className="input" value={personTitle} onChange={(event) => setPersonTitle(event.target.value)} placeholder="Ex-President" maxLength={120} required />
            </label>
            <label className="field">
              <span>Google email <small>(optional)</small></span>
              <input className="input" type="email" value={personEmail} onChange={(event) => setPersonEmail(event.target.value)} placeholder="officer@gmail.com" maxLength={254} />
            </label>
            <button className="btn btn--primary" type="submit">
              <Icon name="plus" size={16} />
              Add person
            </button>
          </form>
          <p className="field" style={{ marginTop: 10 }}>
            <small>The title is free-form. An email may be given before that person has ever signed in; it is held as pending and links itself when they arrive. Changes apply to the next event opening.</small>
          </p>
        </div>
      </div>

      <PeopleDirectory
        users={users}
        truncated={usersTruncated}
        degraded={usersDegraded}
        errorCode={usersErrorCode}
        busy={busy}
        onManage={setManagingUser}
        onLink={setLinkingUser}
      />
        </>
      )}

      {linkingOfficer ? (
        <OfficerLinkDialog
          person={globalTargets.find((person) => person.id === linkingOfficer.id) ?? linkingOfficer}
          users={users}
          taken={new Set(globalTargets
            .filter((person) => person.linkedEmail && person.id !== linkingOfficer.id)
            .map((person) => (person.linkedEmail ?? "").toLowerCase()))}
          busy={busy}
          onCancel={() => setLinkingOfficer(null)}
          onSave={(email) => { onLinkOfficerEmail(linkingOfficer.id, email); setLinkingOfficer(null); }}
          onUnlink={() => { onLinkOfficerEmail(linkingOfficer.id, null); setLinkingOfficer(null); }}
        />
      ) : null}

      {managingUser ? (
        <PersonDialog
          user={users.find((person) => person.uid === managingUser.uid) ?? managingUser}
          degraded={usersDegraded}
          isSelf={managingUser.uid === currentUid}
          busy={busy}
          onClose={() => setManagingUser(null)}
          onSetAdmin={(admin) => onSetUserAdmin(managingUser.uid, admin)}
          onSetMembership={(groupId, groupName, active, leader) => {
            if (!active) {
              const warning = leader
                ? `Remove ${managingUser.displayName} from ${groupName}? They lead it, so it is left with no leader until you name another.`
                : `Remove ${managingUser.displayName} from ${groupName}?`;
              if (!window.confirm(warning)) return;
            }
            onSetUserMembership(managingUser.uid, groupId, active);
          }}
          onLinkOfficer={() => setLinkingUser(managingUser)}
        />
      ) : null}

      {linkingUser ? (
        <LinkOfficerDialog
          user={linkingUser}
          globalTargets={globalTargets}
          busy={busy}
          onCancel={() => setLinkingUser(null)}
          onLink={(targetId) => {
            onLinkOfficer(linkingUser.uid, targetId);
            setLinkingUser(null);
          }}
        />
      ) : null}

      {runView ? <RunResultsDialog run={runView} busy={busy} onClose={onCloseRun} /> : null}

      {managingGroup ? (
        <GroupManagerDialog
          key={managingGroup.id}
          group={managingGroup}
          campaign={campaign}
          campaignState={campaignState}
          events={events}
          history={groupHistory}
          onViewRun={onViewRun}
          joinCode={managingCode}
          joinsOpen={managingJoinsOpen}
          members={members}
          participation={participation}
          targets={targets}
          criteria={criteria}
          results={results}
          activeGlobals={activeGlobals}
          busy={busy}
          inviteCopied={copied === `link:${managingCode?.id ?? ""}`}
          codeCopied={copied === `code:${managingCode?.id ?? ""}`}
          onCopyInvite={() => { if (managingCode) void copyInvite(managingCode.id); }}
          onCopyCode={() => { if (managingCode) void copyValue(managingCode.id, `code:${managingCode.id}`); }}
          onRenameGroup={onRenameGroup}
          onSetVisibility={(visibility) => onSetGroupVisibility(managingGroup.id, visibility)}
          onSetJoinsOpen={(active) => onSetGroupJoinsOpen(managingGroup.id, active)}
          onSelectEvent={onSelectEvent}
          onStateChange={onStateChange}
          onAddPlaceholder={onAddPlaceholder}
          onRemovePlaceholder={onRemovePlaceholder}
          onSetLeader={onSetLeader}
          onRemoveMember={onRemoveMember}
          onRedo={(reason) => onRedoGroup(managingGroup.id, reason)}
          onClose={() => setManagingId(null)}
        />
      ) : null}
    </>
  );
}
