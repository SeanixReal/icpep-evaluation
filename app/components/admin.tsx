"use client";

import { useState, type FormEvent } from "react";
import { Icon } from "./icons";
import { positionLabel, statusChip } from "./evaluate";
import { buildGroupInviteUrl } from "../../lib/invites";
import type {
  CampaignRecord,
  CampaignStatus,
  CampaignTarget,
  CommitteeMemberWithId,
  CommitteeRecord,
  CriterionAggregate,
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
}

const STATE_CONTROLS = [
  { id: "open", label: "Open", note: "People can score and submit." },
  { id: "paused", label: "Pause", note: "Saved scores stay, submitting stops." },
  { id: "closed", label: "Close", note: "Ends the evaluation for good." },
] as const;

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
  error,
  onSelectGroup,
  onCreateGroup,
  onStateChange,
  onAddGlobalTarget,
  onToggleGlobalTarget,
  onRemoveGlobalTarget,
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
  error: string;
  onSelectGroup: (groupId: string) => void;
  onCreateGroup: (name: string) => void;
  onStateChange: (state: "open" | "paused" | "closed") => void;
  onAddGlobalTarget: (input: { displayName: string; position: "president" | "execom" }) => void;
  onToggleGlobalTarget: (targetId: string, active: boolean) => void;
  onRemoveGlobalTarget: (targetId: string) => void;
}) {
  const [groupName, setGroupName] = useState("");
  const [personName, setPersonName] = useState("");
  const [personPosition, setPersonPosition] = useState<"president" | "execom">("execom");
  const [copied, setCopied] = useState("");

  const selectedGroup = groups.find((group) => group.id === selectedGroupId) ?? null;
  const selectedCode = joinCodes.find((code) => code.committeeId === selectedGroupId && code.active)
    ?? joinCodes.find((code) => code.committeeId === selectedGroupId);
  const status = statusChip(campaignState);
  const activeGlobals = globalTargets.filter((person) => person.active).length;

  const submitGroup = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!groupName.trim()) return;
    onCreateGroup(groupName);
    setGroupName("");
  };

  const submitPerson = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!personName.trim()) return;
    onAddGlobalTarget({ displayName: personName, position: personPosition });
    setPersonName("");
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
                    <td>{group.active ? "Active" : "Inactive"}</td>
                    <td className="num">
                      <button
                        className="btn btn--sm"
                        type="button"
                        onClick={() => onSelectGroup(group.id)}
                        aria-pressed={group.id === selectedGroupId}
                      >
                        {group.id === selectedGroupId ? "Selected" : "Manage"}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        <div className="panel-body" style={{ borderTop: "1px solid var(--line)" }}>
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
            <div className="admin-grid">
              {STATE_CONTROLS.map((control) => (
                <button
                  key={control.id}
                  className="state-btn"
                  type="button"
                  aria-pressed={campaignState === control.id}
                  disabled={campaignState === control.id}
                  onClick={() => onStateChange(control.id)}
                >
                  <strong>{control.label}</strong>
                  <small>{control.note}</small>
                </button>
              ))}
            </div>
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
            {targets.length ? (
              <table className="table">
                <thead>
                  <tr><th scope="col">Name</th><th scope="col">Position</th><th scope="col">Source</th></tr>
                </thead>
                <tbody>
                  {targets.map((target) => (
                    <tr key={target.id}>
                      <th scope="row">{target.displayName}</th>
                      <td>{positionLabel(target.role)}</td>
                      <td>{target.metadata?.source === "global" ? "Club-wide" : "This group"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : members.length ? (
              <table className="table">
                <thead>
                  <tr><th scope="col">Name</th><th scope="col">Position</th></tr>
                </thead>
                <tbody>
                  {members.map((member) => (
                    <tr key={member.uid}>
                      <th scope="row">{member.displayName}</th>
                      <td>{positionLabel(member.position)}</td>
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
                <p>Averages only. No score is tied to who gave it.</p>
              </div>
              <span className="chip chip--warn">Hidden under {campaign?.minRespondents ?? 5}</span>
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
                {results.aggregates.length ? (
                  <table className="table">
                    <thead>
                      <tr>
                        <th scope="col">Person</th><th scope="col">Criterion</th>
                        <th scope="col">Responses</th><th scope="col">Average</th>
                      </tr>
                    </thead>
                    <tbody>
                      {results.aggregates.map((row) => {
                        const target = targets.find((item) => item.id === row.targetId);
                        const criterion = criteria.find((item) => item.id === row.criterionId);
                        return (
                          <tr key={`${row.targetId}-${row.criterionId}`}>
                            <th scope="row">{target?.displayName ?? "—"}</th>
                            <td>{criterion?.label ?? row.criterionId}</td>
                            <td>{row.suppressed ? "Hidden" : row.n ?? "—"}</td>
                            <td className="num">{row.suppressed || row.mean == null ? "—" : row.mean.toFixed(1)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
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
                <th scope="col">In every group</th><th scope="col"><span className="sr-only">Remove</span></th>
              </tr>
            </thead>
            <tbody>
              {globalTargets.map((person) => (
                <tr key={person.id}>
                  <th scope="row">{person.displayName}</th>
                  <td>{positionLabel(person.position)}</td>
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
                    <button className="btn btn--danger btn--sm" type="button" onClick={() => onRemoveGlobalTarget(person.id)}>
                      Remove
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <div className="empty">
            <h2>No club-wide people</h2>
            <p>Add your president and ExeCom here.</p>
          </div>
        )}
        <div className="panel-body" style={{ borderTop: "1px solid var(--line)" }}>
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
            <label className="field" style={{ flex: "0 1 160px" }}>
              <span>Position</span>
              <select
                className="select"
                value={personPosition}
                onChange={(event) => setPersonPosition(event.target.value === "president" ? "president" : "execom")}
              >
                <option value="execom">ExeCom</option>
                <option value="president">President</option>
              </select>
            </label>
            <button className="btn btn--primary" type="submit">
              <Icon name="plus" size={16} />
              Add person
            </button>
          </form>
          <p className="field" style={{ marginTop: 10 }}>
            <small>Applies the next time a group opens. Open rounds keep the list they froze.</small>
          </p>
        </div>
      </div>
    </>
  );
}
