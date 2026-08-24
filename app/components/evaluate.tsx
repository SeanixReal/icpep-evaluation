"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Icon } from "./icons";
import { initials, prefersReducedMotion } from "./shell";
import { useModalDialog } from "./use-modal-dialog";
import { rowAtPoint, useEdgeAutoScroll } from "./use-edge-autoscroll";
import type {
  BallotAnswers,
  CampaignStatus,
  CampaignTarget,
  CampaignParticipant,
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
  // Draft is the state a group sits in between being made and being opened,
  // which is most of its life. "Not open yet" says it is waiting on somebody
  // rather than that it went wrong.
  return { label: "Not open yet", className: "chip" };
}

export function GroupsDashboard({
  groups,
  publicGroups,
  joiningId,
  error,
  onOpen,
  onJoin,
  onJoinPublic,
}: {
  groups: readonly GroupMembershipWithId[];
  /** Groups anybody may join, minus the ones they are already in. */
  publicGroups: readonly { id: string; name: string; memberCount: number }[];
  joiningId: string;
  error: string;
  onOpen: (groupId: string) => void;
  onJoin: () => void;
  onJoinPublic: (groupId: string) => void;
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

      {/* Groups that need no code. Listing them is the point: a chapter-wide
          group nobody can find is a code group with extra steps. */}
      {publicGroups.length > 0 ? (
        <div className="panel" style={{ marginTop: 16 }}>
          <div className="panel-head">
            <div>
              <h2>Groups you can join</h2>
            </div>
            <span className="chip">{publicGroups.length}</span>
          </div>
          {/* Shaped like the cards above, because it is the same kind of
              thing: a group, its size, and the one action available on it.
              A roster row put the name, a chip and a button in one line and
              the name -- the only part anybody reads -- lost. */}
          <div className="panel-body join-list">
            {publicGroups.map((group) => (
              <div className="join-card" key={group.id}>
                <span className="group-card-mark" aria-hidden="true">{group.name.slice(0, 1).toUpperCase()}</span>
                <span className="join-card-body">
                  <strong>{group.name}</strong>
                  <span>{group.memberCount} {group.memberCount === 1 ? "person" : "people"}</span>
                </span>
                <button
                  className="btn btn--sm"
                  type="button"
                  disabled={Boolean(joiningId)}
                  onClick={() => onJoinPublic(group.id)}
                >
                  {joiningId === group.id ? "Joining…" : "Join"}
                </button>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </>
  );
}

/**
 * Whether one person has answered yet, as a chip.
 *
 * Four states rather than a tick and a blank, because "has not answered" and
 * "cannot answer" are different problems and only one of them is chased. A
 * placeholder is a name somebody typed before its person had an account: a
 * ballot is keyed by an Auth UID and that row has none, so no amount of
 * reminding will produce one until it is claimed.
 *
 * Never a score. This says that somebody answered, never what they said.
 */
export function rosterParticipationChip(
  participation: CampaignParticipant["participation"],
): { label: string; className: string; note: string } {
  if (participation === "submitted") {
    return { label: "Submitted", className: "chip chip--ok", note: "Their answers are in." };
  }
  if (participation === "in-progress") {
    return { label: "Started", className: "chip chip--warn", note: "They have begun but not sent it." };
  }
  if (participation === "joined-late") {
    return {
      label: "Joined after this opened",
      className: "chip",
      note: "The roster had already frozen, so this run is not theirs to answer and nobody is scoring them in it. They are included in the next one.",
    };
  }
  if (participation === "cannot-vote") {
    return {
      label: "Nobody linked",
      className: "chip",
      note: "A name waiting for its person. It is scored like anybody else and can never answer until somebody claims it.",
    };
  }
  return { label: "Not started", className: "chip", note: "They have not opened it." };
}

/**
 * Everyone who has not answered, as a spreadsheet.
 *
 * Participation, never a score. This says who to remind and nothing about what
 * anybody said, which is the same line the roster chips already draw.
 *
 * It separates the two reasons somebody is missing, because they are not the
 * same fact and only one is a person's own doing: an account that has not
 * opened it, and a name on the roster with no account behind it that could not
 * answer if it wanted to. A list that mixed them would ask somebody to chase a
 * placeholder.
 */
/** The one-line summary above a roster: how many are in, how many are left. */
export function ParticipationSummary({ people }: { people: readonly CampaignParticipant[] }) {
  const voters = people.filter((person) =>
    person.participation !== "cannot-vote" && person.participation !== "joined-late");
  const submitted = voters.filter((person) => person.participation === "submitted").length;
  const started = voters.filter((person) => person.participation === "in-progress").length;
  const waiting = people.length - voters.length;
  if (people.length === 0) return null;
  return (
    <p className="table-note">
      <strong>{submitted}</strong> of {voters.length} submitted
      {started ? ` · ${started} started` : ""}
      {voters.length > 0 && submitted >= voters.length ? " · everyone has answered" : ""}
      {waiting ? ` · ${waiting} not answering this one` : ""}
    </p>
  );
}

export function RosterPanel({
  members,
  frozen,
  orderLocked = frozen,
  title,
  ownerUid,
  participation,
  manageable = false,
  busy = false,
  onRemove,
  onTransfer,
  onRemovePlaceholder,
  onAddPlaceholder,
  onReorder,
}: {
  members: readonly CommitteeMemberWithId[];
  frozen: boolean;
  /** Open and paused runs keep their current order; a closed run may arrange
   *  the live roster for the next event without rewriting frozen targets. */
  orderLocked?: boolean;
  title?: string;
  ownerUid?: string | null;
  /** Who has answered. Given to a leader and an administrator, nobody else. */
  participation?: readonly CampaignParticipant[];
  /** Leader-only controls. Members see the same roster without them. */
  manageable?: boolean;
  busy?: boolean;
  onRemove?: (uid: string, displayName: string) => void;
  onTransfer?: (uid: string, displayName: string) => void;
  onRemovePlaceholder?: (memberId: string, displayName: string) => void;
  onAddPlaceholder?: (displayName: string) => void;
  /** Absent, or frozen, means the order is not the caller's to change. */
  onReorder?: (memberIds: readonly string[]) => Promise<void>;
}) {
  const [carrying, setCarrying] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const carryingRef = useRef<string | null>(null);
  const overRef = useRef<string | null>(null);
  const [optimisticOrder, setOptimisticOrder] = useState<readonly string[] | null>(null);
  const canReorder = Boolean(onReorder) && manageable && !orderLocked && members.length > 1;
  const membersById = new Map(members.map((member) => [member.uid, member]));
  const optimisticIds = new Set(optimisticOrder ?? []);
  const orderedMembers = optimisticOrder
    ? [
      ...optimisticOrder.flatMap((id) => {
        const member = membersById.get(id);
        return member ? [member] : [];
      }),
      ...members.filter((member) => !optimisticIds.has(member.uid)),
    ]
    : members;

  // The row moves as soon as it is dropped. The parent reloads the server's
  // authoritative order before this promise settles; on failure, clearing the
  // optimistic list puts the unchanged roster back on screen.
  const commitOrder = (ids: readonly string[]) => {
    if (!onReorder) return;
    setOptimisticOrder([...ids]);
    void onReorder(ids).finally(() => setOptimisticOrder(null));
  };

  /** One row lifted out and put back where it was dropped, never a swap. */
  const moveTo = (fromUid: string, toUid: string) => {
    const ids = orderedMembers.map((member) => member.uid);
    const from = ids.indexOf(fromUid);
    const to = ids.indexOf(toUid);
    if (from < 0 || to < 0 || from === to) return ids;
    ids.splice(to, 0, ids.splice(from, 1)[0]);
    return ids;
  };
  const step = (index: number, delta: number) => {
    const ids = orderedMembers.map((member) => member.uid);
    const target = index + delta;
    if (target < 0 || target >= ids.length) return ids;
    [ids[index], ids[target]] = [ids[target], ids[index]];
    return ids;
  };

  /** Pointer Events cover mouse, pen and touch; native drag events do not. */
  const pointAtMember = (clientX: number, clientY: number) => {
    const carried = carryingRef.current;
    if (!carried) return;
    const next = rowAtPoint(clientX, clientY, ".roster-row[data-member-id]")?.dataset.memberId ?? null;
    if (!next || next === carried || next === overRef.current) return;
    overRef.current = next;
    setOver(next);
  };

  /* A roster is longer than a screen, so a drag has to be able to travel. */
  const rosterScroll = useEdgeAutoScroll(pointAtMember);

  const finishMemberDrag = () => {
    rosterScroll.stop();
    const carried = carryingRef.current;
    const target = overRef.current;
    carryingRef.current = null;
    overRef.current = null;
    setCarrying(null);
    setOver(null);
    if (carried && target && carried !== target) commitOrder(moveTo(carried, target));
  };
  return (
    <div className="panel">
      <div className="panel-head">
        <div>
          <h2>{title ?? "Roster"}</h2>
          {frozen && orderLocked
            ? <p>Locked for this event, including the order people are scored in.</p>
            : frozen && canReorder
              ? <p>This event stays locked. Reorder the live roster for the next event.</p>
              : canReorder ? <p>Drag a row to change the order people are scored in.</p> : null}
        </div>
        <span className="chip">{members.length} {members.length === 1 ? "person" : "people"}</span>
      </div>
      {manageable && onAddPlaceholder ? (
        <div className="panel-body panel-body--rule-below">
          <AddPlaceholderForm busy={busy} onAdd={onAddPlaceholder} />
        </div>
      ) : null}
      {members.length === 0 ? (
        <div className="empty">
          <h2>Nobody has joined yet</h2>
          <p>Share the group code, or add people who have not signed in yet.</p>
        </div>
      ) : (
        <>
        {participation?.length ? (
          <div className="roster-foot">
            <ParticipationSummary people={participation} />
          </div>
        ) : null}
        <div className="roster">
          {orderedMembers.map((member, index) => (
            <div
              className="roster-row"
              key={member.uid}
              data-member-id={member.uid}
              data-dragging={carrying === member.uid ? "true" : undefined}
              data-drop-target={over === member.uid && carrying !== member.uid ? "true" : undefined}
            >
              {canReorder ? (
                /* Dragging is the quick way and cannot be the only way, so the
                   same handle takes the arrow keys for keyboard users. */
                <span
                  className="drag-handle"
                  role="button"
                  tabIndex={busy ? -1 : 0}
                  aria-label={`Drag to reorder ${member.displayName}. Position ${index + 1} of ${orderedMembers.length}. Use the arrow keys.`}
                  onPointerDown={(event) => {
                    if (busy || (event.pointerType === "mouse" && event.button !== 0)) return;
                    event.preventDefault();
                    carryingRef.current = member.uid;
                    overRef.current = member.uid;
                    setCarrying(member.uid);
                    setOver(member.uid);
                    rosterScroll.begin(event.currentTarget, event.currentTarget.closest(".roster"));
                    event.currentTarget.setPointerCapture(event.pointerId);
                  }}
                  onPointerMove={(event) => rosterScroll.update(event.clientX, event.clientY)}
                  onPointerUp={(event) => {
                    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
                      event.currentTarget.releasePointerCapture(event.pointerId);
                    }
                    finishMemberDrag();
                  }}
                  onPointerCancel={finishMemberDrag}
                  onKeyDown={(event) => {
                    const delta = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
                    if (delta === 0 || busy) return;
                    event.preventDefault();
                    commitOrder(step(index, delta));
                  }}
                >
                  <Icon name="grip" size={17} />
                </span>
              ) : null}
              <span className="avatar" aria-hidden="true">{initials(member.displayName)}</span>
              <strong>{member.displayName}</strong>
              {/* Leadership and position are different things: `position` is
                  member/president/execom and is "member" for most leaders, so
                  showing it unconditionally labelled the leader "Member". */}
              {member.uid === ownerUid ? <span className="chip chip--accent">Leader</span> : null}
              {member.placeholder ? <span className="chip chip--warn">Not signed in yet</span> : null}
              {/* Only where somebody is entitled to it. A member looking at
                  the same roster sees names and positions and nothing about
                  who has answered. */}
              {(() => {
                const state = participation?.find((person) => person.uid === member.uid);
                if (!state) return null;
                const chip = rosterParticipationChip(state.participation);
                return <span className={chip.className} title={chip.note}>{chip.label}</span>;
              })()}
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
        </>
      )}
    </div>
  );
}

/**
 * Asks whoever just arrived which of the waiting names is theirs.
 *
 * An exact match used to be claimed silently, which was tidy and wrong: the
 * person never learned that a place on the roster was already being scored on
 * their behalf, and a wrong guess was invisible until somebody noticed the
 * duplicate. It asks instead, with the likely answer marked, and takes no for
 * an answer.
 */
export function ClaimNameDialog({
  groupName,
  placeholders,
  likelyId,
  busy,
  onClaim,
  onDecline,
}: {
  groupName: string;
  placeholders: readonly CommitteeMemberWithId[];
  likelyId: string | null;
  busy: boolean;
  onClaim: (memberId: string) => void;
  onDecline: () => void;
}) {
  const dialogRef = useModalDialog<HTMLDivElement>({ onClose: onDecline, busy });

  return (
    <div className="dialog-backdrop" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget && !busy) onDecline();
    }}>
      <div ref={dialogRef} tabIndex={-1} className="dialog" role="dialog" aria-modal="true" aria-labelledby="claim-name-title" aria-describedby="claim-name-description">
        <div className="dialog-head">
          <div>
            <h2 id="claim-name-title">Which one are you?</h2>
            <p id="claim-name-description">
              {groupName} was set up before you signed in, and these names are waiting to be
              claimed. Taking yours means the scores people give it are yours.
            </p>
          </div>
        </div>
        <div className="dialog-body">
          <div className="roster">
            {placeholders.map((person) => (
              <div className="roster-row" key={person.uid}>
                <span className="avatar" aria-hidden="true">{initials(person.displayName)}</span>
                <strong>{person.displayName}</strong>
                {person.uid === likelyId ? <span className="chip chip--accent">Looks like you</span> : null}
                <span className="user-actions">
                  <button
                    className={person.uid === likelyId ? "btn btn--primary btn--sm" : "btn btn--sm"}
                    type="button"
                    disabled={busy}
                    onClick={() => onClaim(person.uid)}
                  >
                    That&apos;s me
                  </button>
                </span>
              </div>
            ))}
          </div>
        </div>
        <div className="dialog-foot dialog-foot--split">
          {/* Declining is not a dead end: they joined with the code, so they
              are already in the group under their own name. Saying so stops
              it reading as the only way in. */}
          <span className="caption--sm">
            You have already joined as yourself.
          </span>
          <button className="btn" type="button" disabled={busy} onClick={onDecline}>
            None of these are me
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Asks a member to confirm leaving a group's roster.
 */
export function LeaveGroupDialog({
  groupName,
  busy,
  onConfirm,
  onCancel,
}: {
  groupName: string;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const dialogRef = useModalDialog<HTMLDivElement>({ onClose: onCancel, busy });

  return (
    <div
      className="dialog-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onCancel();
      }}
    >
      <div ref={dialogRef} tabIndex={-1} className="dialog" role="dialog" aria-modal="true" aria-labelledby="leave-group-title" aria-describedby="leave-group-description">
        <div className="dialog-head">
          <div>
            <h2 id="leave-group-title">Leave {groupName}?</h2>
            <p id="leave-group-description">
              You will be removed from this group&apos;s roster. If you change your mind, you will need the group code or invite link to join again.
            </p>
          </div>
          <button
            className="dialog-close"
            type="button"
            aria-label="Close"
            disabled={busy}
            onClick={onCancel}
          >
            <Icon name="close" size={16} />
          </button>
        </div>
        <div className="dialog-foot dialog-foot--split">
          <button
            className="btn"
            type="button"
            disabled={busy}
            onClick={onCancel}
          >
            Stay in group
          </button>
          <button
            className="btn btn--danger"
            type="button"
            disabled={busy}
            onClick={onConfirm}
          >
            {busy ? "Leaving…" : "Leave group"}
          </button>
        </div>
      </div>
    </div>
  );
}

export function AddPlaceholderForm({ busy, onAdd }: { busy: boolean; onAdd: (displayName: string) => void }) {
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
  noun,
  value,
  busy,
  onRename,
}: {
  /** The field's accessible name, as a noun phrase: "Event name". */
  label: string;
  /** What the button says it renames: "event". Separate from the label
   *  because reusing that made every one of these read "Rename event name". */
  noun: string;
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
        Rename {noun}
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
  const dialogRef = useModalDialog<HTMLDivElement>({
    onClose: onCancel,
    busy,
    initialFocus: confirmationRef,
  });

  return (
    <div className="dialog-backdrop" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget && !busy) onCancel();
    }}>
      <div ref={dialogRef} tabIndex={-1} className="dialog" role="dialog" aria-modal="true" aria-labelledby="roster-confirm-title" aria-describedby="roster-confirm-description">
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
 * Asks what went wrong before running an event again.
 *
 * A redo replaces a run people have already answered, so the reason is not
 * paperwork: it is what an administrator reads to decide, and what tells
 * anybody looking at the superseded run later why it was set aside. The
 * dialog says plainly that nothing is deleted, because the fear of losing the
 * old answers is the thing that stops people fixing an obvious mistake.
 */
export function RedoReasonDialog({
  groupName,
  eventTitle,
  needsApproval,
  busy,
  onCancel,
  onConfirm,
}: {
  groupName: string;
  eventTitle: string;
  /** A leader is asking; an administrator is deciding. */
  needsApproval: boolean;
  busy: boolean;
  onCancel: () => void;
  onConfirm: (reason: string) => void;
}) {
  const [reason, setReason] = useState("");
  const reasonRef = useRef<HTMLInputElement>(null);
  const dialogRef = useModalDialog<HTMLDivElement>({ onClose: onCancel, busy, initialFocus: reasonRef });
  const ready = reason.trim().length >= 3;

  return (
    <div className="dialog-backdrop" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget && !busy) onCancel();
    }}>
      <div ref={dialogRef} tabIndex={-1} className="dialog" role="dialog" aria-modal="true" aria-labelledby="redo-title">
        <form onSubmit={(event) => { event.preventDefault(); if (ready) onConfirm(reason); }}>
          <div className="dialog-head">
            <div>
              <h2 id="redo-title">{needsApproval ? "Ask to run this again" : "Run this event again"}</h2>
              <p>{groupName} · {eventTitle}</p>
            </div>
          </div>
          <div className="dialog-body">
            <p className="notice notice--info">
              {needsApproval
                ? "An administrator decides. If they agree, this group starts the event again with a fresh roster."
                : "This group starts the event again with a fresh roster, and you open it as usual."}
            </p>
            <label className="field">
              <span>What needs correcting?</span>
              <input
                ref={reasonRef}
                className="input"
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                placeholder="Two members were missing from the roster."
                minLength={3}
                maxLength={300}
                required
              />
              <small>Kept with the run, so anybody looking at it later knows why.</small>
            </label>
            {/* The one thing worth saying twice. A redo that destroyed the old
                answers would make this a decision nobody wants to take. */}
            <p className="notice notice--info">
              Nothing is deleted. The run being replaced keeps every answer it was given, and an
              administrator can still read it.
            </p>
          </div>
          <div className="dialog-foot">
            <button className="btn" type="button" onClick={onCancel} disabled={busy}>Cancel</button>
            <button className="btn btn--primary" type="submit" disabled={busy || !ready}>
              {busy ? "Sending…" : needsApproval ? "Send request" : "Run it again"}
            </button>
          </div>
        </form>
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
  isPublic,
  onSetVisibility,
  onRequestRedo,
  redoPending = false,
  verified = false,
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
  isPublic: boolean;
  onSetVisibility: (visibility: "public" | "code") => void;
  /** Absent until the roster has been frozen; there is nothing to redo before. */
  onRequestRedo?: (reason: string) => void;
  redoPending?: boolean;
  /** False until an administrator has confirmed this is a real committee. */
  verified?: boolean;
}) {
  const [confirmingRoster, setConfirmingRoster] = useState(false);
  const [askingRedo, setAskingRedo] = useState(false);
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
        <div className="page-actions">
          <InlineRename label="Group name" noun="group" value={groupName} busy={busy} onRename={onRenameGroup} />
          <span className="chip chip--accent">Leader</span>
        </div>
      </div>
      {joinCode ? (
        <div className="panel-body panel-body--rule-below">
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
            {/* Both options on screen, one of them lit. A single button
                labelled "Public" cannot say whether that is the state it is
                in or the state it would move to, and the answer decides who
                can find the group. */}
            <span className="segmented" role="group" aria-label="Who can join this group">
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
      <div className="panel-body panel-body--rule-below">
        {/* An event is chapter-wide, so a group joins one only once somebody
            has confirmed it is a real committee. Saying so is better than a
            control that fails: a selector that 403s teaches somebody the app
            is broken, while this teaches them who to ask. */}
        {!verified ? (
          <div className="field">
            <span>Evaluation event</span>
            <p className="notice notice--info" role="status">
              This group hasn&apos;t been verified yet, so it can&apos;t run a chapter event.
              Ask an administrator to verify it. Everything else works meanwhile: share the code,
              build the roster, add people who haven&apos;t signed in.
            </p>
          </div>
        ) : (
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
        )}
        {needsEvent ? (
          <p className="notice notice--error" role="alert" style={{ marginTop: 10 }}>
            {verified
              ? "Choose an evaluation event and press Use event before opening."
              : "This group must be verified by an administrator before it can open an event."}
          </p>
        ) : null}
      </div>
      {finished ? (
        <div className="panel-body">
          <p className="notice notice--info" role="status">
            This evaluation is closed. Select another event above to run this group again.
          </p>
        </div>
      ) : (
        // The action and the sentence explaining it, on one line that uses the
        // width. As a lone card it sat in a 340px box with the rest of the
        // panel empty beside it, which read as an unfinished row rather than
        // the thing this panel is for.
        <div className="panel-foot">
          <p>{control.note}</p>
          <button
            className="btn btn--primary"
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
            {control.label}
          </button>
        </div>
      )}
      {progress ? (
        <p className="table-note">
          <strong>{progress.submitted}</strong> of {progress.eligible} submitted
          {progress.started > progress.submitted ? ` · ${progress.started - progress.submitted} in progress` : ""}
        </p>
      ) : null}
      {/* Only once the roster has been frozen. Before that the roster is still
          editable, so the fix is to correct it rather than to start over. */}
      {frozen && !finished && onRequestRedo ? (
        <p className="table-note">
          {redoPending ? (
            <>An administrator has been asked to run this event again. Nothing changes until they answer.</>
          ) : (
            <>
              Opened with the wrong roster?{" "}
              <button className="btn btn--ghost btn--sm" type="button" disabled={busy} onClick={() => setAskingRedo(true)}>
                Ask to run it again
              </button>
            </>
          )}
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
    {askingRedo && onRequestRedo ? (
      <RedoReasonDialog
        groupName={groupName}
        eventTitle={events.find((event) => event.id === currentEventId)?.title ?? "This event"}
        needsApproval
        busy={busy}
        onCancel={() => setAskingRedo(false)}
        onConfirm={(reason) => {
          setAskingRedo(false);
          onRequestRedo(reason);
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
  // This person, and then everybody. Moving on is gated by the first: leaving
  // someone half-scored and discovering it at the end means walking back
  // through the roster to find them. The second is what the submit needs.
  const remainingHere = criteria.reduce(
    (missing, criterion) => missing + (typeof answers[target.id]?.[criterion.id] === "number" ? 0 : 1), 0);
  const scaleTop = criteria[0]?.max ?? 5;
  const unanswered = targets.reduce((total, person) => total + criteria.reduce(
    (missing, criterion) => missing + (typeof answers[person.id]?.[criterion.id] === "number" ? 0 : 1), 0), 0);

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
      // Measured from where the two boxes actually are, not from offsetLeft.
      // offsetLeft is relative to the nearest positioned ancestor rather than
      // the scroll container, so on a desktop -- where the sidebar and the
      // page margin push the panel across -- it carried an offset that had
      // nothing to do with this strip, and the active person ended up a third
      // of a screen off and out of sight. A phone hid the bug: with the
      // sidebar off-canvas that offset was zero.
      const box = strip.getBoundingClientRect();
      const item = current.getBoundingClientRect();
      const delta = (item.left + item.width / 2) - (box.left + box.width / 2);
      // The centring itself is not optional -- the person being scored has to
      // be on screen -- so reduced motion takes the glide, not the result.
      const glide = settled.current && !prefersReducedMotion();
      strip.scrollBy({ left: delta, behavior: glide ? "smooth" : "auto" });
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
            {/* One line, because three stacked lines above the first score
                spent a quarter of a phone screen before any scoring. The
                scale legend rides with the meta rather than competing with
                the name for the same row: numbers alone do not say which way
                they run, and a scale read backwards is worse than none. */}
            <p>
              {/* The position is on this person's card in the strip directly
                  above, so on a phone it is the line that goes rather than
                  the legend nobody can infer. */}
              <span className="meta-position">{targetTitle(target)} · </span>
              person {targetIndex + 1} of {targets.length}
              <span className="scale-key"> · 1 lowest, {scaleTop} highest</span>
            </p>
          </div>
        </div>

        <table className="table score-table">
          <caption className="sr-only">Scores for {target.displayName}. Nothing is filled in; pick a score for each.</caption>
          <thead>
            <tr>
              <th scope="col">#</th>
              <th scope="col">Criteria</th>
              <th scope="col">Score</th>
            </tr>
          </thead>
          <tbody>
            {criteria.map((criterion, index) => {
              const score = answers[target.id]?.[criterion.id] ?? null;
              const isChanged = changed.has(scoreKey(target.id, criterion.id));
              return (
                <tr key={criterion.id}>
                  <td>{index + 1}</td>
                  <th scope="row">{criterion.label}</th>
                  <td>
                    <ScoreChoice
                      key={`${target.id}-${criterion.id}`}
                      label={criterion.label}
                      value={score}
                      max={criterion.max}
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
      {remainingHere > 0 ? (
        <div className="panel-body panel-body--rule-above">
          <p className="notice notice--info" role="status">
            {remainingHere} {remainingHere === 1 ? "criterion" : "criteria"} left for {target.displayName}.
          </p>
        </div>
      ) : last ? (
        <div className="panel-body panel-body--rule-above">
          {unanswered > 0 ? (
            <p className="notice notice--info" role="status" style={{ marginBottom: 10 }}>
              {unanswered} {unanswered === 1 ? "score is" : "scores are"} still empty, on other
              people. Use the row above to go back to them.
            </p>
          ) : null}
          <label className="check-inline">
            <input
              type="checkbox"
              checked={acknowledged}
              onChange={(event) => setAcknowledged(event.target.checked)}
              disabled={disabled}
            />
            <span>I&apos;ve checked my scores. They can&apos;t be changed after this.</span>
          </label>
          <p className="table-note">
            Your responses are never linked to your name. Results are shown only as averages after at least 3 people submit.
          </p>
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
            disabled={disabled || !acknowledged || submitting || unanswered > 0}
          >
            <Icon name="lock" size={16} />
            {submitting ? "Sending…" : "Submit evaluation"}
          </button>
        ) : (
          <button
            className="btn btn--primary"
            type="button"
            onClick={onNext}
            disabled={disabled || remainingHere > 0}
          >
            Next
            <Icon name="arrow-right" size={16} />
          </button>
        )}
      </div>
    </div>
  );
}

/**
 * Pick a score, the way you pick an answer.
 *
 * This was a scale you swiped: ten numbers on a track, one centred, the rest
 * arriving by momentum. It read well and cost a gesture per criterion, which
 * on five criteria across ten people is fifty deliberate swipes. Five options
 * side by side are read at a glance and taken with one tap, and the whole
 * scale is visible at once rather than inferred from what is on screen.
 *
 * The scale comes from the criterion, not from here, so a campaign frozen on
 * 1-10 keeps offering ten and a new one offers five.
 */
function ScoreChoice({
  label,
  value,
  max,
  changed,
  disabled,
  onCommit,
}: {
  label: string;
  value: number | null;
  max: number;
  changed: boolean;
  disabled: boolean;
  onCommit: (score: number) => void;
}) {
  const options = Array.from({ length: Math.max(2, Math.min(10, max)) }, (_, index) => index + 1);
  return (
    <div
      className={changed ? "score-choice score-choice--changed" : "score-choice"}
      role="radiogroup"
      aria-label={label}
    >
      {options.map((score) => {
        const selected = score === value;
        return (
          <button
            key={score}
            type="button"
            className="score-choice-option"
            role="radio"
            aria-checked={selected}
            aria-label={score === 1
              ? `1, lowest`
              : score === options.length
                ? `${score}, highest`
                : `${score} out of ${options.length}`}
            // One tab stop for the row, then the arrows move within it, which
            // is how a radio group is expected to behave. With nothing chosen
            // yet the first option takes the stop, or the row would be
            // unreachable by keyboard.
            tabIndex={selected || (value == null && score === 1) ? 0 : -1}
            disabled={disabled}
            onClick={() => onCommit(score)}
            onKeyDown={(event) => {
              if (disabled) return;
              const last = options.length;
              if (event.key === "ArrowRight" || event.key === "ArrowDown") {
                event.preventDefault();
                onCommit(score === last ? 1 : score + 1);
              } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
                event.preventDefault();
                onCommit(score === 1 ? last : score - 1);
              } else if (event.key === "Home") {
                event.preventDefault();
                onCommit(1);
              } else if (event.key === "End") {
                event.preventDefault();
                onCommit(last);
              }
            }}
          >
            {score}
          </button>
        );
      })}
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

/** Your own history, in the second person. See rosterParticipationChip for
 *  the same question asked about somebody else. */
function ownHistoryChip(entry: MemberEvaluationHistoryEntry): { label: string; className: string } {
  if (entry.participation === "submitted") return { label: "Answered", className: "chip chip--ok" };
  if (entry.participation === "in-progress") return { label: "In progress", className: "chip chip--warn" };
  if (entry.participation === "joined-late") return { label: "Joined later", className: "chip" };
  if (entry.status === "open") return { label: "Waiting for you", className: "chip chip--accent" };
  // Nobody could have answered an event that has not opened. Marking it "not
  // answered" contradicts the row's own note and reads as a mark against
  // somebody who has not been given anything to do yet.
  if (entry.status === "draft" || entry.status === "scheduled") {
    return { label: "Not open yet", className: "chip" };
  }
  return { label: "Not answered", className: "chip" };
}

function participationNote(entry: MemberEvaluationHistoryEntry): string {
  if (entry.participation === "submitted") {
    const when = formatMoment(entry.submittedAt);
    return when ? `You submitted on ${when}.` : "You submitted this one.";
  }
  if (entry.participation === "in-progress") return "Your scores are saved but not sent.";
  if (entry.participation === "joined-late") return "This opened before you joined. You will be included next time.";
  if (entry.status === "open") return "Open now. Your scores haven't been sent.";
  if (entry.status === "draft" || entry.status === "scheduled") return "Hasn't opened yet.";
  const opened = formatMoment(entry.openedAt);
  return opened ? `Opened ${opened} and closed without your scores.` : "Closed without your scores.";
}

/**
 * The events that ran while this member was in the group, and what they did
 * about each one. A group is reused across events, so without this list a
 * member's own past disappears the moment the leader selects the next event.
 *
 * The list stops where their membership starts. Rows for evaluations that
 * closed before they joined are somebody else's record, and counting them
 * unanswered here is an accusation the member could never have answered.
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
          <p>Events since you joined, and what you sent for each.</p>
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
            const chip = ownHistoryChip(entry);
            return (
              <li className="history-row" key={entry.campaignId}>
                <span
                  className={entry.participation === "submitted" ? "history-mark history-mark--done" : "history-mark"}
                  aria-hidden="true"
                >
                  <Icon name={entry.participation === "submitted" ? "check" : entry.participation === "joined-late" ? "lock" : "score"} size={15} />
                </span>
                <span className="history-body">
                  {/* Before an event is chosen the campaign carries the
                      group's own name, which reads in a history as an event
                      that never happened. */}
                  <strong>{entry.eventId ? entry.title : "No event selected yet"}</strong>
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
