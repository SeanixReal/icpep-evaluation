/**
 * Delete the restored build cache before Next builds.
 *
 * Three production deployments in a row shipped current JavaScript with a
 * stale stylesheet: the markup had the new classes and the CSS chunk did not,
 * so the phone bar kept its old height, the header kept its old alignment, and
 * the topbar controls rendered at 18px because the rules sizing them never
 * arrived. Each time the fix was a manual "redeploy without build cache",
 * which only works if somebody remembers.
 *
 * Vercel restores `.next/cache` before running the build, and Turbopack's
 * persistent cache lives there. It was reusing a CSS artifact whose inputs had
 * changed. Removing the directory first means every build computes the
 * stylesheet from source.
 *
 * The cost is the incremental build, worth a few seconds on a project this
 * size. The alternative was shipping the wrong stylesheet, which cost three
 * deployments and a lot more than that to notice.
 *
 * `dev` runs it too, for the same reason at a smaller scale: a dev server
 * started on a cache from an earlier build serves that build's stylesheet, and
 * the symptom is identical -- edits appear to do nothing.
 *
 * It does not cover a dev server that goes stale while running. That is the
 * file watcher missing a change rather than a bad cache, and the fix there is
 * still to restart the server. If that happens often, try `next dev` without
 * Turbopack before assuming it is this.
 *
 * If Turbopack's cache invalidation is fixed upstream, delete this and put
 * `next build` and `next dev` back on their own.
 */
import { rmSync } from "node:fs";

const target = new URL("../.next/cache/", import.meta.url);
rmSync(target, { recursive: true, force: true });
console.log("Cleared .next/cache so the stylesheet is built from source.");
