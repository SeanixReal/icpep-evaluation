import { FieldValue } from "firebase-admin/firestore";
import { NextResponse } from "next/server";
import type { CampaignTarget, RubricCriterion } from "../../../../../lib/types";
import { getAdminDb } from "../../../../../lib/server/admin";
import {
  activeRubricCriteria,
  normaliseDisplayName,
  opaqueTargetId,
  safeId,
  sortRoster,
  timestampMillis,
  validPosition,
} from "../../../../../lib/server/domain";
import {
  ApiError,
  badRequest,
  conflict,
  isAdmin,
  notFound,
  readJsonObject,
  requireAdminOrGroupOwner,
  sendError,
  verifyBearerToken,
} from "../../../../../lib/server/http";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ campaignId: string }> | { campaignId: string } };

function serialise(value: unknown): unknown {
  if (value && typeof value === "object" && "toDate" in value && typeof value.toDate === "function") {
    return value.toDate().toISOString();
  }
  if (Array.isArray(value)) return value.map(serialise);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, serialise(item)]));
  }
  return value;
}

/**
 * Change campaign state as the group's leader or an administrator. The first
 * transition to open snapshots active members who used the campaign's active
 * group code into opaque target documents, appends the club-wide roster, and
 * writes expected score keys in the same transaction, before the state becomes
 * visible as open.
 */
export async function POST(request: Request, context: RouteContext): Promise<NextResponse> {
  try {
    const token = await verifyBearerToken(request);
    const { campaignId } = await context.params;
    if (!safeId(campaignId)) badRequest();
    const body = await readJsonObject(request);
    const state = body.state;
    if (state !== "open" && state !== "paused" && state !== "closed") badRequest();
    if (body.rosterConfirmed !== undefined && typeof body.rosterConfirmed !== "boolean") badRequest();
    const rosterConfirmed = body.rosterConfirmed === true;
    const rosterMemberIds = body.rosterMemberIds === undefined
      ? null
      : Array.isArray(body.rosterMemberIds)
        ? body.rosterMemberIds
        : badRequest();
    if (rosterMemberIds && (rosterMemberIds.length > 1000 ||
        rosterMemberIds.some((uid) => typeof uid !== "string" || !safeId(uid)) ||
        new Set(rosterMemberIds).size !== rosterMemberIds.length)) badRequest();

    const db = getAdminDb();
    const campaignRef = db.doc(`campaigns/${campaignId}`);

    // Authorize against the group this campaign belongs to before touching
    // state. The transaction below re-reads everything it acts on.
    const authSnapshot = await campaignRef.get();
    if (!authSnapshot.exists) notFound();
    const authCampaign = authSnapshot.data() ?? {};
    const authEligible = Array.isArray(authCampaign.eligibleCommitteeIds)
      ? authCampaign.eligibleCommitteeIds.filter((id: unknown): id is string => safeId(id))
      : [];
    const authGroupId = safeId(authCampaign.rosterCommitteeId)
      ? authCampaign.rosterCommitteeId
      : authEligible.length === 1 ? authEligible[0] : null;
    if (!authGroupId) conflict();
    const authGroup = await db.doc(`committees/${authGroupId}`).get();
    if (!authGroup.exists) notFound();
    requireAdminOrGroupOwner(token, authGroup.data()?.ownerUid);

    const transactionResult = await db.runTransaction(async (transaction) => {
      const campaignSnapshot = await transaction.get(campaignRef);
      if (!campaignSnapshot.exists) notFound();
      const campaign = campaignSnapshot.data() ?? {};
      if (campaign.status === "archived") conflict();
      const eligibleCommitteeIds = Array.isArray(campaign.eligibleCommitteeIds)
        ? campaign.eligibleCommitteeIds.filter((id: unknown): id is string => safeId(id))
        : [];
      const committeeId = safeId(campaign.rosterCommitteeId)
        ? campaign.rosterCommitteeId
        : eligibleCommitteeIds.length === 1 ? eligibleCommitteeIds[0] : null;
      if (!committeeId) conflict();
      const committeeSnapshot = await transaction.get(db.doc(`committees/${committeeId}`));
      if (!committeeSnapshot.exists) conflict();
      requireAdminOrGroupOwner(token, committeeSnapshot.data()?.ownerUid);
      if (state === "open" && committeeSnapshot.data()?.active !== true) conflict();
      if (state === "open" && committeeSnapshot.data()?.campaignId !== campaignId) {
        throw new ApiError(409, "This group is using a different event. Reload the group before opening.");
      }
      if (state === "open" && (campaign.status === "closed" || campaign.manualOverride === "closed")) {
        throw new ApiError(409, "Select a new event instead of reopening a closed evaluation.");
      }
      let authoritativeEndsAt = campaign.endsAt;
      if (state === "open" && safeId(campaign.eventId)) {
        const eventSnapshot = await transaction.get(db.doc(`events/${campaign.eventId}`));
        authoritativeEndsAt = eventSnapshot.data()?.endsAt;
        const eventEndsAt = timestampMillis(authoritativeEndsAt);
        if (!eventSnapshot.exists || (eventEndsAt != null && Date.now() >= eventEndsAt)) {
          throw new ApiError(409, "This event's closing date has passed. Select a new event instead.");
        }
      }
      const endsAt = timestampMillis(authoritativeEndsAt);
      if (state === "open" && endsAt != null && Date.now() >= endsAt) {
        throw new ApiError(409, "This evaluation's deadline has passed. Select a new event instead.");
      }

      let frozenTargetCount: number | undefined;
      const needsFreeze = state === "open" && (!campaign.rosterFrozenAt ||
        !Array.isArray(campaign.targetIds) || campaign.targetIds.length === 0);
      if (needsFreeze && (!rosterConfirmed || !rosterMemberIds)) badRequest();

      let update: Record<string, unknown> = {
        status: state,
        // Opening/resuming is the normal live state: keep the configured end
        // authoritative instead of persisting an override that can outlive it.
        // startsAt is removed because an explicit open supersedes a future
        // scheduled start while retaining the closing deadline.
        manualOverride: state === "open" ? null : state,
        ...(state === "open" ? { startsAt: FieldValue.delete() } : {}),
        updatedAt: FieldValue.serverTimestamp(),
      };

      if (needsFreeze) {
        if (!safeId(campaign.eventId)) {
          throw new ApiError(409, "Select an event before opening this evaluation.");
        }
        // Never rewrite a live campaign whose response collections already
        // contain data without a trusted roster snapshot. This protects the
        // historical campaign while requiring a new campaign for migration.
        const drafts = await transaction.get(db.collection(`campaigns/${campaignId}/drafts`).limit(1));
        const ballots = await transaction.get(db.collection(`campaigns/${campaignId}/ballots`).limit(1));
        if (!drafts.empty || !ballots.empty) conflict();

        // The active roster is the authority, not the invite that produced it.
        // A code is only a way in: once someone is an active member, rotating
        // or retiring that code must not drop them from the frozen list, since
        // Rules still let them submit a ballot through their membership.
        const memberQuery = db.collection(`committees/${committeeId}/members`).where("active", "==", true);
        const memberSnapshot = await transaction.get(memberQuery);
        const members = sortRoster(memberSnapshot.docs
          .map((snapshot) => ({
            uid: snapshot.id,
            displayName: normaliseDisplayName(snapshot.data()?.displayName),
            // What the leader arranged, frozen with everything else. Changing
            // the roster order afterwards cannot reach this list.
            order: snapshot.data()?.order,
            position: snapshot.data()?.position,
            // Somebody added before they signed in. They are scored like
            // anybody else; they simply have no account to score with.
            placeholder: snapshot.data()?.placeholder === true,
          }))
          .filter((member): member is { uid: string; displayName: string; order: unknown; position: unknown; placeholder: boolean } =>
            typeof member.displayName === "string" && validPosition(member.position)));
        // Every active member in the authenticated group is part of the
        // frozen snapshot. The route does not impose a separate roster-size
        // policy; operators may decide whether a one-person group is useful.
        if (members.length === 0) conflict();
        const frozenMemberIds = members.map((member) => member.uid).sort();
        const confirmedMemberIds = [...(rosterMemberIds ?? [])].sort();
        if (frozenMemberIds.length !== confirmedMemberIds.length ||
            frozenMemberIds.some((uid, index) => uid !== confirmedMemberIds[index])) {
          throw new ApiError(409, "The roster changed. Review the updated member list and confirm again.");
        }

        const criterionIds = Array.isArray(campaign.criterionIds)
          ? campaign.criterionIds.filter((id: unknown): id is string => safeId(id))
          : [];
        if (criterionIds.length === 0) conflict();
        const criterionRefs = criterionIds.map((id) => db.doc(`campaigns/${campaignId}/criteria/${id}`));
        const criterionSnapshots = await transaction.getAll(...criterionRefs);
        if (criterionSnapshots.some((snapshot) => !snapshot.exists)) conflict();
        const criteria = activeRubricCriteria(criterionSnapshots
          .map((snapshot) => ({ id: snapshot.id, ...snapshot.data() }) as RubricCriterion));
        if (criteria.length !== criterionIds.length || criteria.some((criterion) => criterion.min !== 1 || !Number.isInteger(criterion.max)) ||
            !criterionIds.every((id, index) => criteria[index]?.id === id)) conflict();

        // Club-wide people (president, ExeCom) are evaluated by every group.
        // They are appended after the group's own members, and skipped when
        // someone with the same name already joined this group so nobody is
        // listed twice.
        const globalSnapshot = await transaction.get(db.collection("globalTargets").where("active", "==", true));
        const memberUidsByName = new Map<string, string[]>();
        for (const member of members) {
          const key = member.displayName.toLowerCase();
          memberUidsByName.set(key, [...(memberUidsByName.get(key) ?? []), member.uid]);
        }
        const memberUids = new Set(members.map((member) => member.uid));
        const matchedMemberUids = new Set<string>();
        const globalPeople: { id: string; displayName: string; title: string; position: "president" | "execom"; order: number; memberUid?: string }[] = [];
        for (const snapshot of globalSnapshot.docs) {
          const data = snapshot.data() ?? {};
          const displayName = normaliseDisplayName(data.displayName);
          const title = normaliseDisplayName(data.title) ?? (data.position === "president" ? "President" : "ExeCom");
          const position = data.position;
          if (!displayName || (position !== "president" && position !== "execom")) continue;
          // A configured link is authoritative, including when that account is
          // not in this group. Name matching is only a legacy fallback for
          // global records that have never been linked to a Google account.
          const hasLinkedUid = typeof data.linkedUid === "string" && data.linkedUid.length > 0;
          const legacyNameMatches = memberUidsByName.get(displayName.toLowerCase()) ?? [];
          const linkedMemberUid = hasLinkedUid
            ? memberUids.has(data.linkedUid) ? data.linkedUid : undefined
            : legacyNameMatches.length === 1 ? legacyNameMatches[0] : undefined;
          const memberUid = linkedMemberUid && !matchedMemberUids.has(linkedMemberUid) ? linkedMemberUid : undefined;
          if (memberUid) matchedMemberUids.add(memberUid);
          globalPeople.push({
            id: snapshot.id,
            displayName,
            title,
            position,
            order: Number.isInteger(data.order) ? Number(data.order) : 0,
            ...(memberUid ? { memberUid } : {}),
          });
        }
        globalPeople.sort((left, right) => left.order - right.order ||
          left.displayName.localeCompare(right.displayName, undefined, { sensitivity: "base" }));

        // Club-wide people come first. They are the officers every group scores,
        // so they lead the sheet; a member who also holds an officer seat keeps
        // their merged row and travels with the officers rather than appearing
        // twice or landing among the plain members.
        const memberTargets = members.map((member): Omit<CampaignTarget, "order" | "active"> => {
            const officer = globalPeople.find((person) => person.memberUid === member.uid);
            const metadata: Record<string, string> = officer
              ? { committeeId, source: "global", globalTargetId: officer.id, positionTitle: officer.title }
              : { committeeId };
            return {
              // Committee ID is operational metadata; no source UID or email
              // is copied into a campaign target document.
              id: opaqueTargetId(campaignId, member.uid),
              displayName: officer?.displayName ?? member.displayName,
              role: officer?.position ?? member.position as CampaignTarget["role"],
              metadata,
            };
          });
        const unlinkedOfficers = globalPeople.filter((person) => !person.memberUid).map((person) => ({
          id: opaqueTargetId(campaignId, `global:${person.id}`),
          displayName: person.displayName,
          role: person.position as CampaignTarget["role"],
          // globalTargetId is what lets one officer's rows be recognised
          // across every group's campaign. Without it recorded at freeze
          // time, a frozen campaign can never be pooled later.
          metadata: { committeeId, source: "global", globalTargetId: person.id, positionTitle: person.title },
        }));
        const isOfficer = (target: { metadata?: Record<string, string> }) => target.metadata?.source === "global";
        const targets: CampaignTarget[] = [
          ...memberTargets.filter(isOfficer),
          ...unlinkedOfficers,
          ...memberTargets.filter((target) => !isOfficer(target)),
        ].map((target, order) => ({ ...target, order, active: true }));
        const targetIds = targets.map((target) => target.id);
        if (new Set(targetIds).size !== targetIds.length) conflict();
        const expectedScoreKeys = targetIds.flatMap((targetId) =>
          criteria.map((criterion) => `${targetId}__${criterion.id}`));
        // A legacy draft campaign can have manually seeded target documents
        // even though its targetIds are empty. With no response data it is
        // safe to remove those stale snapshots so the client cannot merge an
        // old roster into the newly frozen list.
        const existingTargetSnapshot = await transaction.get(db.collection(`campaigns/${campaignId}/targets`));
        for (const snapshot of existingTargetSnapshot.docs) {
          if (!targetIds.includes(snapshot.id)) transaction.delete(snapshot.ref);
        }
        for (const target of targets) {
          const { id, ...payload } = target;
          transaction.set(db.doc(`campaigns/${campaignId}/targets/${id}`), payload);
        }
        const rosterVersion = Number.isInteger(campaign.rosterVersion) && campaign.rosterVersion > 0
          ? campaign.rosterVersion
          : 1;
        update = {
          ...update,
          targetIds,
          expectedScoreKeys,
          rosterCommitteeId: committeeId,
          rosterVersion,
          // Everyone on the roster is scored, but only an account can submit,
          // so a placeholder must not be counted among those we are waiting
          // for. Otherwise progress never reaches its total and a leader
          // cannot tell when the group has finished.
          eligibleVoterCount: members.filter((member) => !member.placeholder).length,
          /**
           * Who may answer this run, by name rather than by count.
           *
           * Freezing the roster used to freeze only its size, so eligibility
           * went on being "is an active member right now" -- and somebody who
           * joined after the freeze could vote in an evaluation whose roster
           * had closed before they arrived, while being scored by nobody,
           * since the target list they were absent from is the one everybody
           * else is marking.
           *
           * The list is not rewritten when somebody leaves or is removed:
           * their roster row going inactive is what stops them, and that is
           * reversible, so being restored gives back the vote they had. The
           * one thing that adds to it is claiming a placeholder, which is a
           * seat that was frozen into this run all along.
           */
          frozenVoterIds: members.filter((member) => !member.placeholder).map((member) => member.uid),
          rosterFrozenAt: FieldValue.serverTimestamp(),
          rosterConfirmedByRole: isAdmin(token) ? "admin" : "leader",
          rosterConfirmedAt: FieldValue.serverTimestamp(),
        };
        frozenTargetCount = targets.length;
      }

      transaction.update(campaignRef, update);
      return { frozenTargetCount };
    });

    const updatedSnapshot = await campaignRef.get();
    const campaign = updatedSnapshot.exists
      ? { id: updatedSnapshot.id, ...(serialise(updatedSnapshot.data()) as Record<string, unknown>) }
      : null;
    if (!campaign) notFound();
    return NextResponse.json({ campaign, ...(transactionResult.frozenTargetCount === undefined
      ? {} : { frozenTargetCount: transactionResult.frozenTargetCount }) });
  } catch (error) {
    return sendError(error, "campaign state route");
  }
}
