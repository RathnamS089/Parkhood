import type { Metadata, Viewport } from "next";
import "./style.css";

export const metadata: Metadata = {
  title: "ParkFee — Owner workspace",
  description: "Manage your parking spaces, bookings and earnings with ParkFee.",
  icons: { icon: "/owner-icon.svg", apple: "/owner-icon-192.png" },
  manifest: "/owner.webmanifest",
  appleWebApp: { capable: true, statusBarStyle: "default", title: "ParkFee Owner" },
};

export const viewport: Viewport = { themeColor: [{ media: "(prefers-color-scheme: light)", color: "#ffffff" }, { media: "(prefers-color-scheme: dark)", color: "#000000" }], width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
