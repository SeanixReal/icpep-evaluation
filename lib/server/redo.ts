import { FieldValue } from "firebase-admin/firestore";
import type { Firestore } from "firebase-admin/firestore";
import { eventCampaignId, safeId, timestampMillis } from "./domain";
import { ApiError, conflict, notFound } from "./http";

/**
 * Running an event again after it has already been scored.
 *
 * The run that was wrong is not deleted and not rewritten. It is archived,
 * stamped with the run that replaced it, and left exactly as it was: every
 * ballot given against it is still there, and an administrator can still read
 * its results. That is the whole reason to supersede rather than reset — a
 * redo started by mistake costs nothing, because the thing it replaced is
 * still on disk to go back and look at.
 *
 * What the new run inherits is the rubric and the event, not the roster: the
 * roster is the thing being corrected, so it is left empty and frozen again
 * when somebody opens it. Nothing about the old run's scores carries forward.
 */

/** A guard against an ID chain nobody meant to create, not a policy. */
const MAX_RUNS = 20;

export interface RedoResult {
  previousCampaignId: string;
  campaignId: string;
  runVersion: number;
  groupName: string;
  eventId: string;
  ownerUid: string;
}

/**
 * The run a group is on for this event, following the supersede chain from
 * the first.
 *
 * Run one's ID is derived from the event and the group alone, so it is the
 * only entry point; after a redo it points at run two, and so on. Selecting
 * an event a group has already redone has to land on the run it is actually
 * using rather than the archived one it started with.
 */
export async function latestRunId(db: Firestore, eventId: string, groupId: string): Promise<string> {
  let id = eventCampaignId(eventId, groupId);
  for (let hop = 0; hop < MAX_RUNS; hop += 1) {
    const snapshot = await db.doc(`campaigns/${id}`).get();
    if (!snapshot.exists) return id;
    const next = snapshot.data()?.supersededBy;
    if (!safeId(next)) return id;
    id = next;
  }
  throw new ApiError(409, "This event has been run too many times by this group.");
}

/**
 * Replace a group's current run with a fresh one for the same event.
 *
 * Refuses a run that was never opened, because there is nothing to supersede:
 * a roster that has not been frozen is still editable, so the missing person
 * is added and the evaluation opened as normal. Refuses one already
 * superseded, so two approvals of the same request cannot fork the chain.
 */
export async function supersedeGroupRun(db: Firestore, options: {
  groupId: string;
  actorUid: string;
  startedByRole: "leader" | "admin";
  reason: string;
  /**
   * The run the caller believes is current. An approval carries the run its
   * request named, so an old request cannot supersede a newer run that the
   * administrator has not seen.
   */
  expectedCampaignId?: string;
}): Promise<RedoResult> {
  const { groupId, actorUid, startedByRole, reason, expectedCampaignId } = options;
  const groupRef = db.doc(`committees/${groupId}`);

  const result = await db.runTransaction(async (transaction) => {
    const groupSnapshot = await transaction.get(groupRef);
    if (!groupSnapshot.exists) notFound();
    const group = groupSnapshot.data() ?? {};
    if (group.active !== true) {
      throw new ApiError(409, "This group is archived. Restore it before running an event again.");
    }
    const currentId = safeId(group.campaignId) ? (group.campaignId as string) : null;
    if (!currentId) {
      throw new ApiError(409, "This group has no evaluation to run again.");
    }
    if (expectedCampaignId && expectedCampaignId !== currentId) {
      throw new ApiError(409, "This group has moved on since the redo was asked for.");
    }

    const currentRef = db.doc(`campaigns/${currentId}`);
    const currentSnapshot = await transaction.get(currentRef);
    if (!currentSnapshot.exists) notFound();
    const current = currentSnapshot.data() ?? {};
    const eventId = safeId(current.eventId) ? (current.eventId as string) : null;
    if (!eventId) {
      throw new ApiError(409, "This evaluation has no event, so there is nothing to run again.");
    }
    if (safeId(current.supersededBy)) {
      throw new ApiError(409, "This run has already been replaced.");
    }
    // Nothing has been scored against a roster that was never frozen, so the
    // fix is to correct it and open, not to leave an empty run behind.
    if (!current.rosterFrozenAt) {
      throw new ApiError(409, "This evaluation has not been opened yet. Fix the roster and open it instead.");
    }

    const runVersion = Number.isInteger(current.runVersion) && Number(current.runVersion) > 0
      ? Number(current.runVersion)
      : 1;
    const nextRun = runVersion + 1;
    if (nextRun > MAX_RUNS) {
      throw new ApiError(409, "This event has been run too many times by this group.");
    }
    const nextId = eventCampaignId(eventId, groupId, nextRun);
    const nextRef = db.doc(`campaigns/${nextId}`);
    const nextSnapshot = await transaction.get(nextRef);
    if (nextSnapshot.exists) conflict();

    // The replacement is scored against the rubric the run it replaces used.
    // Handing it today's rubric would make the two runs of one event
    // incomparable, which is the opposite of what a redo is for.
    const criterionSnapshot = await transaction.get(currentRef.collection("criteria"));
    const criterionIds = Array.isArray(current.criterionIds)
      ? current.criterionIds.filter((id: unknown): id is string => safeId(id))
      : [];
    if (criterionIds.length === 0 || criterionSnapshot.empty) conflict();

    const endsAt = timestampMillis(current.endsAt);
    transaction.create(nextRef, {
      title: typeof current.title === "string" ? current.title : "Evaluation",
      description: typeof current.description === "string"
        ? current.description
        : "Confidential event peer evaluation.",
      eventId,
      eligibleCommitteeIds: [groupId],
      rosterCommitteeId: groupId,
      targetIds: [],
      criterionIds,
      expectedScoreKeys: [],
      rubricVersion: Number.isInteger(current.rubricVersion) ? current.rubricVersion : 1,
      minRespondents: Number.isInteger(current.minRespondents) && Number(current.minRespondents) >= 1
        ? current.minRespondents
        : 1,
      // A deadline that has already passed would open a run nobody can submit
      // to, so it is dropped and the event's own deadline governs from here.
      ...(endsAt !== null && endsAt > Date.now() ? { endsAt: current.endsAt } : {}),
      rosterVersion: 1,
      status: "draft",
      manualOverride: null,
      runVersion: nextRun,
      supersedes: currentId,
      redoReason: reason,
      redoStartedByRole: startedByRole,
      createdBy: actorUid,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    for (const criterion of criterionSnapshot.docs) {
      transaction.create(nextRef.collection("criteria").doc(criterion.id), criterion.data());
    }

    // Archived is what takes the old run off its members' dashboards while
    // leaving every ballot readable to an administrator. Rules refuse an
    // archived campaign that still carries an override, so it is cleared.
    transaction.update(currentRef, {
      status: "archived",
      manualOverride: null,
      supersededBy: nextId,
      supersededAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    transaction.update(groupRef, {
      campaignId: nextId,
      currentEventId: eventId,
      updatedAt: FieldValue.serverTimestamp(),
    });

    return {
      previousCampaignId: currentId,
      campaignId: nextId,
      runVersion: nextRun,
      groupName: typeof group.name === "string" ? group.name : groupId,
      eventId,
      ownerUid: typeof group.ownerUid === "string" ? group.ownerUid : "",
    };
  });

  // The same fan-out the event selection route does, and for the same reason:
  // a supported 1,000-member roster cannot fit in one transaction, and every
  // one of these writes is idempotent if the route is retried.
  const [memberSnapshot, codeSnapshot] = await Promise.all([
    db.collection(`committees/${groupId}/members`).where("active", "==", true).get(),
    db.collection("joinCodes").where("committeeId", "==", groupId).get(),
  ]);
  const writer = db.bulkWriter();
  const writes: Promise<unknown>[] = [];
  for (const code of codeSnapshot.docs) {
    writes.push(writer.update(code.ref, {
      campaignId: result.campaignId,
      updatedAt: FieldValue.serverTimestamp(),
    }));
  }
  for (const member of memberSnapshot.docs) {
    // A placeholder's roster ID belongs to no account, so a merging set here
    // would create users/{placeholderId}/memberships for somebody who does not
    // exist. They have no dashboard to repoint; the person who claims the row
    // gets a real membership at that moment.
    if (member.data()?.placeholder === true) continue;
    writes.push(writer.set(db.doc(`users/${member.id}/memberships/${groupId}`), {
      campaignId: result.campaignId,
      updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true }));
  }
  await writer.close();
  await Promise.all(writes);

  return result;
}
