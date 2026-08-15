import { FieldValue } from "firebase-admin/firestore";
import { NextResponse } from "next/server";
import type { RubricCriterion } from "../../../../../../lib/types";
import { getAdminDb } from "../../../../../../lib/server/admin";
import {
  activeRubricCriteria,
  effectiveCampaignStatus,
  eventCampaignId,
  isActiveJoinCode,
  safeId,
  validPosition,
} from "../../../../../../lib/server/domain";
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

/** Select/create this reusable group's one campaign for an admin event. */
export async function POST(request: Request, context: RouteContext): Promise<NextResponse> {
  try {
    const token = await verifyBearerToken(request);
    const { groupId, eventId } = await context.params;
    if (!safeId(groupId) || !safeId(eventId)) badRequest();
    const db = getAdminDb();
    const groupRef = db.doc(`committees/${groupId}`);
    const eventRef = db.doc(`events/${eventId}`);
    const campaignId = eventCampaignId(eventId, groupId);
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
      const criterionIds = Array.isArray(rubricSource.criterionIds)
        ? rubricSource.criterionIds.filter((id: unknown): id is string => safeId(id))
        : [];
      if (criterionIds.length !== 10) conflict();
      const criterionSnapshots = selectedCampaignSnapshot.exists ? [] : await transaction.getAll(
        ...criterionIds.map((id) => db.doc(`campaigns/${rubricSourceId}/criteria/${id}`)),
      );
      const criteria = selectedCampaignSnapshot.exists ? [] : activeRubricCriteria(
        criterionSnapshots.map((snapshot) => ({ id: snapshot.id, ...snapshot.data() }) as RubricCriterion),
      );
      if (!selectedCampaignSnapshot.exists &&
          (criteria.length !== 10 || !criterionIds.every((id, index) => criteria[index]?.id === id))) conflict();

      const memberSnapshot = await transaction.get(db.collection(`committees/${groupId}/members`));
      const activeCode = activeCodeSnapshot?.id ?? codeSnapshot.docs[0]?.id;
      if (!activeCode) conflict();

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
          minRespondents: Number.isInteger(rubricSource.minRespondents) && Number(rubricSource.minRespondents) >= 5
            ? rubricSource.minRespondents
            : 5,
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
      for (const code of codeSnapshot.docs) {
        transaction.update(code.ref, { campaignId, updatedAt: FieldValue.serverTimestamp() });
      }
      for (const member of memberSnapshot.docs) {
        const data = member.data() ?? {};
        if (data.active !== true || !validPosition(data.position)) continue;
        transaction.set(db.doc(`users/${member.id}/memberships/${groupId}`), {
          groupId,
          groupName: typeof group.name === "string" ? group.name : groupId,
          campaignId,
          position: data.position,
          role: member.id === group.ownerUid ? "leader" : "member",
          joinedByCodeId: typeof data.joinedByCodeId === "string" ? data.joinedByCodeId : activeCode,
          active: true,
          joinedAt: data.joinedAt ?? FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        }, { merge: true });
      }

      return { campaignId, eventId, eventTitle: event.title, created: !selectedCampaignSnapshot.exists };
    });

    return NextResponse.json(result, { status: result.created ? 201 : 200 });
  } catch (error) {
    return sendError(error, "group event select route");
  }
}
