"use client";

import { useState } from "react";
import {
  ClaimNameDialog,
  DonePanel,
  EvaluationHistoryPanel,
  GroupsDashboard,
  LeaderPanel,
  RosterConfirmationDialog,
  RosterPanel,
  ScoreSheet,
  scoreKey,
  statusChip,
} from "../components/evaluate";
import { AdminConsole } from "../components/admin";
import { Icon } from "../components/icons";
import { BottomNav, Sidebar, TopBar } from "../components/shell";
import { effectiveCampaignStatus } from "../../lib/evaluation";
import type { BallotAnswers, MemberEvaluationHistoryEntry } from "../../lib/types";
import {
  SAMPLE_GROUP_ID,
  SAMPLE_UID,
  sampleAnswers,
  sampleCampaign,
  sampleCriteria,
  sampleEventResults,
  sampleEvents,
  sampleGlobalTargets,
  sampleGroups,
  sampleHistory,
  sampleJoinCodes,
  sampleMembers,
  sampleParticipation,
  sampleMemberships,
  samplePlaceholders,
  sampleResults,
  sampleTargets,
  sampleUsers,
} from "./sample";

type View = "dashboard" | "group" | "admin";
type GroupView = "roster" | "score" | "done";

/**
 * The real screens, driven by invented data held in this component's state.
 *
 * Every callback mutates local state and stops there. Firebase is never
 * imported, so nothing on this page can read or write a real profile, roster,
 * draft, or ballot however hard it is clicked.
 */
export function DemoWorkbench() {
  const [view, setView] = useState<View>("group");
  const [groupView, setGroupView] = useState<GroupView>("score");
  const [menuOpen, setMenuOpen] = useState(false);
  const [managing, setManaging] = useState(false);
  // Only the three states a leader can drive it to, which is also what the
  // lifecycle control offers.
  const [status, setStatus] = useState<"open" | "paused" | "closed">("open");
  const [answers, setAnswers] = useState<BallotAnswers>(sampleAnswers);
  const [changed, setChanged] = useState<ReadonlySet<string>>(() => new Set());
  const [activeIndex, setActiveIndex] = useState(0);
  const [slideFrom, setSlideFrom] = useState(8);
  const [acknowledged, setAcknowledged] = useState(false);
  const [history, setHistory] = useState<MemberEvaluationHistoryEntry[]>(sampleHistory);
  const [inviteCopied, setInviteCopied] = useState(false);
  const [codeCopied, setCodeCopied] = useState(false);
  const [isPublic, setIsPublic] = useState(false);
  const [dialog, setDialog] = useState<"" | "claim" | "roster">("");
  const [demoGlobalTargets, setDemoGlobalTargets] = useState(sampleGlobalTargets);
  const [demoMembers, setDemoMembers] = useState([...sampleMembers]);

  const campaign = { ...sampleCampaign, status, manualOverride: status === "open" ? null : status };
  const campaignState = effectiveCampaignStatus(campaign);
  const chip = statusChip(campaignState);
  const target = sampleTargets[activeIndex];
  const showLeaderPanel = groupView !== "score" || managing;

  const goToTarget = (index: number) => {
    const clamped = Math.max(0, Math.min(sampleTargets.length - 1, index));
    setSlideFrom(clamped > activeIndex ? 12 : -12);
    setActiveIndex(clamped);
  };

  const setScore = (targetId: string, criterionId: string, score: number) => {
    setAnswers((current) => ({
      ...current,
      [targetId]: { ...(current[targetId] ?? {}), [criterionId]: Math.max(1, Math.min(10, Math.round(score))) },
    }));
    setChanged((current) => new Set(current).add(scoreKey(targetId, criterionId)));
  };

  const submit = () => {
    setGroupView("done");
    setHistory((current) => current.map((entry) => entry.current
      ? { ...entry, participation: "submitted" as const, submittedAt: new Date().toISOString() }
      : entry));
  };

  const reorderDemoMembers = async (ids: readonly string[]) => {
    const byId = new Map(demoMembers.map((member) => [member.uid, member]));
    setDemoMembers(ids.flatMap((id) => {
      const member = byId.get(id);
      return member ? [member] : [];
    }));
  };

  return (
    <div className="app">
      <Sidebar
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        displayName="Alex Rivera"
        email="alex@example.test"
        groups={sampleMemberships}
        activeGroupId={SAMPLE_GROUP_ID}
        view={view}
        canAdmin
        onSelectGroup={() => { setView("group"); setMenuOpen(false); }}
        onDashboard={() => { setView("dashboard"); setMenuOpen(false); }}
        onAdmin={() => { setView("admin"); setMenuOpen(false); }}
        onJoin={() => setMenuOpen(false)}
        onSignOut={() => setMenuOpen(false)}
        onRenameProfile={() => undefined}
        profileBusy={false}
      />

      <div className="main">
        <TopBar displayName="Alex Rivera" email="alex@example.test" onRenameProfile={() => undefined} profileBusy={false} />
        <main className="page" id="main-content">
          <p className="notice notice--warn-demo" role="status">
            <strong>Sample walkthrough.</strong> Every person and score below is invented, and nothing
            here is saved. Sign in from the home page to use the real evaluation.
          </p>

          {view === "dashboard" ? (
            <GroupsDashboard
              groups={sampleMemberships}
              publicGroups={[{ id: "demo-open", name: "Membership Committee", memberCount: 12 }]}
              joiningId=""
              error=""
              onOpen={() => setView("group")}
              onJoin={() => undefined}
              onJoinPublic={() => undefined}
            />
          ) : view === "admin" ? (
            <AdminConsole
              groups={sampleGroups}
              joinCodes={sampleJoinCodes}
              selectedGroupId={SAMPLE_GROUP_ID}
              campaign={campaign}
              campaignState={campaignState}
              targets={sampleTargets}
              members={sampleMembers}
              participation={sampleParticipation}
              criteria={sampleCriteria}
              results={sampleResults}
              globalTargets={demoGlobalTargets}
              events={sampleEvents}
              eventResults={sampleEventResults}
              users={sampleUsers}
              usersTruncated={false}
              usersDegraded={false}
              usersErrorCode=""
              currentUid={SAMPLE_UID}
              busy={false}
              error=""
              onSelectGroup={() => undefined}
              onCreateGroup={() => undefined}
              onStateChange={(next) => setStatus(next)}
              onAddGlobalTarget={() => undefined}
              onToggleGlobalTarget={() => undefined}
              onRemoveGlobalTarget={() => undefined}
              onReorderGlobalTargets={async (ids) => setDemoGlobalTargets((current) => {
                const byId = new Map(current.map((person) => [person.id, person]));
                return ids.flatMap((id, order) => {
                  const person = byId.get(id);
                  return person ? [{ ...person, order }] : [];
                });
              })}
              onCreateEvent={() => undefined}
              onRenameEvent={() => undefined}
              onSetEventDeadline={() => undefined}
              onArchiveEvent={() => undefined}
              onCloseEvent={() => undefined}
              onAddPlaceholder={() => undefined}
              onRemovePlaceholder={() => undefined}
              onSetLeader={() => undefined}
              onRemoveMember={() => undefined}
              onSelectEvent={() => undefined}
              onLoadEventResults={() => undefined}
              onRenameGroup={() => undefined}
              onSetUserAdmin={() => undefined}
              onSetUserMembership={() => undefined}
              onLinkOfficer={() => undefined}
              onLinkOfficerEmail={() => undefined}
              onArchiveGroup={() => undefined}
              onSetGroupVisibility={() => undefined}
              onSetGroupJoinsOpen={() => undefined}
              onSetGroupVerified={() => undefined}
              groupHistory={sampleHistory}
              onViewRun={() => undefined}
              redos={null}
              onRedoGroup={() => undefined}
              onDecideRedo={() => undefined}
              onOpenRun={() => undefined}
              runView={null}
              onCloseRun={() => undefined}
            />
          ) : (
            <>
              <button className="page-back" type="button" onClick={() => setView("dashboard")}>
                <Icon name="arrow-left" size={15} />
                All groups
              </button>
              <div className="page-head">
                <div>
                  <h1>Research and Development Committee</h1>
                  <div className="meta-row">
                    <span className={chip.className}><span className="dot" />{chip.label}</span>
                    <span>Event <strong>{campaign.title}</strong></span>
                    <span>Closes <strong>31 Dec 2026, 11:59 PM</strong></span>
                  </div>
                </div>
                {groupView === "score" ? (
                  <div className="page-actions">
                    <button
                      className="btn btn--sm"
                      type="button"
                      aria-expanded={managing}
                      onClick={() => setManaging((open) => !open)}
                    >
                      <Icon name="settings" size={14} />
                      {managing ? "Hide group controls" : "Group controls"}
                    </button>
                  </div>
                ) : null}
              </div>

              {showLeaderPanel ? (
                <LeaderPanel
                  groupName="Research and Development Committee"
                  events={sampleEvents}
                  currentEventId={campaign.eventId}
                  status={campaignState}
                  frozen={Boolean(campaign.rosterFrozenAt)}
                  memberIds={sampleMembers.map((member) => member.uid)}
                  progress={{ eligible: 4, started: 4, submitted: 3 }}
                  joinCode="DEMO-CODE"
                  joinCodeActive
                  busy={false}
                  onStateChange={(next) => setStatus(next)}
                  onToggleJoinCode={() => undefined}
                  onCopyInvite={() => { setInviteCopied(true); setCodeCopied(false); }}
                  onCopyCode={() => { setCodeCopied(true); setInviteCopied(false); }}
                  inviteCopied={inviteCopied}
                  codeCopied={codeCopied}
                  onRenameGroup={() => undefined}
                  onSelectEvent={() => undefined}
                  isPublic={isPublic}
                  onSetVisibility={(visibility) => setIsPublic(visibility === "public")}
                />
              ) : null}

              {groupView === "done" ? (
                <>
                  <DonePanel />
                  <RosterPanel
                    members={demoMembers}
                    frozen
                    orderLocked={campaignState === "open" || campaignState === "paused"}
                    ownerUid={SAMPLE_UID}
                    manageable
                    busy={false}
                    onRemove={() => undefined}
                    onTransfer={() => undefined}
                    onReorder={reorderDemoMembers}
                  />
                </>
              ) : groupView === "score" && target && campaignState === "open" ? (
                <ScoreSheet
                  targets={sampleTargets}
                  target={target}
                  targetIndex={activeIndex}
                  criteria={sampleCriteria}
                  answers={answers}
                  changed={changed}
                  saveState="saved"
                  disabled={false}
                  disabledMessage="Scoring is closed right now."
                  slideFrom={slideFrom}
                  onSelectTarget={goToTarget}
                  onScoreChange={(criterionId, score) => setScore(target.id, criterionId, score)}
                  onPrevious={() => goToTarget(activeIndex - 1)}
                  onNext={() => goToTarget(activeIndex + 1)}
                  onSubmit={submit}
                  acknowledged={acknowledged}
                  setAcknowledged={setAcknowledged}
                  submitting={false}
                  submitError=""
                />
              ) : (
                <>
                  <p className="notice notice--info" role="status">
                    {campaignState === "paused" ? "Paused. Your saved scores are safe."
                      : campaignState === "closed" ? "This evaluation is closed."
                      : "Scoring hasn't started yet."}
                  </p>
                  <RosterPanel
                    members={demoMembers}
                    frozen={Boolean(campaign.rosterFrozenAt)}
                    orderLocked={campaignState === "open" || campaignState === "paused"}
                    ownerUid={SAMPLE_UID}
                    manageable
                    busy={false}
                    onRemove={() => undefined}
                    onTransfer={() => undefined}
                    onReorder={reorderDemoMembers}
                  />
                </>
              )}

              <EvaluationHistoryPanel entries={history} loading={false} error="" />

              <div className="panel">
                <div className="panel-head">
                  <div>
                    <h2>Walkthrough controls</h2>
                    <p>Only on this page. They jump between states the real app reaches by using it.</p>
                  </div>
                </div>
                <div className="btn-row" style={{ padding: 16 }}>
                  <button className="btn btn--sm" type="button" onClick={() => { setGroupView("score"); setStatus("open"); }}>Scoring</button>
                  <button className="btn btn--sm" type="button" onClick={() => setGroupView("done")}>Submitted</button>
                  <button className="btn btn--sm" type="button" onClick={() => { setGroupView("roster"); setStatus("closed"); }}>Closed</button>
                  <button className="btn btn--sm" type="button" onClick={() => setDialog("claim")}>Claim dialog</button>
                  <button className="btn btn--sm" type="button" onClick={() => setDialog("roster")}>Confirm dialog</button>
                </div>
              </div>
            </>
          )}
        </main>

        <BottomNav
          view={view}
          canAdmin
          onGroups={() => setView("dashboard")}
          onAdmin={() => setView("admin")}
          onMore={() => setMenuOpen(true)}
        />

        {dialog === "claim" ? (
          <ClaimNameDialog
            groupName="Research and Development Committee"
            placeholders={samplePlaceholders}
            likelyId={samplePlaceholders[3].uid}
            busy={false}
            onClaim={() => setDialog("")}
            onDecline={() => setDialog("")}
          />
        ) : dialog === "roster" ? (
          <RosterConfirmationDialog
            memberIds={sampleMembers.map((member) => member.uid)}
            busy={false}
            onCancel={() => setDialog("")}
            onConfirm={() => setDialog("")}
          />
        ) : null}
      </div>
    </div>
  );
}
