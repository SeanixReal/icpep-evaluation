"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Icon } from "./icons";
import { initials } from "./shell";
import { DEFAULT_SCORE } from "../../lib/evaluation";
import type {
  BallotAnswers,
  CampaignStatus,
  CampaignTarget,
  CommitteeMemberWithId,
  EventRecord,
  GroupMembershipWithId,
  MemberEvaluationHistoryEntry,
  RubricCriterion,
} from "../../lib/types";

export function scoreKey(targetId: string, criterionId: string): string {
  return `${targetId}__${criterionId}`;
}

export function positionLabel(position: string): string {
  if (position === "president") return "President";
  if (position === "execom") return "ExeCom";
  return "Member";
}

export function statusChip(status: CampaignStatus): { label: string; className: string } {
  if (status === "open") return { label: "Open", className: "chip chip--ok" };
  if (status === "paused") return { label: "Paused", className: "chip chip--warn" };
  if (status === "closed") return { label: "Closed", className: "chip" };
  if (status === "archived") return { label: "Archived", className: "chip" };
  if (status === "scheduled") return { label: "Scheduled", className: "chip chip--accent" };
  return { label: "Not started", className: "chip" };
}

export function GroupsDashboard({
  groups,
  error,
  onOpen,
  onJoin,
}: {
  groups: readonly GroupMembershipWithId[];
  error: string;
  onOpen: (groupId: string) => void;
  onJoin: () => void;
}) {
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Your groups</h1>
        </div>
        <div className="page-actions">
          <button className="btn" type="button" onClick={onJoin}>
            <Icon name="plus" size={16} />
            Join a group
          </button>
        </div>
      </div>
      {error ? <p className="notice notice--error" role="alert">{error}</p> : null}
      {groups.length === 0 ? (
        <div className="panel">
          <div className="empty">
            <h2>No groups yet</h2>
            <p>Enter the code your facilitator shared.</p>
            <button className="btn btn--primary" type="button" onClick={onJoin}>Join a group</button>
          </div>
        </div>
      ) : (
        <div className="group-list">
          {groups.map((group) => (
            <button className="group-card" type="button" key={group.groupId} onClick={() => onOpen(group.groupId)}>
              <span className="group-card-mark" aria-hidden="true">{group.groupName.slice(0, 1).toUpperCase()}</span>
              <span className="group-card-body">
                <strong>{group.groupName}</strong>
                <span>{group.role === "leader" ? "You lead this group" : positionLabel(group.position)}</span>
              </span>
              <Icon name="chevron-right" size={18} />
            </button>
          ))}
        </div>
      )}
    </>
  );
}

export function RosterPanel({
  members,
  frozen,
  title,
  ownerUid,
  manageable = false,
  busy = false,
  onRemove,
  onTransfer,
  onRemovePlaceholder,
  onAddPlaceholder,
}: {
  members: readonly CommitteeMemberWithId[];
  frozen: boolean;
  title?: string;
  ownerUid?: string | null;
  /** Leader-only controls. Members see the same roster without them. */
  manageable?: boolean;
  busy?: boolean;
  onRemove?: (uid: string, displayName: string) => void;
  onTransfer?: (uid: string, displayName: string) => void;
  onRemovePlaceholder?: (memberId: string, displayName: string) => void;
  onAddPlaceholder?: (displayName: string) => void;
}) {
  return (
    <div className="panel">
      <div className="panel-head">
        <div>
          <h2>{title ?? "Roster"}</h2>
          {frozen ? <p>Locked for this event.</p> : null}
        </div>
        <span className="chip">{members.length} {members.length === 1 ? "person" : "people"}</span>
      </div>
      {manageable && onAddPlaceholder ? (
        <div className="panel-body" style={{ borderBottom: "1px solid var(--line)" }}>
          <AddPlaceholderForm busy={busy} onAdd={onAddPlaceholder} />
        </div>
      ) : null}
      {members.length === 0 ? (
        <div className="empty">
          <h2>Nobody has joined yet</h2>
          <p>Share the group code, or add people who have not signed in yet.</p>
        </div>
      ) : (
        <div className="roster">
          {members.map((member) => (
            <div className="roster-row" key={member.uid}>
              <span className="avatar" aria-hidden="true">{initials(member.displayName)}</span>
              <strong>{member.displayName}</strong>
              {/* Leadership and position are different things: `position` is
                  member/president/execom and is "member" for most leaders, so
                  showing it unconditionally labelled the leader "Member". */}
              {member.uid === ownerUid ? <span className="chip chip--accent">Leader</span> : null}
              {member.placeholder ? <span className="chip chip--warn">Not signed in yet</span> : null}
              {member.uid !== ownerUid || member.position !== "member" ? (
                <span className="chip">{positionLabel(member.position)}</span>
              ) : null}
              {manageable && member.placeholder ? (
                <span className="user-actions">
                  <button
                    className="btn btn--danger btn--sm"
                    type="button"
                    disabled={busy}
                    onClick={() => onRemovePlaceholder?.(member.uid, member.displayName)}
                  >
                    Remove
                  </button>
                </span>
              ) : manageable && member.uid !== ownerUid ? (
                <span className="user-actions">
                  <button
                    className="btn btn--sm"
                    type="button"
                    disabled={busy}
                    onClick={() => onTransfer?.(member.uid, member.displayName)}
                  >
                    Make leader
                  </button>
                  <button
                    className="btn btn--danger btn--sm"
                    type="button"
                    disabled={busy}
                    onClick={() => onRemove?.(member.uid, member.displayName)}
                  >
                    Remove
                  </button>
                </span>
              ) : null}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Names the leader added before these people signed in, offered to whoever
 * just arrived.
 *
 * Nobody is asked for their name twice. A new member types it once on the way
 * in; if it matches a name waiting here, the claim happens without asking. It
 * is only when the typed name and the roster disagree -- a nickname, a middle
 * initial, a marriage -- that there is a question worth putting to them, and
 * picking an answer renames the profile to match, because the roster name is
 * the one everybody else is already scoring.
 */
export function ClaimNamePanel({
  placeholders,
  busy,
  onClaim,
  onDecline,
}: {
  placeholders: readonly CommitteeMemberWithId[];
  busy: boolean;
  onClaim: (memberId: string) => void;
  onDecline: () => void;
}) {
  return (
    <div className="panel">
      <div className="panel-head">
        <div>
          <h2>Is one of these you?</h2>
          <p>Your leader added these names before you signed in. Picking yours takes over that
            place on the roster, so the scores people have already given it are yours.</p>
        </div>
      </div>
      <div className="roster">
        {placeholders.map((person) => (
          <div className="roster-row" key={person.uid}>
            <span className="avatar" aria-hidden="true">{initials(person.displayName)}</span>
            <strong>{person.displayName}</strong>
            <span className="user-actions">
              <button className="btn btn--primary btn--sm" type="button" disabled={busy} onClick={() => onClaim(person.uid)}>
                That&apos;s me
              </button>
            </span>
          </div>
        ))}
      </div>
      <div className="panel-body">
        <button className="btn btn--ghost btn--sm" type="button" disabled={busy} onClick={onDecline}>
          None of these — I joined with my own name
        </button>
      </div>
    </div>
  );
}

/**
 * Adding somebody who has not signed in. The roster stops waiting on the
 * slowest account, and the person still has to claim their own row before
 * they can score anybody.
 */
function AddPlaceholderForm({ busy, onAdd }: { busy: boolean; onAdd: (displayName: string) => void }) {
  const [name, setName] = useState("");
  return (
    <>
      {/* The hint sits under the form, not inside the field. An inline form
          aligns its controls to the bottom, so a hint inside the label pushed
          the button down past the input it belongs beside. */}
      <form
        className="inline-form"
        onSubmit={(event) => {
          event.preventDefault();
          const normalized = name.trim().replace(/\s+/g, " ");
          if (normalized.length < 2) return;
          onAdd(normalized);
          setName("");
        }}
      >
        <label className="field">
          <span>Add someone who hasn&apos;t signed in</span>
          <input
            className="input"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Jamie Dela Cruz"
            minLength={2}
            maxLength={120}
            required
          />
        </label>
        <button className="btn" type="submit" disabled={busy}>
          <Icon name="plus" size={16} />
          Add person
        </button>
      </form>
      <p className="field" style={{ marginTop: 8 }}>
        <small>They can be scored straight away, and claim this name when they sign in.</small>
      </p>
    </>
  );
}

export function InlineRename({
  label,
  value,
  busy,
  onRename,
}: {
  label: string;
  value: string;
  busy: boolean;
  onRename: (value: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editing) inputRef.current?.focus();
  }, [editing]);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const normalized = draft.trim().replace(/\s+/g, " ");
    if (normalized.length < 2 || normalized === value) {
      setEditing(false);
      setDraft(value);
      return;
    }
    onRename(normalized);
    setEditing(false);
  };

  if (!editing) {
    return (
      <button className="btn btn--ghost btn--sm" type="button" onClick={() => { setDraft(value); setEditing(true); }} disabled={busy}>
        <Icon name="edit" size={14} />
        Rename {label.toLowerCase()}
      </button>
    );
  }

  return (
    <form className="rename-form" onSubmit={submit}>
      <label className="sr-only" htmlFor={`rename-${label.replace(/\s+/g, "-").toLowerCase()}`}>{label}</label>
      <input
        ref={inputRef}
        id={`rename-${label.replace(/\s+/g, "-").toLowerCase()}`}
        className="input input--compact"
        value={draft}
        minLength={2}
        maxLength={120}
        required
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            setDraft(value);
            setEditing(false);
          }
        }}
      />
      <button className="btn btn--primary btn--sm" type="submit" disabled={busy}>Save</button>
      <button className="btn btn--ghost btn--sm" type="button" onClick={() => { setDraft(value); setEditing(false); }}>Cancel</button>
    </form>
  );
}

export function targetTitle(target: Pick<CampaignTarget, "role" | "metadata">): string {
  return target.metadata?.positionTitle?.trim() || positionLabel(target.role);
}

export function RosterConfirmationDialog({
  memberIds,
  busy,
  onCancel,
  onConfirm,
}: {
  memberIds: readonly string[];
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const [confirmed, setConfirmed] = useState(false);
  const confirmationRef = useRef<HTMLInputElement>(null);
  const memberCount = memberIds.length;
  const empty = memberCount === 0;

  useEffect(() => {
    confirmationRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) {
        event.preventDefault();
        onCancel();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onCancel]);

  return (
    <div className="dialog-backdrop" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget && !busy) onCancel();
    }}>
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="roster-confirm-title" aria-describedby="roster-confirm-description">
        <div className="dialog-head">
          <div>
            <h2 id="roster-confirm-title">Confirm the roster</h2>
            <p id="roster-confirm-description">
              Opening freezes the current list. Anyone who joins later will not be included in this event.
            </p>
          </div>
        </div>
        <div className="dialog-body">
          <p className={`notice ${empty ? "notice--error" : "notice--info"}`} role="status">
            {empty
              ? "At least one group member must join before opening."
              : `${memberCount} group ${memberCount === 1 ? "member" : "members"} will be included. Club-wide people are added automatically.`}
          </p>
          <div className="check">
            <input
              ref={confirmationRef}
              id="confirm-roster-complete"
              type="checkbox"
              checked={confirmed}
              disabled={busy || empty}
              onChange={(event) => setConfirmed(event.target.checked)}
            />
            <label htmlFor="confirm-roster-complete">
              I confirm everyone in this group who should participate has joined.
              <small>This confirmation is recorded with the frozen roster.</small>
            </label>
          </div>
        </div>
        <div className="dialog-foot">
          <button className="btn" type="button" onClick={onCancel} disabled={busy}>Go back</button>
          <button className="btn btn--primary" type="button" onClick={onConfirm} disabled={busy || empty || !confirmed}>
            {busy ? "Opening…" : "Confirm and open"}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * The group leader's controls, shown inside their own group. Leaders open,
 * pause, and close their evaluation without waiting for an administrator.
 */
export function LeaderPanel({
  groupName,
  events,
  currentEventId,
  status,
  frozen,
  memberIds,
  progress,
  joinCode,
  joinCodeActive,
  busy,
  onStateChange,
  onToggleJoinCode,
  onCopyInvite,
  onCopyCode,
  inviteCopied,
  codeCopied,
  onRenameGroup,
  onSelectEvent,
}: {
  groupName: string;
  events: readonly EventRecord[];
  currentEventId?: string;
  status: CampaignStatus;
  frozen: boolean;
  memberIds: readonly string[];
  progress: { eligible: number; started: number; submitted: number } | null;
  joinCode: string | null;
  joinCodeActive: boolean;
  busy: boolean;
  onStateChange: (state: "open" | "paused" | "closed", rosterMemberIds?: readonly string[]) => void;
  onToggleJoinCode: (active: boolean) => void;
  onCopyInvite: () => void;
  onCopyCode: () => void;
  inviteCopied: boolean;
  codeCopied: boolean;
  onRenameGroup: (name: string) => void;
  onSelectEvent: (eventId: string) => void;
}) {
  const [confirmingRoster, setConfirmingRoster] = useState(false);
  const [needsEvent, setNeedsEvent] = useState(false);
  const [selectedEvent, setSelectedEvent] = useState("");
  const joined = memberIds.length;
  /**
   * One control, because running an evaluation is one decision made twice:
   * start it, then end it. Three buttons asked a leader to pick a lifecycle
   * state, and pause was the least understood and least used of them.
   *
   * Closing is final — the server refuses to reopen a closed evaluation, and
   * the group runs again by selecting another event — so the button says so
   * and asks before it does it. Resume only ever appears for a campaign an
   * administrator paused.
   */
  const control = status === "open"
    ? { next: "closed" as const, label: "Close evaluation", note: "Ends it for good. Nobody can submit afterwards." }
    : status === "paused"
      ? { next: "open" as const, label: "Resume evaluation", note: "An administrator paused this. People can score again." }
      : { next: "open" as const, label: "Open evaluation", note: "Locks the roster and lets people score and submit." };
  const finished = status === "closed" || status === "archived";
  return (
    <>
    <div className="panel">
      <div className="panel-head">
        <div>
          <h2>You lead this group</h2>
          <p>{frozen ? "The roster is locked for this event." : "Opening locks the roster as it stands."}</p>
        </div>
        <span className="chip chip--accent">Leader</span>
      </div>
      {joinCode ? (
        <div className="panel-body" style={{ borderBottom: "1px solid var(--line)" }}>
          <div className="code-row">
            <code className="code">{joinCode}</code>
            <button className="btn btn--primary" type="button" onClick={onCopyInvite} disabled={!joinCodeActive}>
              <Icon name="link" size={16} />
              {inviteCopied ? "Link copied" : "Copy invite link"}
            </button>
            <button className="btn" type="button" onClick={onCopyCode} disabled={!joinCodeActive}>
              <Icon name="copy" size={14} />
              {codeCopied ? "Code copied" : "Copy code"}
            </button>
            <button className="btn" type="button" disabled={busy} onClick={() => onToggleJoinCode(!joinCodeActive)}>
              <Icon name={joinCodeActive ? "lock" : "plus"} size={14} />
              {joinCodeActive ? "Stop new joins" : "Reopen joining"}
            </button>
            <span style={{ color: "var(--muted)", fontSize: "0.8125rem" }}>
              {joined} {joined === 1 ? "person has" : "people have"} joined
            </span>
          </div>
          {!joinCodeActive ? (
            <p className="field" style={{ marginTop: 10 }}>
              <small>Closed to new joins. People already in the group are unaffected.</small>
            </p>
          ) : null}
        </div>
      ) : null}
      <div className="panel-body panel-body--compact">
        <InlineRename label="Group name" value={groupName} busy={busy} onRename={onRenameGroup} />
      </div>
      <div className="panel-body" style={{ borderBottom: "1px solid var(--line)" }}>
        <form className="inline-form" onSubmit={(event) => {
          event.preventDefault();
          const eventId = selectedEvent || currentEventId;
          if (eventId) onSelectEvent(eventId);
        }}>
          <label className="field">
            <span>Evaluation event</span>
            <select className="select" value={selectedEvent || currentEventId || ""} onChange={(event) => { setSelectedEvent(event.target.value); setNeedsEvent(false); }} required disabled={busy}>
              <option value="">Select an event</option>
              {events.filter((event) => event.active).map((event) => <option key={event.id} value={event.id}>{event.title}</option>)}
            </select>
          </label>
          <button className="btn btn--primary" type="submit" disabled={busy || !(selectedEvent || currentEventId)}>Use event</button>
        </form>
        {needsEvent ? (
          <p className="notice notice--error" role="alert" style={{ marginTop: 10 }}>
            Choose an evaluation event and press Use event before opening.
          </p>
        ) : null}
        <p className="field"><small>Pick a new event after closing the current one. This group and its criteria are reused.</small></p>
      </div>
      {finished ? (
        <div className="panel-body">
          <p className="notice notice--info" role="status">
            This evaluation is closed. Select another event above to run this group again.
          </p>
        </div>
      ) : (
        // One control does not want the three-across track the trio used: an
        // auto-fit grid stretches a lone button the full width of the panel,
        // which reads as a banner rather than something to press.
        <div className="admin-grid admin-grid--single">
          <button
            className="state-btn"
            type="button"
            disabled={busy}
            onClick={() => {
              // Opening without an event is refused by the server anyway. Ask
              // here so the answer arrives before the roster is confirmed,
              // not after.
              if (control.next === "open" && !(selectedEvent || currentEventId)) {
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
            <strong>{control.label}</strong>
            <small>{control.note}</small>
          </button>
        </div>
      )}
      {progress ? (
        <p className="table-note">
          <strong>{progress.submitted}</strong> of {progress.eligible} submitted
          {progress.started > progress.submitted ? ` · ${progress.started - progress.submitted} in progress` : ""}
        </p>
      ) : null}
    </div>
    {confirmingRoster ? (
      <RosterConfirmationDialog
        memberIds={memberIds}
        busy={busy}
        onCancel={() => setConfirmingRoster(false)}
        onConfirm={() => {
          setConfirmingRoster(false);
          onStateChange("open", memberIds);
        }}
      />
    ) : null}
    </>
  );
}

export function ScoreSheet({
  targets,
  target,
  targetIndex,
  criteria,
  answers,
  changed,
  saveState,
  disabled,
  disabledMessage,
  slideFrom,
  onSelectTarget,
  onScoreChange,
  onPrevious,
  onNext,
  onSubmit,
  acknowledged,
  setAcknowledged,
  submitting,
  submitError,
}: {
  targets: readonly CampaignTarget[];
  target: CampaignTarget;
  targetIndex: number;
  criteria: readonly RubricCriterion[];
  answers: BallotAnswers;
  changed: ReadonlySet<string>;
  saveState: "idle" | "saving" | "saved" | "error";
  disabled: boolean;
  disabledMessage: string;
  slideFrom: number;
  onSelectTarget: (index: number) => void;
  onScoreChange: (criterionId: string, score: number) => void;
  onPrevious: () => void;
  onNext: () => void;
  onSubmit: () => void;
  acknowledged: boolean;
  setAcknowledged: (value: boolean) => void;
  submitting: boolean;
  submitError: string;
}) {
  const touchStart = useRef<number | null>(null);
  const peopleRef = useRef<HTMLDivElement>(null);
  /** The first centring jumps; the ones after it glide. */
  const settled = useRef(false);
  const last = targetIndex === targets.length - 1;

  // Keep whoever is being scored in the middle of the strip. Snap alignment
  // handles a swipe; this handles arriving by Next, Back, or a tap on a
  // neighbour, where nothing scrolls on its own.
  useEffect(() => {
    const strip = peopleRef.current;
    const current = strip?.children[targetIndex] as HTMLElement | undefined;
    if (!strip || !current) return;
    // After layout, not during it. On first paint the strip has not been
    // measured yet -- fonts and the roster arrive together -- so a scroll
    // computed here landed on a width that no longer existed and the first
    // person stayed pinned to the left edge.
    const frame = requestAnimationFrame(() => {
      const left = current.offsetLeft - (strip.clientWidth - current.offsetWidth) / 2;
      strip.scrollTo({ left, behavior: settled.current ? "smooth" : "auto" });
      settled.current = true;
    });
    return () => cancelAnimationFrame(frame);
  }, [targetIndex, targets.length]);

  return (
    <div className="panel">
      <div
        ref={peopleRef}
        className="people"
        role="tablist"
        aria-label="People to score"
        onWheel={(event) => {
          const delta = Math.abs(event.deltaY) > Math.abs(event.deltaX) ? event.deltaY : event.deltaX;
          if (delta === 0) return;
          event.currentTarget.scrollLeft += delta;
        }}
      >
        {targets.map((person, index) => (
          <button
            key={person.id}
            className="person"
            type="button"
            role="tab"
            aria-selected={index === targetIndex}
            aria-current={index === targetIndex ? "true" : undefined}
            onClick={() => onSelectTarget(index)}
          >
            <strong>{person.displayName}</strong>
            <span>{targetTitle(person)}</span>
          </button>
        ))}
      </div>

      <div
        className="sheet"
        key={target.id}
        style={{ ["--sheet-from" as string]: `${slideFrom}px` }}
        onTouchStart={(event) => { touchStart.current = event.touches[0]?.clientX ?? null; }}
        onTouchEnd={(event) => {
          if (touchStart.current == null) return;
          const delta = (event.changedTouches[0]?.clientX ?? touchStart.current) - touchStart.current;
          touchStart.current = null;
          if (Math.abs(delta) < 44) return;
          if (delta < 0) onNext(); else onPrevious();
        }}
      >
        <div className="sheet-head">
          <div>
            <h2 tabIndex={-1}>{target.displayName}</h2>
            <p>{targetTitle(target)} · person {targetIndex + 1} of {targets.length}</p>
          </div>
        </div>

        <table className="table score-table">
          <caption className="sr-only">Scores for {target.displayName}. Every score starts at {DEFAULT_SCORE}.</caption>
          <thead>
            <tr>
              <th scope="col">#</th>
              <th scope="col">Criteria</th>
              <th scope="col">Score</th>
            </tr>
          </thead>
          <tbody>
            {criteria.map((criterion, index) => {
              const score = answers[target.id]?.[criterion.id] ?? DEFAULT_SCORE;
              const isChanged = changed.has(scoreKey(target.id, criterion.id));
              return (
                <tr key={criterion.id}>
                  <td>{index + 1}</td>
                  <th scope="row">{criterion.label}</th>
                  <td>
                    <ScoreScroller
                      key={`${target.id}-${criterion.id}`}
                      label={criterion.label}
                      value={score}
                      changed={isChanged}
                      disabled={disabled}
                      onCommit={(nextScore) => onScoreChange(criterion.id, nextScore)}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {disabled ? <p className="table-note" role="status">{disabledMessage}</p> : null}

      {/* The last person is the end of the evaluation. A separate review
          screen re-listed every score somebody had just set, one swipe
          earlier, and asked them to read it again. The tick is the pause
          before something that cannot be undone. */}
      {last ? (
        <div className="panel-body" style={{ borderTop: "1px solid var(--line)" }}>
          <label className="check-inline">
            <input
              type="checkbox"
              checked={acknowledged}
              onChange={(event) => setAcknowledged(event.target.checked)}
              disabled={disabled}
            />
            <span>I&apos;ve checked my scores. They can&apos;t be changed after this.</span>
          </label>
          {submitError ? <p className="notice notice--error" role="alert" style={{ marginTop: 10 }}>{submitError}</p> : null}
        </div>
      ) : null}

      <div className="sheet-foot">
        <button className="btn" type="button" onClick={onPrevious} disabled={targetIndex === 0}>
          <Icon name="arrow-left" size={16} />
          Back
        </button>
        <span className="save-state" aria-live="polite">
          {saveState === "saving" ? "Saving…" : saveState === "saved" ? "Saved" : saveState === "error" ? "Not saved" : ""}
        </span>
        {last ? (
          <button
            className="btn btn--primary"
            type="button"
            onClick={onSubmit}
            disabled={disabled || !acknowledged || submitting}
          >
            <Icon name="lock" size={16} />
            {submitting ? "Sending…" : "Submit evaluation"}
          </button>
        ) : (
          <button className="btn btn--primary" type="button" onClick={onNext} disabled={disabled}>
            Next
            <Icon name="arrow-right" size={16} />
          </button>
        )}
      </div>
    </div>
  );
}

/** The scale is 1-10 and it wraps, so it never runs out in either direction. */
const SCALE_LENGTH = 10;

function wrapScore(score: number): number {
  return ((Math.round(score) - 1) % SCALE_LENGTH + SCALE_LENGTH) % SCALE_LENGTH + 1;
}

function scoreIndex(score: number): number {
  return wrapScore(score) - 1;
}

function ScoreScroller({
  label,
  value,
  changed,
  disabled,
  onCommit,
}: {
  label: string;
  value: number;
  changed: boolean;
  disabled: boolean;
  onCommit: (score: number) => void;
}) {
  const [draft, setDraft] = useState(value);
  const [entry, setEntry] = useState(String(value));
  const scrollerRef = useRef<HTMLDivElement>(null);
  const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const drag = useRef<{ pointerId: number; startX: number; startLeft: number; moved: boolean } | null>(null);
  /** True when the scroll being settled came from a swipe, not from centring. */
  const settledByHand = useRef(false);

  /** Centre the item at `index` within the rendered cycles. */
  const scrollToIndex = (index: number, smooth: boolean) => {
    const scroller = scrollerRef.current;
    const item = scroller?.querySelector<HTMLButtonElement>(`[data-index="${index}"]`);
    if (!scroller || !item) return;
    const left = item.offsetLeft - (scroller.clientWidth - item.offsetWidth) / 2;
    if (smooth) scroller.scrollTo({ left, behavior: "smooth" });
    else scroller.scrollLeft = left;
  };

  useEffect(() => {
    scrollToIndex(SCALE_LENGTH + scoreIndex(value), false);
    return () => {
      if (settleTimer.current) clearTimeout(settleTimer.current);
    };
  }, [value]);

  /**
   * `deliberate` separates a person choosing a number from the control
   * re-centring itself. Tapping the number already showing is still a choice
   * -- somebody looked at this criterion and settled on it, which is what the
   * marked state means -- but the scroll that centres the value on mount must
   * not mark anything, or every row would arrive already marked and each one
   * would cost a draft write.
   */
  const select = (score: number, { smooth = true, deliberate = true } = {}) => {
    // Wrapping, not clamping: one past ten is one, one before one is ten.
    const safe = wrapScore(score);
    setDraft(safe);
    setEntry(String(safe));
    scrollToIndex(SCALE_LENGTH + scoreIndex(safe), smooth);
    if (safe !== value || (deliberate && !changed)) onCommit(safe);
  };

  /** Typed entry only lands when it is a whole number on the scale. */
  const commitEntry = (raw: string) => {
    const parsed = Number(raw);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 10) {
      setEntry(String(draft));
      return;
    }
    select(parsed);
  };

  const settle = () => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const viewportCenter = scroller.scrollLeft + scroller.clientWidth / 2;
    let closestScore = draft;
    let closestDistance = Number.POSITIVE_INFINITY;
    for (const item of scroller.querySelectorAll<HTMLButtonElement>("[data-score]")) {
      const distance = Math.abs(item.offsetLeft + item.offsetWidth / 2 - viewportCenter);
      const score = Number(item.dataset.score);
      if (Number.isInteger(score) && distance < closestDistance) {
        closestScore = score;
        closestDistance = distance;
      }
    }
    // Re-centring on the middle cycle is also what silently returns a swipe
    // that ran into an outer copy, so there is always a full turn of the
    // scale left in either direction.
    select(closestScore, { smooth: false, deliberate: settledByHand.current });
    settledByHand.current = false;
  };

  return (
    <div className={changed ? "score-scroller score-scroller--changed" : "score-scroller"}>
      {/* The frosted track is its own element: backdrop-filter and the edge
          mask fight when they share one box, and the mask is what signals
          there is more scale to swipe into. */}
      <div className="score-scroller-track">
      <div
        ref={scrollerRef}
        className="score-scroller-window"
        role="spinbutton"
        tabIndex={-1}
        aria-label={label}
        aria-valuemin={1}
        aria-valuemax={10}
        aria-valuenow={draft}
        aria-valuetext={`${draft} out of 10`}
        aria-disabled={disabled}
        onKeyDown={(event) => {
          if (disabled) return;
          if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
            event.preventDefault();
            select(draft - 1);
          } else if (event.key === "ArrowRight" || event.key === "ArrowUp") {
            event.preventDefault();
            select(draft + 1);
          } else if (event.key === "Home") {
            event.preventDefault();
            select(1);
          } else if (event.key === "End") {
            event.preventDefault();
            select(10);
          }
        }}
        onScroll={() => {
          if (disabled) return;
          if (settleTimer.current) clearTimeout(settleTimer.current);
          settleTimer.current = setTimeout(settle, 100);
        }}
        onPointerDownCapture={() => { settledByHand.current = true; }}
        onTouchStartCapture={() => { settledByHand.current = true; }}
        onWheel={(event) => {
          // A mouse has no swipe, and a horizontal track ignores a vertical
          // wheel. Up means the next number up, which is the direction the
          // scale runs on screen.
          if (disabled) return;
          const delta = Math.abs(event.deltaY) > Math.abs(event.deltaX) ? -event.deltaY : event.deltaX;
          if (delta === 0) return;
          event.preventDefault();
          select(draft + (delta > 0 ? 1 : -1));
        }}
        onTouchStart={(event) => event.stopPropagation()}
        onTouchEnd={(event) => event.stopPropagation()}
        onPointerDown={(event) => {
          // Touch already pans natively; this is the mouse equivalent.
          if (disabled || event.pointerType === "touch" || event.button !== 0) return;
          const scroller = scrollerRef.current;
          if (!scroller) return;
          drag.current = { pointerId: event.pointerId, startX: event.clientX, startLeft: scroller.scrollLeft, moved: false };
          scroller.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          const state = drag.current;
          const scroller = scrollerRef.current;
          if (!state || !scroller || state.pointerId !== event.pointerId) return;
          const travelled = event.clientX - state.startX;
          // A few pixels of slop, so a click that wobbles still selects the
          // number under the cursor instead of being eaten as a drag.
          if (!state.moved && Math.abs(travelled) < 4) return;
          state.moved = true;
          scroller.scrollLeft = state.startLeft - travelled;
        }}
        onPointerUp={(event) => {
          const state = drag.current;
          drag.current = null;
          if (state?.moved) event.preventDefault();
          scrollerRef.current?.releasePointerCapture(event.pointerId);
        }}
        onPointerCancel={() => { drag.current = null; }}
      >
        {/* Three turns of the scale. The middle one is the real one; the
            copies either side are what the eye and the thumb run into at the
            ends, and settling snaps back to the middle so they never run
            out. */}
        {Array.from({ length: SCALE_LENGTH * 3 }, (_, index) => {
          const score = wrapScore((index % SCALE_LENGTH) + 1);
          const selected = index === SCALE_LENGTH + scoreIndex(draft);
          return (
            <button
              key={index}
              className="score-scroller-number"
              type="button"
              tabIndex={-1}
              aria-hidden="true"
              disabled={disabled}
              data-score={score}
              data-index={index}
              data-selected={selected ? "true" : "false"}
                onPointerUp={(event) => {
                // A tap, not the end of a swipe. Handled on pointerup because
                // a touch that scrolls never produces a click, and the number
                // under the thumb is what the person meant either way.
                if (drag.current?.moved || disabled) return;
                event.preventDefault();
                select(score);
              }}
              onClick={() => {
                if (drag.current?.moved || disabled) return;
                select(score);
              }}
            >
              {score}
            </button>
          );
        })}
      </div>
      </div>
      {/* The readout is also an entry point: somebody who knows the score
          should not have to travel to it. */}
      <input
        className="score-scroller-value"
        type="number"
        inputMode="numeric"
        min={1}
        max={10}
        step={1}
        aria-label={`${label} score`}
        disabled={disabled}
        value={entry}
        onChange={(event) => setEntry(event.target.value)}
        onFocus={(event) => event.currentTarget.select()}
        onBlur={(event) => commitEntry(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            commitEntry((event.target as HTMLInputElement).value);
            return;
          }
          // The readout is the row's single tab stop, so the scale has to be
          // drivable from it. Arrows wrap the same way the track does rather
          // than stopping dead at 1 and 10.
          if (event.key === "ArrowUp" || event.key === "ArrowRight") {
            event.preventDefault();
            select(draft + 1);
          } else if (event.key === "ArrowDown" || event.key === "ArrowLeft") {
            event.preventDefault();
            select(draft - 1);
          }
        }}
      />
    </div>
  );
}

export function DonePanel() {
  return (
    <div className="panel">
      <div className="done">
        <span className="done-mark"><Icon name="check" size={24} /></span>
        <h2>Evaluation submitted</h2>
      </div>
    </div>
  );
}

function formatMoment(value: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleString("en-PH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Manila" });
}

function participationChip(entry: MemberEvaluationHistoryEntry): { label: string; className: string } {
  if (entry.participation === "submitted") return { label: "Answered", className: "chip chip--ok" };
  if (entry.participation === "in-progress") return { label: "In progress", className: "chip chip--warn" };
  if (entry.status === "open") return { label: "Waiting for you", className: "chip chip--accent" };
  return { label: "Not answered", className: "chip" };
}

function participationNote(entry: MemberEvaluationHistoryEntry): string {
  if (entry.participation === "submitted") {
    const when = formatMoment(entry.submittedAt);
    return when ? `You submitted on ${when}.` : "You submitted this one.";
  }
  if (entry.participation === "in-progress") return "Your scores are saved but not sent.";
  if (entry.status === "open") return "Open now. Your scores haven't been sent.";
  if (entry.status === "draft" || entry.status === "scheduled") return "Hasn't opened yet.";
  const opened = formatMoment(entry.openedAt);
  return opened ? `Opened ${opened} and closed without your scores.` : "Closed without your scores.";
}

/**
 * Every event this group has run and what this member did about each one. A
 * group is reused across events, so without this list a member's own past
 * disappears the moment the leader selects the next event.
 */
export function EvaluationHistoryPanel({
  entries,
  loading,
  error,
}: {
  entries: readonly MemberEvaluationHistoryEntry[];
  loading: boolean;
  error: string;
}) {
  const answered = entries.filter((entry) => entry.participation === "submitted").length;
  return (
    <div className="panel">
      <div className="panel-head">
        <div>
          <h2>Your evaluations</h2>
          <p>Events this group has run, and what you sent for each.</p>
        </div>
        <span className="chip">{answered} answered</span>
      </div>
      {error ? (
        <div className="panel-body">
          <p className="notice notice--error" role="alert">{error}</p>
        </div>
      ) : loading && entries.length === 0 ? (
        <p className="table-note" role="status">Loading your evaluations…</p>
      ) : entries.length === 0 ? (
        <div className="empty">
          <h2>Nothing to show yet</h2>
          <p>Events appear here once your leader picks one for this group.</p>
        </div>
      ) : (
        <ul className="history">
          {entries.map((entry) => {
            const chip = participationChip(entry);
            return (
              <li className="history-row" key={entry.campaignId}>
                <span
                  className={entry.participation === "submitted" ? "history-mark history-mark--done" : "history-mark"}
                  aria-hidden="true"
                >
                  <Icon name={entry.participation === "submitted" ? "check" : "score"} size={15} />
                </span>
                <span className="history-body">
                  <strong>{entry.title}</strong>
                  <span>{participationNote(entry)}</span>
                </span>
                {entry.current ? <span className="chip chip--accent">Current event</span> : null}
                <span className={chip.className}>{chip.label}</span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
