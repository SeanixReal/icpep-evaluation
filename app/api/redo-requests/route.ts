import { NextResponse } from "next/server";
import { getAdminDb } from "../../../lib/server/admin";
import { safeId, timestampMillis } from "../../../lib/server/domain";
import { requireAdminClaim, sendError, verifyBearerToken } from "../../../lib/server/http";
import type { RedoOverview, RedoRequestRecord, SupersededRun } from "../../../lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Enough history to answer "what happened to that run", not an archive dump. */
const REQUEST_LIMIT = 100;
const RUN_LIMIT = 100;

function isoOrNull(value: unknown): string | null {
  const millis = timestampMillis(value);
  return millis == null ? null : new Date(millis).toISOString();
}

function text(value: unknown, fallback: string): string {
  return typeof value === "string" && value.length > 0 ? value : fallback;
}

/**
 * Redos, from both ends: what leaders are waiting on, and what has already
 * been replaced.
 *
 * The superseded runs are here rather than behind a per-group lookup because
 * the question an administrator actually asks is "was something redone that
 * should not have been", which is a question about all of them at once. Each
 * row names the run, so its results can still be opened — the superseded run
 * keeps every ballot it was given.
 */
export async function GET(request: Request): Promise<NextResponse> {
  try {
    const token = await verifyBearerToken(request);
    requireAdminClaim(token);

    const db = getAdminDb();
    const [requestSnapshot, runSnapshot] = await Promise.all([
      db.collection("redoRequests").limit(REQUEST_LIMIT).get(),
      // Ordering by the stamp only returns campaigns that carry it, which is
      // exactly the superseded ones, and needs no composite index.
      db.collection("campaigns").orderBy("supersededAt", "desc").limit(RUN_LIMIT).get(),
    ]);

    const requests: RedoRequestRecord[] = requestSnapshot.docs.map((snapshot) => {
      const data = snapshot.data() ?? {};
      return {
        id: snapshot.id,
        groupId: text(data.groupId, ""),
        groupName: text(data.groupName, "Group"),
        campaignId: text(data.campaignId, ""),
        eventId: text(data.eventId, ""),
        eventTitle: text(data.eventTitle, "Evaluation"),
        requestedByUid: text(data.requestedByUid, ""),
        requestedByName: text(data.requestedByName, "A leader"),
        reason: text(data.reason, ""),
        status: data.status === "approved" || data.status === "declined" ? data.status : "pending",
        createdAt: isoOrNull(data.createdAt),
        decidedAt: isoOrNull(data.decidedAt),
        decidedByUid: safeId(data.decidedByUid) ? (data.decidedByUid as string) : null,
        replacementCampaignId: safeId(data.replacementCampaignId)
          ? (data.replacementCampaignId as string)
          : null,
      };
    }).sort((left, right) => {
      // Anything still waiting on a decision comes first; the rest is history,
      // newest first.
      if ((left.status === "pending") !== (right.status === "pending")) {
        return left.status === "pending" ? -1 : 1;
      }
      return (right.createdAt ?? "").localeCompare(left.createdAt ?? "");
    });

    const groupIds = [...new Set(runSnapshot.docs
      .map((snapshot) => snapshot.data()?.rosterCommitteeId)
      .filter((id): id is string => safeId(id)))];
    const groupNames = new Map<string, string>();
    if (groupIds.length > 0) {
      const groups = await db.getAll(...groupIds.map((id) => db.doc(`committees/${id}`)));
      for (const group of groups) {
        const name = group.data()?.name;
        if (group.exists && typeof name === "string") groupNames.set(group.id, name);
      }
    }

    const superseded: SupersededRun[] = runSnapshot.docs.flatMap((snapshot) => {
      const data = snapshot.data() ?? {};
      if (!safeId(data.supersededBy)) return [];
      const groupId = safeId(data.rosterCommitteeId) ? (data.rosterCommitteeId as string) : "";
      return [{
        campaignId: snapshot.id,
        groupId,
        groupName: groupNames.get(groupId) ?? groupId ?? "Group",
        eventId: safeId(data.eventId) ? (data.eventId as string) : null,
        title: text(data.title, "Evaluation"),
        runVersion: Number.isInteger(data.runVersion) && Number(data.runVersion) > 0
          ? Number(data.runVersion)
          : 1,
        supersededBy: data.supersededBy as string,
        supersededAt: isoOrNull(data.supersededAt),
        openedAt: isoOrNull(data.rosterFrozenAt),
        // The reason lives on the run that replaced this one, so it is read
        // back from there rather than duplicated onto both.
        reason: text(data.redoReason, ""),
      }];
    });

    // The reason was written onto the replacement, so each superseded row is
    // told why by the run that took its place.
    const reasonByReplacement = new Map(runSnapshot.docs.map((snapshot) =>
      [snapshot.id, text(snapshot.data()?.redoReason, "")]));
    const replacementIds = superseded.map((run) => run.supersededBy)
      .filter((id) => !reasonByReplacement.has(id));
    if (replacementIds.length > 0) {
      const replacements = await db.getAll(...[...new Set(replacementIds)]
        .map((id) => db.doc(`campaigns/${id}`)));
      for (const replacement of replacements) {
        reasonByReplacement.set(replacement.id, text(replacement.data()?.redoReason, ""));
      }
    }
    for (const run of superseded) {
      run.reason = reasonByReplacement.get(run.supersededBy) ?? run.reason;
    }

    const overview: RedoOverview = { requests, superseded };
    return NextResponse.json(overview);
  } catch (error) {
    return sendError(error, "redo requests route");
  }
}
