import type { Metadata, Viewport } from "next";
import { Big_Shoulders, Martian_Mono, Schibsted_Grotesk } from "next/font/google";
import { Providers } from "@/components/providers";
import "./globals.css";

// Poster type system: condensed display caps, a friendly grotesk for reading, a narrow mono for labels.
const display = Big_Shoulders({ variable: "--font-poster", subsets: ["latin"], weight: ["700", "800", "900"] });
const sans = Schibsted_Grotesk({ variable: "--font-body", subsets: ["latin"], weight: ["400", "500", "600", "700"] });
const mono = Martian_Mono({ variable: "--font-code", subsets: ["latin"], axes: ["wdth"] });

export const metadata: Metadata = {
  title: { default: "ParkFee — private parking, by the hour", template: "%s · ParkFee" },
  description:
    "Book unused private parking near where you are going in Bengaluru, or earn from your empty driveway. Hourly, daily and monthly.",
  applicationName: "ParkFee",
  appleWebApp: { capable: true, title: "ParkFee", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#e8ecec" },
    { media: "(prefers-color-scheme: dark)", color: "#0f1442" },
  ],
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en-IN" suppressHydrationWarning className={`${display.variable} ${sans.variable} ${mono.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col font-sans">
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-md focus:bg-background focus:px-3 focus:py-2">
          Skip to content
        </a>
        <div aria-hidden className="pf-grain pointer-events-none fixed inset-0 z-[70]" />
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
