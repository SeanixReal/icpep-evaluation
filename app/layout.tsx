import type { Metadata, Viewport } from "next";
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
 * The bottom bar is fixed to the bottom of a phone screen, which makes both of
 * these load-bearing rather than cosmetic.
 *
 * `viewportFit: "cover"` is what gives `env(safe-area-inset-bottom)` a real
 * value. The bar and the page padding both already asked for it; without the
 * opt-in it resolves to zero everywhere, so on a phone with a home indicator
 * the bar sat under it.
 *
 * `interactiveWidget: "resizes-content"` shrinks the layout viewport when the
 * on-screen keyboard opens. The default resizes only the visual viewport,
 * which leaves a fixed bar pinned to a bottom the person can no longer see —
 * it appears to detach and float over the form they are typing into.
 */
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
};

/**
 * Two decisions that have to be made before the first paint, not after it.
 *
 * The theme, so a dark-mode member never sees a white flash. Anything invalid
 * falls through to the system preference.
 *
 * And whether this browser was signed in, so the sign-in door is not painted
 * at somebody who already has a session. React cannot decide that in time:
 * hydration renders with the server snapshot, which cannot see localStorage,
 * so the door appeared for one paint on every cold load and only a soft
 * re-render afterwards looked right. The stylesheet reads this attribute.
 */
const themeBootstrap = `try{var t=localStorage.getItem("icpep-theme");if(t==="dark"||t==="light"){document.documentElement.dataset.theme=t}if(localStorage.getItem("icpep-session")==="1"){document.documentElement.dataset.session="restoring"}}catch(e){}`;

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
