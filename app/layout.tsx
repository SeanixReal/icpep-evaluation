import type { Metadata } from "next";
import { Archivo } from "next/font/google";
import "./globals.css";

const archivo = Archivo({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-archivo",
});

export const metadata: Metadata = {
  metadataBase: new URL("https://icpep-evaluation.vercel.app"),
  title: "ICpEP Member Evaluation",
  description: "Private peer evaluation for ICpEP committee groups.",
  openGraph: {
    title: "ICpEP Member Evaluation",
    description: "Score your group on ten criteria. One confidential ballot each.",
    type: "website",
    images: [{ url: "/og-icpep-evaluation.png", width: 1200, height: 630, alt: "ICpEP Member Evaluation" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "ICpEP Member Evaluation",
    description: "Score your group on ten criteria. One confidential ballot each.",
    images: ["/og-icpep-evaluation.png"],
  },
  icons: {
    icon: "/brand/icpeplogo.jpg",
    shortcut: "/brand/icpeplogo.jpg",
  },
};

/**
 * Apply the saved theme before first paint so a dark-mode member never sees a
 * white flash. Anything invalid falls through to the system preference.
 */
const themeBootstrap = `try{var t=localStorage.getItem("icpep-theme");if(t==="dark"||t==="light"){document.documentElement.dataset.theme=t}}catch(e){}`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeBootstrap }} />
      </head>
      <body className={archivo.variable}>
        {children}
      </body>
    </html>
  );
}
