import type { Metadata, Viewport } from "next";
import { Inter, Instrument_Serif } from "next/font/google";
import { Providers } from "@/components/providers";
import { ServiceWorkerRegister } from "@/components/driver/sw-register";
import "./globals.css";

// Type: the system font on Apple devices (SF Pro, never embedded), Inter everywhere else,
// and one serif italic used only for the emphasised phrase in landing headlines.
const sans = Inter({ variable: "--font-inter", subsets: ["latin"], display: "swap" });
const serif = Instrument_Serif({ variable: "--font-instrument", subsets: ["latin"], weight: "400", style: "italic", display: "swap" });

export const metadata: Metadata = {
  title: { default: "ParkFee — private parking, by the hour", template: "%s · ParkFee" },
  description:
    "Book unused private parking near where you are going in Bengaluru, or earn from your empty driveway. Hourly, daily and monthly.",
  applicationName: "ParkFee",
  appleWebApp: { capable: true, title: "ParkFee", statusBarStyle: "default" },
  icons: { icon: "/icons/icon-192.png", apple: "/icons/apple-touch-icon.png" },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f7f7f3" },
    { media: "(prefers-color-scheme: dark)", color: "#101315" },
  ],
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en-IN" suppressHydrationWarning className={`${sans.variable} ${serif.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col font-sans">
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-md focus:bg-background focus:px-3 focus:py-2">
          Skip to content
        </a>
        <div aria-hidden className="pf-grain pointer-events-none fixed inset-0 z-[70]" />
        <Providers>{children}</Providers>
        <ServiceWorkerRegister />
      </body>
    </html>
  );
}
