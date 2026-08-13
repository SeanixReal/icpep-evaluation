import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-ui",
});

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
      <body className={inter.variable}>
        {children}
      </body>
    </html>
  );
}
