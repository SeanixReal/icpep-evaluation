import type { Metadata } from "next";
import { DemoWorkbench } from "./workbench";

/**
 * An unlisted walkthrough of the real screens, filled with invented people.
 *
 * Nothing in the app links here; the address is the only way in. That makes it
 * unlisted, not private, so the page is built to be harmless to a stranger who
 * guesses it: no Firebase import, no sign-in, no route call, and no real name
 * or score anywhere in it. Search engines are told to keep it out of the index.
 */
export const metadata: Metadata = {
  title: "Walkthrough · ICpEP Member Evaluation",
  description: "An unlisted walkthrough of the evaluation screens using invented data.",
  robots: { index: false, follow: false, nocache: true },
};

export default function DemoPage() {
  return <DemoWorkbench />;
}
