import type { Metadata } from "next";
import "./globals.css";

const directionContract = `<!--
THESIS: A glass score sheet keeps peer evaluation as fast and legible as the paper rubric, not a survey wizard.
OWN-WORLD: Deep navy and electric blue frame a cloud workbook, frosted rails, one-pixel seams, and a functional score wheel.
STORY: A committee member signs in, moves through every target, checks default-10 values, and submits one confidential ballot.
FIRST VIEWPORT: A compact app bar sits above the campaign context, horizontal target rail, and centered ten-row workbook; the next action is always visible.
FORM: Operate workbook, mobile-first spreadsheet composition, seed key 7c5f28f8.
FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, and DESIGN.md
-->`;

export const metadata: Metadata = {
  metadataBase: new URL("https://icpep-evaluation.vercel.app"),
  title: "ICpEP Member Evaluation",
  description: "A private, mobile-first ICpEP peer evaluation workbook for committee members.",
  openGraph: {
    title: "ICpEP Member Evaluation",
    description: "Confidential peer review with simple 1–10 scoring.",
    type: "website",
    images: [{ url: "/og-icpep-evaluation.png", width: 1200, height: 630, alt: "ICpEP Member Evaluation" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "ICpEP Member Evaluation",
    description: "Confidential peer review with simple 1–10 scoring.",
    images: ["/og-icpep-evaluation.png"],
  },
  icons: {
    icon: "/brand/icpeplogo.jpg",
    shortcut: "/brand/icpeplogo.jpg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>
        <template dangerouslySetInnerHTML={{ __html: directionContract }} />
        {/*
          THESIS: A glass score sheet keeps peer evaluation as fast and legible as the paper rubric, not a survey wizard.
          OWN-WORLD: Deep navy and electric blue frame a cloud workbook, frosted rails, one-pixel seams, and a functional score wheel.
          STORY: A committee member signs in, moves through every target, checks default-10 values, and submits one confidential ballot.
          FIRST VIEWPORT: A compact app bar sits above the campaign context, horizontal target rail, and centered ten-row workbook; the next action is always visible.
          FORM: Operate workbook, mobile-first spreadsheet composition, seed key 7c5f28f8.
          FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, and DESIGN.md
        */}
        {children}
      </body>
    </html>
  );
}
