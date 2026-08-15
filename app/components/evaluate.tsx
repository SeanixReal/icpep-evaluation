"use client";

import { useEffect, useRef, useState } from "react";
import { Icon } from "./icons";
import type {
  BallotAnswers,
  CampaignStatus,
  CampaignTarget,
  CommitteeMemberWithId,
  GroupMembershipWithId,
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
  onOpen,
  onJoin,
}: {
  groups: readonly GroupMembershipWithId[];
  onOpen: (groupId: string) => void;
  onJoin: () => void;
}) {
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Your groups</h1>
        </div>
        <button className="btn" type="button" onClick={onJoin}>
          <Icon name="plus" size={16} />
          Join a group
        </button>
      </div>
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
}: {
  members: readonly CommitteeMemberWithId[];
  frozen: boolean;
  title?: string;
}) {
  return (
    <div className="panel">
      <div className="panel-head">
        <div>
          <h2>{title ?? "Roster"}</h2>
          {frozen ? <p>Locked for this round.</p> : null}
        </div>
        <span className="chip">{members.length} {members.length === 1 ? "person" : "people"}</span>
      </div>
      {members.length === 0 ? (
        <div className="empty">
          <h2>Nobody has joined yet</h2>
          <p>Share the group code.</p>
        </div>
      ) : (
        <div className="roster">
          {members.map((member) => (
            <div className="roster-row" key={member.uid}>
              <span className="avatar" aria-hidden="true">{member.displayName.slice(0, 1).toUpperCase()}</span>
              <strong>{member.displayName}</strong>
              <span className="chip">{positionLabel(member.position)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * The group leader's controls, shown inside their own group. Leaders open,
 * pause, and close their evaluation without waiting for an administrator.
 */
export function LeaderPanel({
  status,
  frozen,
  joined,
  progress,
  joinCode,
  busy,
  onStateChange,
  onCopyInvite,
  onCopyCode,
  inviteCopied,
  codeCopied,
}: {
  status: CampaignStatus;
  frozen: boolean;
  joined: number;
  progress: { eligible: number; started: number; submitted: number } | null;
  joinCode: string | null;
  busy: boolean;
  onStateChange: (state: "open" | "paused" | "closed") => void;
  onCopyInvite: () => void;
  onCopyCode: () => void;
  inviteCopied: boolean;
  codeCopied: boolean;
}) {
  const controls = [
    { id: "open", label: status === "paused" ? "Resume" : "Open", note: "People can score and submit." },
    { id: "paused", label: "Pause", note: "Saved scores stay, submitting stops." },
    { id: "closed", label: "Close", note: "Ends the evaluation for good." },
  ] as const;
  return (
    <div className="panel">
      <div className="panel-head">
        <div>
          <h2>You lead this group</h2>
          <p>{frozen ? "The roster is locked for this round." : "Opening locks the roster as it stands."}</p>
        </div>
        <span className="chip chip--accent">Leader</span>
      </div>
      {joinCode ? (
        <div className="panel-body" style={{ borderBottom: "1px solid var(--line)" }}>
          <div className="code-row">
            <code className="code">{joinCode}</code>
            <button className="btn btn--primary" type="button" onClick={onCopyInvite}>
              <Icon name="link" size={16} />
              {inviteCopied ? "Link copied" : "Copy invite link"}
            </button>
            <button className="btn" type="button" onClick={onCopyCode}>
              <Icon name="copy" size={14} />
              {codeCopied ? "Code copied" : "Copy code"}
            </button>
            <span style={{ color: "var(--muted)", fontSize: "0.8125rem" }}>
              {joined} {joined === 1 ? "person has" : "people have"} joined
            </span>
          </div>
        </div>
      ) : null}
      <div className="admin-grid">
        {controls.map((control) => (
          <button
            key={control.id}
            className="state-btn"
            type="button"
            aria-pressed={status === control.id}
            disabled={busy || status === control.id || (control.id !== "open" && status !== "open" && status !== "paused")}
            onClick={() => onStateChange(control.id)}
          >
            <strong>{control.label}</strong>
            <small>{control.note}</small>
          </button>
        ))}
      </div>
      {progress ? (
        <p className="table-note">
          <strong>{progress.submitted}</strong> of {progress.eligible} submitted
          {progress.started > progress.submitted ? ` · ${progress.started - progress.submitted} in progress` : ""}
        </p>
      ) : null}
    </div>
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
  onOpenPicker,
  onPrevious,
  onNext,
  onReview,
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
  onOpenPicker: (criterion: RubricCriterion, trigger: HTMLButtonElement) => void;
  onPrevious: () => void;
  onNext: () => void;
  onReview: () => void;
}) {
  const touchStart = useRef<number | null>(null);
  const changedHere = criteria.filter((criterion) => changed.has(scoreKey(target.id, criterion.id))).length;
  const last = targetIndex === targets.length - 1;

  return (
    <div className="panel">
      <div className="people" role="tablist" aria-label="People to score">
        {targets.map((person, index) => {
          const count = criteria.filter((criterion) => changed.has(scoreKey(person.id, criterion.id))).length;
          return (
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
              <span>{count ? `${count} changed` : positionLabel(person.role)}</span>
            </button>
          );
        })}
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
            <p>{positionLabel(target.role)} · person {targetIndex + 1} of {targets.length}</p>
          </div>
          <span className={changedHere ? "chip chip--accent" : "chip"}>
            {changedHere ? `${changedHere} changed` : "All 10s"}
          </span>
        </div>

        <table className="table score-table">
          <caption className="sr-only">Scores for {target.displayName}. Every score starts at 10.</caption>
          <thead>
            <tr>
              <th scope="col">#</th>
              <th scope="col">Criteria</th>
              <th scope="col">Score</th>
            </tr>
          </thead>
          <tbody>
            {criteria.map((criterion, index) => {
              const score = answers[target.id]?.[criterion.id] ?? 10;
              const isChanged = changed.has(scoreKey(target.id, criterion.id));
              return (
                <tr key={criterion.id}>
                  <td>{index + 1}</td>
                  <th scope="row">
                    {criterion.label}
                    {isChanged ? <small className="changed-note">changed from 10</small> : null}
                  </th>
                  <td>
                    <button
                      className={isChanged ? "score-btn score-btn--changed" : "score-btn"}
                      type="button"
                      disabled={disabled}
                      onClick={(event) => onOpenPicker(criterion, event.currentTarget)}
                      aria-label={`${criterion.label}: ${score} out of 10. ${isChanged ? "Changed." : "Default."}`}
                    >
                      {score}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {disabled ? <p className="table-note" role="status">{disabledMessage}</p> : null}

      <div className="sheet-foot">
        <button className="btn" type="button" onClick={onPrevious} disabled={targetIndex === 0}>
          <Icon name="arrow-left" size={16} />
          Back
        </button>
        <span className="save-state" aria-live="polite">
          {saveState === "saving" ? "Saving…" : saveState === "saved" ? "Saved" : saveState === "error" ? "Not saved" : ""}
        </span>
        <button className="btn btn--primary" type="button" onClick={last ? onReview : onNext} disabled={disabled}>
          {last ? "Review" : "Next"}
          <Icon name="arrow-right" size={16} />
        </button>
      </div>
    </div>
  );
}

export function ScorePicker({
  criterion,
  value,
  onCancel,
  onSet,
}: {
  criterion: RubricCriterion;
  value: number;
  onCancel: () => void;
  onSet: (score: number) => void;
}) {
  const [draft, setDraft] = useState(value);
  const selectRef = useRef<HTMLSelectElement>(null);

  useEffect(() => {
    selectRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); onCancel(); }
      else if (event.key === "ArrowUp" || event.key === "ArrowRight") { event.preventDefault(); setDraft((score) => Math.min(10, score + 1)); }
      else if (event.key === "ArrowDown" || event.key === "ArrowLeft") { event.preventDefault(); setDraft((score) => Math.max(1, score - 1)); }
      else if (event.key === "Enter") { event.preventDefault(); onSet(draft); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [draft, onCancel, onSet]);

  return (
    <div className="dialog-backdrop" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onCancel();
    }}>
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="picker-title" aria-describedby="picker-prompt">
        <div className="dialog-head">
          <div>
            <h2 id="picker-title">{criterion.label}</h2>
            <p id="picker-prompt">{criterion.prompt}</p>
          </div>
        </div>
        <div className="dialog-body">
          <div className="wheel">
            <button className="step" type="button" aria-label="Lower the score" onClick={() => setDraft((score) => Math.max(1, score - 1))}>−</button>
            <span className="wheel-value" aria-live="polite">{draft}</span>
            <button className="step" type="button" aria-label="Raise the score" onClick={() => setDraft((score) => Math.min(10, score + 1))}>+</button>
          </div>
          <div className="scale-row"><span>1 · needs work</span><span>10 · excellent</span></div>
          <label className="field">
            <span>Score</span>
            <select
              ref={selectRef}
              className="select"
              value={draft}
              onChange={(event) => setDraft(Number(event.target.value))}
              aria-label={`Score for ${criterion.label}`}
            >
              {Array.from({ length: 10 }, (_, index) => index + 1).map((score) => (
                <option key={score} value={score}>{score}</option>
              ))}
            </select>
          </label>
        </div>
        <div className="dialog-foot">
          <button className="btn" type="button" onClick={onCancel}>Cancel</button>
          <button className="btn btn--primary" type="button" onClick={() => onSet(draft)}>Set score</button>
        </div>
      </div>
    </div>
  );
}

export function ReviewPanel({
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
  changed: ReadonlySet<string>;
  acknowledged: boolean;
  setAcknowledged: (value: boolean) => void;
  onBack: () => void;
  onSubmit: () => void;
  submitting: boolean;
  error: string;
}) {
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Check your scores</h1>
          <p>You changed {changed.size} of {targets.length * criteria.length}. The rest are 10.</p>
        </div>
      </div>
      {error ? <p className="notice notice--error" role="alert">{error}</p> : null}
      {targets.map((target) => (
        <div className="panel" key={target.id}>
          <div className="panel-head">
            <h2>{target.displayName}</h2>
            <span className="chip">{positionLabel(target.role)}</span>
          </div>
          <table className="table score-table">
            <tbody>
              {criteria.map((criterion, index) => {
                const score = answers[target.id]?.[criterion.id] ?? 10;
                const isChanged = changed.has(scoreKey(target.id, criterion.id));
                return (
                  <tr key={criterion.id}>
                    <td>{index + 1}</td>
                    <th scope="row">{criterion.label}</th>
                    <td className="num" style={isChanged ? { color: "var(--accent)", fontWeight: 700 } : undefined}>{score}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ))}
      <div className="panel">
        <div className="panel-body" style={{ display: "grid", gap: 14 }}>
          <div className="check">
            <input
              id="ack"
              type="checkbox"
              checked={acknowledged}
              onChange={(event) => setAcknowledged(event.target.checked)}
            />
            <label htmlFor="ack">
              I checked every score.
              <small>You can&apos;t change this after you send it.</small>
            </label>
          </div>
          <div className="btn-row" style={{ justifyContent: "space-between" }}>
            <button className="btn" type="button" onClick={onBack}>
              <Icon name="arrow-left" size={16} />
              Back to scoring
            </button>
            <button className="btn btn--primary" type="button" disabled={!acknowledged || submitting} onClick={onSubmit}>
              <Icon name="lock" size={16} />
              {submitting ? "Sending…" : "Submit ballot"}
            </button>
          </div>
        </div>
      </div>
    </>
  );
}

export function DonePanel({ groupName, onBack }: { groupName: string; onBack: () => void }) {
  return (
    <div className="panel">
      <div className="done">
        <span className="done-mark"><Icon name="check" size={24} /></span>
        <h1>Ballot submitted</h1>
        <p>Your scores for {groupName} are in. Nobody sees them next to your name.</p>
        <button className="btn" type="button" onClick={onBack}>Back to your groups</button>
      </div>
    </div>
  );
}
