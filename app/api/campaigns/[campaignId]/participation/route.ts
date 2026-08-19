import { NextResponse } from "next/server";
import { getAdminDb } from "../../../../../lib/server/admin";
import { safeId, sortRoster } from "../../../../../lib/server/domain";
import {
  conflict,
  notFound,
  requireAdminOrGroupOwner,
  sendError,
  verifyBearerToken,
} from "../../../../../lib/server/http";
import type { CampaignParticipant, CampaignParticipation } from "../../../../../lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ campaignId: string }> | { campaignId: string } };

/**
 * Who still has to answer, by name.
 *
 * This is the one place in the product that reports participation per person,
 * and it is deliberately the narrowest one: a single group's own roster, to
 * the leader who has to chase them or the administrator standing in for that
 * leader. The people directory stays clear of it, because a per-person column
 * there would be a per-person column over every group at once.
 *
 * Whether somebody answered, never what they answered. No score, no draft
 * contents, no cell they touched -- nothing here narrows what anybody said.
 *
 * The residual risk is worth naming: an administrator can read averages, so
 * watching this list and the results together across a submission tells them
 * something about the ballot that landed between the two readings. The
 * campaign's own minimum-respondents threshold is what stands against that,
 * and a leader -- who is given counts but never averages -- cannot do it at
 * all.
 */
export async function GET(request: Request, context: RouteContext): Promise<NextResponse> {
  try {
    const token = await verifyBearerToken(request);
    const { campaignId } = await context.params;
    if (!safeId(campaignId)) notFound();

    const db = getAdminDb();
    const campaignSnapshot = await db.doc(`campaigns/${campaignId}`).get();
    if (!campaignSnapshot.exists) notFound();
    const campaign = campaignSnapshot.data() ?? {};

    const eligible = Array.isArray(campaign.eligibleCommitteeIds)
      ? campaign.eligibleCommitteeIds.filter((id: unknown): id is string => safeId(id))
      : [];
    const groupId = safeId(campaign.rosterCommitteeId)
      ? (campaign.rosterCommitteeId as string)
      : eligible.length === 1 ? eligible[0] : null;
    if (!groupId) conflict();
    const groupSnapshot = await db.doc(`committees/${groupId}`).get();
    if (!groupSnapshot.exists) notFound();
    // The same authority that opens and closes this evaluation. A member of
    // the group is not one of them: who else has answered is not theirs.
    requireAdminOrGroupOwner(token, groupSnapshot.data()?.ownerUid);

    const [memberSnapshot, draftSnapshot, ballotSnapshot] = await Promise.all([
      db.collection(`committees/${groupId}/members`).where("active", "==", true).get(),
      db.collection(`campaigns/${campaignId}/drafts`).get(),
      db.collection(`campaigns/${campaignId}/ballots`).get(),
    ]);

    // Who the freeze actually included. A campaign frozen before this list
    // existed carries none, and everybody active is treated as eligible, which
    // is the behaviour those runs opened under.
    const frozenVoterIds = Array.isArray(campaign.frozenVoterIds)
      ? new Set(campaign.frozenVoterIds.filter((uid: unknown): uid is string => typeof uid === "string"))
      : null;

    // Both collections are keyed by the voter's own UID, so membership of
    // these sets is the whole answer.
    const started = new Set(draftSnapshot.docs.map((snapshot) => snapshot.id));
    const submitted = new Set(ballotSnapshot.docs
      .filter((snapshot) => snapshot.data()?.state === "submitted")
      .map((snapshot) => snapshot.id));

    const rows = memberSnapshot.docs.map((snapshot) => {
      const data = snapshot.data() ?? {};
      return {
        uid: snapshot.id,
        displayName: typeof data.displayName === "string" ? data.displayName : snapshot.id,
        // So the chase list reads in the same order as the sheet.
        order: data.order,
        placeholder: data.placeholder === true,
        claimed: typeof data.claimedByUid === "string" && data.claimedByUid.length > 0,
      };
    });

    const people: CampaignParticipant[] = sortRoster(rows).map((row) => ({
      uid: row.uid,
      displayName: row.displayName,
      placeholder: row.placeholder,
      claimed: row.claimed,
      // A placeholder is a name waiting for its person. A ballot is keyed by
      // an Auth UID and this row has none, so it is not that they have not
      // answered yet -- they cannot, until somebody claims the row.
      participation: row.placeholder
        ? "cannot-vote"
        : submitted.has(row.uid)
          ? "submitted"
          : started.has(row.uid)
            ? "in-progress"
            // Named before "not started" so nobody is chased for missing an
            // evaluation that had already closed its roster when they arrived.
            : frozenVoterIds && !frozenVoterIds.has(row.uid)
              ? "joined-late"
              : "not-started",
    }));

    const result: CampaignParticipation = {
      campaignId,
      // Before the roster is frozen nobody can submit, so an empty list here
      // means "not open yet" rather than "nobody has bothered".
      frozen: Boolean(campaign.rosterFrozenAt),
      people,
    };
    return NextResponse.json(result);
  } catch (error) {
    return sendError(error, "campaign participation route");
  }
}
