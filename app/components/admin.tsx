"use client";

import { Fragment, useState, type FormEvent } from "react";
import { Icon } from "./icons";
import { AddPlaceholderForm, InlineRename, positionLabel, RosterConfirmationDialog, statusChip, targetTitle } from "./evaluate";
import { csvFilename, downloadCsv, toCsv, type CsvValue } from "../../lib/csv";
import { isJoinCodeUsable } from "../../lib/evaluation";
import { useModalDialog } from "./use-modal-dialog";
import { buildGroupInviteUrl } from "../../lib/invites";
import type {
  AdminUserRecord,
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
  RubricCriterion,
} from "../../lib/types";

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
    <div className="dialog-backdrop" role="presentation" onMouseDown={(event) => {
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
  currentUid,
  busy,
  onSetAdmin,
  onRemoveFromGroup,
  onLinkOfficer,
}: {
  users: readonly AdminUserRecord[];
  truncated: boolean;
  degraded: boolean;
  errorCode: string;
  currentUid: string;
  busy: boolean;
  onSetAdmin: (uid: string, admin: boolean) => void;
  onRemoveFromGroup: (uid: string, groupId: string, active: boolean) => void;
  onLinkOfficer: (user: AdminUserRecord) => void;
}) {
  const [search, setSearch] = useState("");
  const needle = search.trim().toLowerCase();

  /** Why this account's access cannot be changed, or null when it can. */
  const adminToggleBlocked = (user: AdminUserRecord): string | null => {
    if (user.uid === currentUid) return "You cannot change your own access.";
    if (degraded) return "Sign-in details are unavailable.";
    if (!user.signedInEver) return "They have not signed in yet.";
    return null;
  };
  const shown = needle
    ? users.filter((user) => user.displayName.toLowerCase().includes(needle) ||
        user.email.toLowerCase().includes(needle) ||
        user.groups.some((group) => group.groupName.toLowerCase().includes(needle)))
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
        <table className="table">
          <thead>
            <tr>
              <th scope="col">Person</th>
              <th scope="col">Groups</th>
              <th scope="col">Access</th>
              <th scope="col"><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            {shown.map((user) => (
              <tr key={user.uid}>
                <th scope="row">
                  <span className="user-cell">
                    <strong>{user.displayName}</strong>
                    <span>{user.email}</span>
                  </span>
                </th>
                <td>
                  {user.groups.length === 0 ? (
                    <span className="chip">No groups</span>
                  ) : (
                    <span className="user-groups">
                      {user.groups.map((group) => (
                        <span className={group.active ? "chip" : "chip chip--muted"} key={group.groupId}>
                          {group.groupName}
                          {group.role === "leader" ? " · leads" : ""}
                          {group.active ? "" : " · removed"}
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
                <td>
                  <span className="user-actions">
                    <button className="btn btn--sm" type="button" disabled={busy} onClick={() => onLinkOfficer(user)}>
                      <Icon name="link" size={14} />
                      {user.globalTargetId ? "Change link" : "Link"}
                    </button>
                    {/* A disabled control that does not say why is a dead end.
                        Each reason is a different thing to do about it: wait,
                        ask somebody else, get them to sign in, or fix the
                        service account. */}
                    <button
                      className="btn btn--sm"
                      type="button"
                      disabled={busy || Boolean(adminToggleBlocked(user))}
                      title={adminToggleBlocked(user) ?? undefined}
                      onClick={() => onSetAdmin(user.uid, !user.admin)}
                    >
                      {user.admin ? "Revoke admin" : "Make admin"}
                    </button>
                    {adminToggleBlocked(user) ? (
                      <span className="user-cell"><span>{adminToggleBlocked(user)}</span></span>
                    ) : null}
                    {user.groups.filter((group) => group.active && group.role !== "leader").map((group) => (
                      <button
                        className="btn btn--danger btn--sm"
                        type="button"
                        key={group.groupId}
                        disabled={busy}
                        onClick={() => onRemoveFromGroup(user.uid, group.groupId, false)}
                      >
                        Remove from {group.groupName}
                      </button>
                    ))}
                    {user.groups.filter((group) => !group.active).map((group) => (
                      <button
                        className="btn btn--sm"
                        type="button"
                        key={group.groupId}
                        disabled={busy}
                        onClick={() => onRemoveFromGroup(user.uid, group.groupId, true)}
                      >
                        Restore to {group.groupName}
                      </button>
                    ))}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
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

export function AdminConsole({
  groups,
  joinCodes,
  selectedGroupId,
  campaign,
  campaignState,
  targets,
  members,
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
  onSelectEvent,
  onLoadEventResults,
  onRenameGroup,
  onSetUserAdmin,
  onSetUserMembership,
  onLinkOfficer,
  onArchiveGroup,
}: {
  groups: readonly CommitteeRecord[];
  joinCodes: readonly JoinCodeRecord[];
  selectedGroupId: string | null;
  campaign: CampaignRecord | null;
  campaignState: CampaignStatus;
  targets: readonly CampaignTarget[];
  members: readonly CommitteeMemberWithId[];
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
  onReorderGlobalTargets: (ids: readonly string[]) => void;
  onCreateEvent: (title: string) => void;
  onRenameEvent: (eventId: string, title: string) => void;
  onSetEventDeadline: (eventId: string, endsAt: Date | null) => void;
  onArchiveEvent: (eventId: string, archived: boolean) => void;
  onCloseEvent: (eventId: string) => void;
  onAddPlaceholder: (displayName: string) => void;
  onRemovePlaceholder: (memberId: string, displayName: string) => void;
  onSetLeader: (uid: string, displayName: string) => void;
  onSelectEvent: (eventId: string) => void;
  onLoadEventResults: (eventId: string) => void;
  onRenameGroup: (name: string) => void;
  onSetUserAdmin: (uid: string, admin: boolean) => void;
  onSetUserMembership: (uid: string, groupId: string, active: boolean) => void;
  onLinkOfficer: (uid: string, targetId: string | null) => void;
  onArchiveGroup: (groupId: string, archived: boolean) => void;
}) {
  const [groupName, setGroupName] = useState("");
  const [publicGroup, setPublicGroup] = useState(false);
  const [personName, setPersonName] = useState("");
  const [personTitle, setPersonTitle] = useState("");
  const [personEmail, setPersonEmail] = useState("");
  const [eventTitle, setEventTitle] = useState("");
  const [eventChoice, setEventChoice] = useState<{ groupId: string; eventId: string } | null>(null);
  const [resultsEvent, setResultsEvent] = useState("");
  const [copied, setCopied] = useState("");
  const [confirmingRoster, setConfirmingRoster] = useState(false);
  const [linkingUser, setLinkingUser] = useState<AdminUserRecord | null>(null);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
  const [cohortPage, setCohortPage] = useState(0);

  const selectedGroup = groups.find((group) => group.id === selectedGroupId) ?? null;
  const selectedEvent = selectedGroup
    ? eventChoice?.groupId === selectedGroup.id ? eventChoice.eventId : selectedGroup.currentEventId ?? ""
    : "";
  const selectedCode = joinCodes.find((code) =>
    code.committeeId === selectedGroupId && isJoinCodeUsable(code));
  const status = statusChip(campaignState);
  const activeGlobals = globalTargets.filter((person) => person.active).length;

  /** The whole list with one person shifted, which is what the route takes. */
  const moveGlobalTarget = (index: number, delta: number) => {
    const ids = globalTargets.map((person) => person.id);
    const target = index + delta;
    if (target < 0 || target >= ids.length) return ids;
    [ids[index], ids[target]] = [ids[target], ids[index]];
    return ids;
  };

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
    downloadCsv(
      csvFilename(selectedGroup?.name ?? "Group", campaign?.title ?? "", "results"),
      toCsv(rows),
    );
  };

  /**
   * Club-wide officers for one event. Criterion IDs can differ between the
   * groups that scored the same officer, so the columns are the union of the
   * labels actually reported rather than one group's rubric.
   */
  /**
   * Everyone the event scored, in one file: the officers pooled across every
   * group, then each group's own people. Criterion columns come from the
   * officers, whose rubric is the one shared across groups; a member's
   * breakdown belongs to their group's own export, where the criteria are
   * that group's.
   */
  const exportEventResults = () => {
    if (!eventResults) return;
    const labels = [...new Set(eventResults.people.flatMap((person) =>
      person.criteria.map((criterion) => criterion.label)))];
    const criteriaByPerson = new Map(eventResults.people.map((person) =>
      [person.globalTargetId, new Map(person.criteria.map((criterion) => [criterion.label, criterion]))]));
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
      </div>

      {error ? <p className="notice notice--error" role="alert">{error}</p> : null}

      <div className="panel">
        <div className="panel-head">
          <div>
            <h2>Events</h2>
            <p>Create an event once, then each reusable group selects it.</p>
          </div>
          <span className="chip">{events.length}</span>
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
        {events.length ? (
          <div className="roster">
            {events.map((event) => (
              <div className="roster-row" key={event.id}>
                <span className="user-cell">
                  <strong>{event.title}</strong>
                  <span>{deadlineNote(event)}</span>
                </span>
                {event.active ? null : <span className="chip">Archived</span>}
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
                    onClick={() => onArchiveEvent(event.id, event.active)}
                  >
                    {event.active ? "Archive" : "Restore"}
                  </button>
                </span>
              </div>
            ))}
          </div>
        ) : null}
        <div className="panel-body panel-body--rule-above">
          <form className="inline-form" onSubmit={(event) => { event.preventDefault(); if (resultsEvent) onLoadEventResults(resultsEvent); }}>
            <label className="field">
              <span>Global officer results</span>
              <select className="select" value={resultsEvent} onChange={(event) => setResultsEvent(event.target.value)} required>
                <option value="">Select an event</option>
                {events.map((event) => <option key={event.id} value={event.id}>{event.title}</option>)}
              </select>
            </label>
            <button className="btn" type="submit">View results</button>
          </form>
          {eventResults && eventResults.eventId === resultsEvent ? (
            <div className="event-results">
              <p className="table-note">
                <strong>{eventResults.eventTitle}</strong> · {eventResults.uniqueRespondentCount ?? "Hidden"} unique respondents · one response per Google account
              </p>
              {/* The overall average is the result; the ten criteria behind it
                  are detail, so they open per person instead of filling the
                  table with ten rows each. */}
              {eventResults.people.length ? (
                <>
                  <div className="panel-body" style={{ paddingInline: 0 }}>
                    <button className="btn btn--sm" type="button" onClick={exportEventResults}>
                      <Icon name="copy" size={14} />
                      Export to spreadsheet
                    </button>
                  </div>
                  <table className="table">
                    <thead>
                      <tr>
                        <th scope="col">Officer</th><th scope="col">Responses</th>
                        <th scope="col">Overall average</th>
                        <th scope="col"><span className="sr-only">Criteria</span></th>
                      </tr>
                    </thead>
                    <tbody>{eventResults.people.map((person) => {
                      const open = expanded.has(person.globalTargetId);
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
                              <button
                                className="btn btn--ghost btn--sm"
                                type="button"
                                aria-expanded={open}
                                onClick={() => toggleExpanded(person.globalTargetId)}
                              >
                                {open ? "Hide criteria" : "Criteria"}
                              </button>
                            </td>
                          </tr>
                          {open ? (
                            <tr className="detail-row">
                              <td colSpan={4}>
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
                              </td>
                            </tr>
                          ) : null}
                        </Fragment>
                      );
                    })}</tbody>
                  </table>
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
                  <div className="page-actions" style={{ padding: "12px 0 4px" }}>
                    <strong style={{ fontSize: "0.875rem" }}>{cohorts[page]?.name}</strong>
                    <span className="chip">{cohorts[page]?.people.length} {cohorts[page]?.people.length === 1 ? "person" : "people"}</span>
                    {cohorts.length > 1 ? (
                      <span className="user-actions">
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
                  <table className="table">
                    <thead>
                      <tr>
                        <th scope="col">Person</th><th scope="col">Group</th>
                        <th scope="col">Responses</th><th scope="col">Overall average</th>
                      </tr>
                    </thead>
                    <tbody>{(cohorts[page]?.people ?? []).map((person) => (
                      <tr key={`${person.kind}-${person.id}`}>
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
                      </tr>
                    ))}</tbody>
                  </table>
                </>
              ) : null}
              {eventResults.suppressed ? <p className="notice notice--info">Averages remain hidden until at least {eventResults.minimumRespondents} unique respondents submit.</p> : null}
            </div>
          ) : null}
        </div>
      </div>

      <div className="panel">
        <div className="panel-head">
          <div>
            <h2>Groups</h2>
          </div>
          <span className="chip">{groups.length}</span>
        </div>
        {groups.length === 0 ? (
          <div className="empty">
            <h2>No groups yet</h2>
            <p>Make one below, then share its code.</p>
          </div>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Group</th>
                <th scope="col">Code</th>
                <th scope="col">Status</th>
                <th scope="col"><span className="sr-only">Select</span></th>
              </tr>
            </thead>
            <tbody>
              {groups.map((group) => {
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
                    <td>{group.active ? "Active" : <span className="chip chip--warn">Archived</span>}</td>
                    <td className="num">
                      <span className="user-actions">
                        <button
                          className="btn btn--sm"
                          type="button"
                          onClick={() => onSelectGroup(group.id)}
                          aria-pressed={group.id === selectedGroupId}
                        >
                          {group.id === selectedGroupId ? "Selected" : "Manage"}
                        </button>
                        <button
                          className={group.active ? "btn btn--danger btn--sm" : "btn btn--sm"}
                          type="button"
                          disabled={busy}
                          onClick={() => onArchiveGroup(group.id, group.active !== false)}
                        >
                          {group.active ? "Archive" : "Restore"}
                        </button>
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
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
        </div>
      </div>

      {selectedGroup ? (
        <>
          <div className="panel">
            <div className="panel-head">
              <div>
                <h2>{selectedGroup.name}</h2>
                <p>{campaign?.rosterFrozenAt ? "Roster is locked." : "Opening locks the roster."}</p>
              </div>
              <span className={status.className}><span className="dot" />{status.label}</span>
            </div>
            <div className="panel-body panel-body--compact">
              <InlineRename label="Group name" noun="group" value={selectedGroup.name} busy={false} onRename={onRenameGroup} />
            </div>
            <div className="panel-body panel-body--rule-below">
              <form className="inline-form" onSubmit={(event) => { event.preventDefault(); if (selectedEvent) onSelectEvent(selectedEvent); }}>
                <label className="field">
                  <span>Evaluation event</span>
                  <select
                    className="select"
                    value={selectedEvent}
                    onChange={(event) => setEventChoice({ groupId: selectedGroup.id, eventId: event.target.value })}
                    required
                  >
                    <option value="">Select an event</option>
                    {events.filter((event) => event.active).map((event) => <option key={event.id} value={event.id}>{event.title}</option>)}
                  </select>
                </label>
                <button className="btn btn--primary" type="submit">Use event</button>
              </form>
              <p className="field"><small>Members and criteria are reused; ratings stay separate for each event.</small></p>
            </div>
            {campaignState === "closed" || campaignState === "archived" ? (
              <div className="panel-body">
                <p className="notice notice--info" role="status">
                  This evaluation is closed. Select another event above to run this group again.
                </p>
              </div>
            ) : (
              <div className="panel-foot">
                <p>{lifecycleControl(campaignState).note}</p>
                <button
                  className="btn btn--primary"
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    const control = lifecycleControl(campaignState);
                    if (control.next === "closed") {
                      if (!window.confirm("Close this evaluation? Nobody can submit afterwards, and it cannot be reopened.")) return;
                      onStateChange("closed");
                      return;
                    }
                    if (!campaign?.rosterFrozenAt) setConfirmingRoster(true);
                    else onStateChange("open");
                  }}
                >
                  {lifecycleControl(campaignState).label}
                </button>
              </div>
            )}
            {/* How many have answered, so closing is a decision rather than a
                guess. It carries no score and names nobody. */}
            {results?.progress ? (
              <p className="table-note">
                <strong>{results.progress.submitted}</strong> of {results.progress.eligible} submitted
                {results.progress.started > results.progress.submitted
                  ? ` · ${results.progress.started - results.progress.submitted} in progress`
                  : ""}
                {results.progress.eligible > 0 && results.progress.submitted >= results.progress.eligible
                  ? " · everyone has answered"
                  : ""}
              </p>
            ) : null}
            {selectedCode ? (
              <p className="table-note">
                Group code <strong>{selectedCode.id}</strong> · {members.length} joined
                {activeGlobals ? ` · ${activeGlobals} club-wide ${activeGlobals === 1 ? "person" : "people"} will be added` : ""}
              </p>
            ) : null}
          </div>

          <div className="panel">
            <div className="panel-head">
              <div>
                <h2>{targets.length ? "People being evaluated" : "People who joined"}</h2>
                <p>{targets.length ? "Locked in when you opened." : "This becomes the list when you open."}</p>
              </div>
              <span className="chip">{targets.length || members.length}</span>
            </div>
            {!targets.length && selectedGroupId ? (
              <div className="panel-body panel-body--rule-below">
                {/* A group can be built before anybody signs in: the names go
                    in here, and each person claims their own when they do. */}
                <AddPlaceholderForm busy={busy} onAdd={onAddPlaceholder} />
              </div>
            ) : null}
            {targets.length ? (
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
            ) : members.length ? (
              <table className="table">
                <thead>
                  <tr>
                    <th scope="col">Name</th><th scope="col">Position</th>
                    <th scope="col"><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody>
                  {members.map((member) => (
                    <tr key={member.uid}>
                      <th scope="row">{member.displayName}</th>
                      <td>
                        {member.placeholder
                          ? <span className="chip chip--warn">Not signed in yet</span>
                          : positionLabel(member.position)}
                        {member.uid === selectedGroup?.ownerUid
                          ? <span className="chip chip--accent" style={{ marginLeft: 6 }}>Leader</span>
                          : null}
                      </td>
                      <td className="num">
                        <span className="user-actions">
                          {/* Only an account can lead: a name waiting to be
                              claimed has nobody behind it to open or close
                              anything. */}
                          {!member.placeholder && member.uid !== selectedGroup?.ownerUid ? (
                            <button
                              className="btn btn--sm"
                              type="button"
                              disabled={busy}
                              onClick={() => onSetLeader(member.uid, member.displayName)}
                            >
                              Make leader
                            </button>
                          ) : null}
                          {member.placeholder ? (
                            <button
                              className="btn btn--danger btn--sm"
                              type="button"
                              disabled={busy}
                              onClick={() => onRemovePlaceholder(member.uid, member.displayName)}
                            >
                              Remove
                            </button>
                          ) : null}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <div className="empty">
                <h2>Nobody has joined</h2>
                <p>Share the code above.</p>
              </div>
            )}
          </div>

          <div className="panel">
            <div className="panel-head">
              <div>
                <h2>Results</h2>
                {/* Individual responses are still never shown. With only a
                    few respondents an average can be worked back to one of
                    them, so this no longer claims otherwise. */}
                <p>Averages only, never individual responses. With few respondents an average can still point to one.</p>
              </div>
              {/* Only worth saying when a threshold was actually configured.
                  The chip used to announce a floor of five that no longer
                  exists, over a table of "Hidden". */}
              {campaign?.minRespondents && campaign.minRespondents > 1
                ? <span className="chip chip--warn">Hidden under {campaign.minRespondents}</span>
                : null}
            </div>
            {results ? (
              <>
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
                {overallByTarget.length ? (
                  <>
                    <div className="panel-body" style={{ paddingBlock: 10 }}>
                      <button className="btn btn--sm" type="button" onClick={exportGroupResults}>
                        <Icon name="copy" size={14} />
                        Export to spreadsheet
                      </button>
                    </div>
                    <table className="table">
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
                          return (
                            <Fragment key={row.targetId}>
                              <tr>
                                <th scope="row">{row.displayName}</th>
                                <td>{row.suppressed ? "Hidden" : row.n ?? "—"}</td>
                                <td className="num">{row.mean == null ? "—" : row.mean.toFixed(2)}</td>
                                <td className="num">
                                  <button
                                    className="btn btn--ghost btn--sm"
                                    type="button"
                                    aria-expanded={open}
                                    onClick={() => toggleExpanded(row.targetId)}
                                  >
                                    {open ? "Hide criteria" : "Criteria"}
                                  </button>
                                </td>
                              </tr>
                              {open ? (
                                <tr className="detail-row">
                                  <td colSpan={4}>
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
                                  </td>
                                </tr>
                              ) : null}
                            </Fragment>
                          );
                        })}
                      </tbody>
                    </table>
                  </>
                ) : <p className="table-note">No scores yet.</p>}
              </>
            ) : <p className="table-note">Results load once the evaluation has been opened.</p>}
          </div>
        </>
      ) : (
        <div className="panel">
          <div className="empty">
            <h2>Pick a group</h2>
            <p>Choose Manage on a group above.</p>
          </div>
        </div>
      )}

      <PeopleDirectory
        users={users}
        truncated={usersTruncated}
        degraded={usersDegraded}
        errorCode={usersErrorCode}
        currentUid={currentUid}
        busy={busy}
        onSetAdmin={onSetUserAdmin}
        onRemoveFromGroup={onSetUserMembership}
        onLinkOfficer={setLinkingUser}
      />

      <div className="panel">
        <div className="panel-head">
          <div>
            <h2>Club-wide people</h2>
            <p>Added to every group&apos;s roster when it opens.</p>
          </div>
          <span className="chip">{activeGlobals} active</span>
        </div>
        {globalTargets.length ? (
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Name</th><th scope="col">Position</th>
                <th scope="col">In every group</th>
                <th scope="col"><span className="sr-only">Order and removal</span></th>
              </tr>
            </thead>
            <tbody>
              {globalTargets.map((person, index) => (
                <tr key={person.id}>
                  <th scope="row">{person.displayName}</th>
                  <td>{person.title ?? positionLabel(person.position)}</td>
                  <td>
                    <button
                      className="btn btn--sm"
                      type="button"
                      aria-pressed={person.active}
                      onClick={() => onToggleGlobalTarget(person.id, !person.active)}
                    >
                      {person.active ? "Yes" : "No"}
                    </button>
                  </td>
                  <td className="num">
                    <span className="user-actions">
                      {/* Buttons rather than dragging: this list is read and
                          reordered on a phone as often as a desktop, and a
                          drag has no keyboard or screen-reader equivalent
                          without building one. */}
                      <button
                        className="btn btn--sm"
                        type="button"
                        disabled={busy || index === 0}
                        aria-label={`Move ${person.displayName} earlier`}
                        onClick={() => onReorderGlobalTargets(moveGlobalTarget(index, -1))}
                      >
                        <Icon name="arrow-left" size={14} />
                      </button>
                      <button
                        className="btn btn--sm"
                        type="button"
                        disabled={busy || index === globalTargets.length - 1}
                        aria-label={`Move ${person.displayName} later`}
                        onClick={() => onReorderGlobalTargets(moveGlobalTarget(index, 1))}
                      >
                        <Icon name="arrow-right" size={14} />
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
            <small>The title is free-form. If an email is provided, that Google account must sign in once before it can be linked. Changes apply to the next event opening.</small>
          </p>
        </div>
      </div>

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

      {confirmingRoster ? (
        <RosterConfirmationDialog
          memberIds={members.map((member) => member.uid)}
          busy={false}
          onCancel={() => setConfirmingRoster(false)}
          onConfirm={() => {
            setConfirmingRoster(false);
            onStateChange("open", members.map((member) => member.uid));
          }}
        />
      ) : null}
    </>
  );
}
