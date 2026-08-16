import { NextResponse } from "next/server";
import { getAdminDb } from "../../../../lib/server/admin";
import { sendError, verifyBearerToken } from "../../../../lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The groups anybody signed in may join without being sent a code.
 *
 * Only what somebody needs in order to choose one: the name, and how many
 * people are in it. No roster, no scores, no leader — and nothing whatsoever
 * about the groups that are not public, which stay invisible to everyone
 * outside them.
 */
export async function GET(request: Request): Promise<NextResponse> {
  try {
    await verifyBearerToken(request);
    const db = getAdminDb();
    const snapshot = await db.collection("committees")
      .where("active", "==", true)
      .where("visibility", "==", "public")
      .get();

    const groups = await Promise.all(snapshot.docs.map(async (group) => {
      const members = await db.collection(`committees/${group.id}/members`)
        .where("active", "==", true)
        .count()
        .get();
      const name = group.data()?.name;
      return {
        id: group.id,
        name: typeof name === "string" ? name : group.id,
        memberCount: members.data().count,
      };
    }));

    groups.sort((left, right) => left.name.localeCompare(right.name));
    return NextResponse.json({ groups });
  } catch (error) {
    return sendError(error, "public groups route");
  }
}
