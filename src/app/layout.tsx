import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";

function publicOrigin(): URL {
  const space = process.env.SPACE_HOST?.trim();
  if (space) return new URL(`https://${space}`);
  return new URL(process.env.NEXT_PUBLIC_APP_URL?.trim() || "http://localhost:7860");
}

export const generateMetadata = (): Metadata => ({
  metadataBase: publicOrigin(),
  title: "Hugging Face Wrapped 2026 (unofficial)",
  description: "Your year on Hugging Face, unwrapped: what you built, what you loved and who you became on the Hub in 2026. Unofficial personal project, not affiliated with Hugging Face.",
  icons: { icon: "/images/huggies/hf-logo.png" },
  openGraph: {
    title: "Hugging Face Wrapped 2026 (unofficial)",
    description: "Your year on Hugging Face, unwrapped. Unofficial personal project, not affiliated with Hugging Face.",
    images: ["/images/og.png"],
  },
  twitter: { card: "summary_large_image", images: ["/images/og.png"] },
  // The app ships its own palettes; ask the Dark Reader extension not to repaint them.
  other: { "darkreader-lock": "true" },
});

export const viewport: Viewport = {
  themeColor: "#0B0F19",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <link rel="preload" href="/fonts/SourceSans3-Black.ttf" as="font" type="font/ttf" crossOrigin="" />
        <link rel="preload" href="/fonts/InstrumentSerif-Italic.ttf" as="font" type="font/ttf" crossOrigin="" />
      </head>
      <body>
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-full focus:bg-ink focus:px-4 focus:py-2 focus:font-bold focus:text-white"
        >
          Skip to content
        </a>
        {children}
      </body>
    </html>
  );
}
