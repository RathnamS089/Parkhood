import { Bell, Bookmark, CalendarDays, CalendarRange, Compass, LayoutDashboard, ParkingSquare, User, Wallet } from "lucide-react";

export const DRIVER_NAV = [
  { href: "/", label: "Explore", Icon: Compass },
  { href: "/bookings", label: "Bookings", Icon: CalendarDays },
  { href: "/saved", label: "Saved", Icon: Bookmark },
  { href: "/notifications", label: "Alerts", Icon: Bell },
  { href: "/profile", label: "Profile", Icon: User },
] as const;

export const HOST_NAV = [
  { href: "/host", label: "Dashboard", Icon: LayoutDashboard },
  { href: "/host/schedule", label: "Schedule", Icon: CalendarRange },
  { href: "/host/parking", label: "My parking", Icon: ParkingSquare },
  { href: "/host/revenue", label: "Earnings", Icon: Wallet },
  { href: "/profile", label: "Profile", Icon: User },
] as const;
