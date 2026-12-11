import { DriverRoot } from "@/components/driver/driver-root";

export default function DriverLayout({ children }: LayoutProps<"/">) {
  return <DriverRoot>{children}</DriverRoot>;
}
