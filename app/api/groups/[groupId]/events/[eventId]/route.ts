import { FieldValue } from "firebase-admin/firestore";
import { NextResponse } from "next/server";
import type { RubricCriterion } from "../../../../../../lib/types";
import { getAdminDb } from "../../../../../../lib/server/admin";
import { DEFAULT_RUBRIC_CRITERIA } from "../../../../../../lib/evaluation";
import {
  effectiveCampaignStatus,
  isActiveJoinCode,
  safeId,
  timestampMillis,
  validPosition,
} from "../../../../../../lib/server/domain";
import { latestRunId } from "../../../../../../lib/server/redo";
import {
  ApiError,
  badRequest,
  conflict,
  notFound,
  requireAdminOrGroupOwner,
  sendError,
  verifyBearerToken,
} from "../../../../../../lib/server/http";

export const runtime = "nodejs";

type RouteContext = {
  params: Promise<{ groupId: string; eventId: string }> | { groupId: string; eventId: string };
};

/**
 * Point a group at an event. The leader's decision, once the group is real.
 *
 * Anybody signed in may create a group, which is deliberate -- a committee
 * should not wait on an administrator to organise itself. But an event is
 * chapter-wide, and its results pool every group attached to it, so a group
 * that could attach itself could walk into the General Assembly uninvited:
 * invent a roster of placeholders, open, and land its own cohort in the real
 * event's results beside the genuine committees.
 *
 * Officer averages were never at risk -- those deduplicate to one ballot per
 * account per event, so no number of groups multiplies one person's vote --
 * but the guest list was.
 *
 * The check is on the group rather than on the caller. An administrator marks
 * a committee verified once, and from then on its leader picks events freely;
 * an unverified group can do everything else -- roster, code, placeholders --
 * and simply cannot join a chapter event. That is one decision per committee
 * rather than one per event, and it keeps the leader's own work theirs.
 */
export async function POST(request: Request, context: RouteContext): Promise<NextResponse> {
  try {
    const token = await verifyBearerToken(request);
    const { groupId, eventId } = await context.params;
    if (!safeId(groupId) || !safeId(eventId)) badRequest();
    const db = getAdminDb();
    const groupRef = db.doc(`committees/${groupId}`);
    const eventRef = db.doc(`events/${eventId}`);
    // Not the first run's ID but the one at the end of its supersede chain:
    // a group that redid this event once is on run two, and re-selecting the
    // event must return them to that rather than to the archived run one.
    const campaignId = await latestRunId(db, eventId, groupId);
    const campaignRef = db.doc(`campaigns/${campaignId}`);

    const result = await db.runTransaction(async (transaction) => {
      const [groupSnapshot, eventSnapshot, selectedCampaignSnapshot] = await transaction.getAll(
        groupRef, eventRef, campaignRef,
      );
      if (!groupSnapshot.exists || !eventSnapshot.exists) notFound();
      const group = groupSnapshot.data() ?? {};
      const event = eventSnapshot.data() ?? {};
      if (group.active !== true || event.active !== true || typeof event.title !== "string") conflict();
      requireAdminOrGroupOwner(token, group.ownerUid);
      if (group.verified !== true) {
        throw new ApiError(403,
          "This group has not been verified yet, so it cannot run a chapter event. "
          + "Ask an administrator to verify it.");
      }
      if (selectedCampaignSnapshot.exists && selectedCampaignSnapshot.data()?.status === "archived") {
        throw new ApiError(409, "This event evaluation is archived and cannot be selected.");
      }

      // Early seeded groups stored the campaign pointer only on their join
      // code. Read both sources so those groups can select their first event
      // without a one-off database repair.
      const codeSnapshot = await transaction.get(
        db.collection("joinCodes").where("committeeId", "==", groupId),
      );
      const activeCodeSnapshot = codeSnapshot.docs.find((snapshot) =>
        isActiveJoinCode({ id: snapshot.id, ...snapshot.data() }));
      const codeCampaignId = [activeCodeSnapshot, ...codeSnapshot.docs]
        .map((snapshot) => snapshot?.data()?.campaignId)
        .find((id): id is string => safeId(id)) ?? null;
      const currentCampaignId = safeId(group.campaignId) ? group.campaignId : codeCampaignId;
      let sourceCampaign: Record<string, unknown> | null = null;
      let sourceCampaignId: string | null = null;
      if (currentCampaignId && currentCampaignId !== campaignId) {
        const currentSnapshot = await transaction.get(db.doc(`campaigns/${currentCampaignId}`));
        if (!currentSnapshot.exists) notFound();
        sourceCampaign = currentSnapshot.data() ?? {};
        sourceCampaignId = currentCampaignId;
        const currentState = effectiveCampaignStatus(sourceCampaign as never, new Date());
        const unusedDraft = currentState === "draft" && !sourceCampaign.rosterFrozenAt;
        if (!unusedDraft && currentState !== "closed" && currentState !== "archived") {
          throw new ApiError(409, "Close the current evaluation before selecting another event.");
        }
      } else if (currentCampaignId === campaignId) {
        sourceCampaign = selectedCampaignSnapshot.data() ?? null;
        sourceCampaignId = campaignId;
      }

      if (!sourceCampaign && !selectedCampaignSnapshot.exists) conflict();
      const rubricSource = selectedCampaignSnapshot.exists
        ? (selectedCampaignSnapshot.data() ?? {})
        : sourceCampaign ?? {};
      const rubricSourceId = selectedCampaignSnapshot.exists ? campaignId : sourceCampaignId;
      if (!rubricSourceId) conflict();
      /**
       * A new event gets the rubric the app ships today, not the one the
       * group's last campaign happened to freeze.
       *
       * Copying forward meant a group that ran an evaluation under the old
       * ten-criterion, ten-point rubric would carry it for ever: every later
       * event inherited it, and no group could ever reach the current one.
       * Campaigns already created keep what they froze -- their scores were
       * given against it -- so only new ones move.
       */
      const criteria = selectedCampaignSnapshot.exists ? [] : DEFAULT_RUBRIC_CRITERIA;
      const criterionIds = selectedCampaignSnapshot.exists
        ? (Array.isArray(rubricSource.criterionIds)
            ? rubricSource.criterionIds.filter((id: unknown): id is string => safeId(id))
            : [])
        : criteria.map((criterion: RubricCriterion) => criterion.id);
      if (criterionIds.length === 0) conflict();
      /**
       * The event's own deadline is the club-wide one, so it outranks whatever
       * the group's previous campaign happened to be carrying. Only when the
       * event sets none does the old campaign's deadline carry forward.
       */
      const eventEndsAt = timestampMillis(event.endsAt);
      const inheritedEndsAt = eventEndsAt !== null ? event.endsAt : rubricSource.endsAt;
      const sourceEndsAt = eventEndsAt ?? timestampMillis(rubricSource.endsAt);

      if (!selectedCampaignSnapshot.exists) {
        transaction.create(campaignRef, {
          title: event.title,
          description: "Confidential event peer evaluation.",
          eventId,
          eligibleCommitteeIds: [groupId],
          rosterCommitteeId: groupId,
          targetIds: [],
          criterionIds,
          expectedScoreKeys: [],
          rubricVersion: Number.isInteger(rubricSource.rubricVersion) ? rubricSource.rubricVersion : 1,
          minRespondents: Number.isInteger(rubricSource.minRespondents) && Number(rubricSource.minRespondents) >= 1
            ? rubricSource.minRespondents
            : 1,
          ...(sourceEndsAt !== null && sourceEndsAt > Date.now() ? { endsAt: inheritedEndsAt } : {}),
          rosterVersion: 1,
          status: "draft",
          manualOverride: null,
          createdBy: token.uid,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
        for (const criterion of criteria) {
          const { id, ...payload } = criterion;
          transaction.create(db.doc(`campaigns/${campaignId}/criteria/${id}`), payload);
        }
      }

      transaction.update(groupRef, {
        campaignId,
        currentEventId: eventId,
        updatedAt: FieldValue.serverTimestamp(),
      });

      return {
        campaignId,
        eventId,
        eventTitle: event.title,
        created: !selectedCampaignSnapshot.exists,
        groupName: typeof group.name === "string" ? group.name : groupId,
        ownerUid: typeof group.ownerUid === "string" ? group.ownerUid : "",
      };
    });

    // Keep dashboard hints and legacy join-code pointers compatible without
    // putting one write per member inside Firestore's 500-write transaction
    // ceiling. BulkWriter coordinates and retries this scalable fan-out; a
    // route retry is idempotent if it is interrupted after the core commit.
    const [memberSnapshot, codeSnapshot] = await Promise.all([
      db.collection(`committees/${groupId}/members`).where("active", "==", true).get(),
      db.collection("joinCodes").where("committeeId", "==", groupId).get(),
    ]);
    const activeCode = codeSnapshot.docs.find((snapshot) =>
      isActiveJoinCode({ id: snapshot.id, ...snapshot.data() }))?.id;
    const writer = db.bulkWriter();
    const fanoutWrites: Promise<unknown>[] = [];
    for (const code of codeSnapshot.docs) {
      fanoutWrites.push(writer.update(code.ref, {
        campaignId: result.campaignId,
        updatedAt: FieldValue.serverTimestamp(),
      }));
    }
    for (const member of memberSnapshot.docs) {
      const data = member.data() ?? {};
      if (!validPosition(data.position)) continue;
      // Somebody added before they signed in has a roster ID, not an Auth UID.
      // Writing them a membership invents an account; the person who claims
      // the row gets a real one at that moment.
      if (data.placeholder === true) continue;
      const joinedByCodeId = typeof data.joinedByCodeId === "string" ? data.joinedByCodeId : activeCode;
      fanoutWrites.push(writer.set(db.doc(`users/${member.id}/memberships/${groupId}`), {
        groupId,
        groupName: result.groupName,
        campaignId: result.campaignId,
        position: data.position,
        role: member.id === result.ownerUid ? "leader" : "member",
        ...(joinedByCodeId ? { joinedByCodeId } : {}),
        active: true,
        joinedAt: data.joinedAt ?? FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      }, { merge: true }));
    }
    await writer.close();
    await Promise.all(fanoutWrites);

    return NextResponse.json({
      campaignId: result.campaignId,
      eventId: result.eventId,
      eventTitle: result.eventTitle,
      created: result.created,
    }, { status: result.created ? 201 : 200 });
  } catch (error) {
    return sendError(error, "group event select route");
  }
}
