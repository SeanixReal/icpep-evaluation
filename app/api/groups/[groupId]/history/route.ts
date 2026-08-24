import { NextResponse } from "next/server";
import type { MemberEvaluationHistoryEntry } from "../../../../../lib/types";
import { getAdminDb } from "../../../../../lib/server/admin";
import { effectiveCampaignStatus, safeId, timestampMillis } from "../../../../../lib/server/domain";
import {
  ApiError,
  badRequest,
  isAdmin,
  notFound,
  sendError,
  verifyBearerToken,
} from "../../../../../lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ groupId: string }> | { groupId: string } };

function isoOrNull(value: unknown): string | null {
  const millis = timestampMillis(value);
  return millis == null ? null : new Date(millis).toISOString();
}

/**
 * The caller's own evaluation history for one reusable group: the events that
 * ran while this person was in it, and whether they answered each.
 *
 * A group is reused across events, so the campaign a member submitted last
 * month is not the one the group points at today. Rules deny a member's client
 * a scan of `campaigns`, and archived campaigns are hidden from them entirely,
 * so this trusted route is what lets somebody see their own past.
 *
 * Only `drafts/{caller}` is ever read. Nothing here can report whether anybody
 * else took part, which is the same boundary the results route keeps.
 */
export async function GET(request: Request, context: RouteContext): Promise<NextResponse> {
  try {
    const token = await verifyBearerToken(request);
    const { groupId } = await context.params;
    if (!safeId(groupId) || !safeId(token.uid)) badRequest();

    const db = getAdminDb();
    const [groupSnapshot, rosterSnapshot] = await Promise.all([
      db.doc(`committees/${groupId}`).get(),
      db.doc(`committees/${groupId}/members/${token.uid}`).get(),
    ]);
    if (!groupSnapshot.exists) notFound();
    const group = groupSnapshot.data() ?? {};
    const enrolled = rosterSnapshot.exists && rosterSnapshot.data()?.active === true;
    if (!enrolled && !isAdmin(token) && group.ownerUid !== token.uid) {
      throw new ApiError(403, "Only this group's members can see their evaluation history.");
    }

    const campaignSnapshot = await db.collection("campaigns")
      .where("eligibleCommitteeIds", "array-contains", groupId)
      .get();
    const draftSnapshots = campaignSnapshot.empty ? [] : await db.getAll(
      ...campaignSnapshot.docs.map((snapshot) => db.doc(`campaigns/${snapshot.id}/drafts/${token.uid}`)),
    );

    const now = new Date();
    /**
     * The stretch this member has actually been here for. An event that opened
     * before they joined was never theirs to answer, and listing it against
     * their name reads as a missed obligation rather than an absence.
     *
     * An administrator or leader viewing a group they are not enrolled in has
     * no such window, so they keep seeing the group's whole run.
     */
    const joinedAt = timestampMillis(rosterSnapshot.data()?.joinedAt);

    const rows = campaignSnapshot.docs.flatMap((snapshot, index) => {
      const campaign = snapshot.data() ?? {};
      const draftSnapshot = draftSnapshots[index];
      const draft = draftSnapshot?.exists ? draftSnapshot.data() ?? {} : null;
      // An event that has not opened yet is still ahead of this member, so it
      // belongs to them however long the group ran before they arrived.
      const openedAtMillis = timestampMillis(campaign.rosterFrozenAt);
      const frozenVoterIds = Array.isArray(campaign.frozenVoterIds)
        ? campaign.frozenVoterIds.filter((uid: unknown): uid is string => typeof uid === "string")
        : null;
      // Anything they answered stays theirs whatever the dates say. Scoping the
      // list must never delete somebody's own record of what they sent.
      const beforeThem = joinedAt != null && openedAtMillis != null && openedAtMillis < joinedAt;
      const current = safeId(group.campaignId) && group.campaignId === snapshot.id;
      const joinedLate = !draft && frozenVoterIds !== null && !frozenVoterIds.includes(token.uid);
      // Keep the current run so the member can see why it is unavailable.
      // Older runs from before their membership remain somebody else's record.
      if (beforeThem && !draft && !current) return [];
      const submitted = draft?.state === "submitted";
      const entry: MemberEvaluationHistoryEntry = {
        campaignId: snapshot.id,
        eventId: safeId(campaign.eventId) ? campaign.eventId : null,
        title: typeof campaign.title === "string" && campaign.title.length > 0 ? campaign.title : "Evaluation",
        status: effectiveCampaignStatus(campaign as never, now),
        participation: submitted ? "submitted" : draft ? "in-progress" : joinedLate ? "joined-late" : "not-started",
        submittedAt: submitted ? isoOrNull(draft?.submittedAt) : null,
        openedAt: isoOrNull(campaign.rosterFrozenAt),
        current,
      };
      return [{
        entry,
        // Newest activity first: an event is anchored by when it opened, and a
        // submission is later than that by definition.
        order: Math.max(
          timestampMillis(draft?.submittedAt) ?? 0,
          openedAtMillis ?? 0,
          timestampMillis(campaign.createdAt) ?? 0,
        ),
      }];
    });

    rows.sort((left, right) => {
      if (left.entry.current !== right.entry.current) return left.entry.current ? -1 : 1;
      return right.order - left.order || left.entry.title.localeCompare(right.entry.title);
    });

    return NextResponse.json({ groupId, entries: rows.map((row) => row.entry) });
  } catch (error) {
    return sendError(error, "group history route");
  }
}
