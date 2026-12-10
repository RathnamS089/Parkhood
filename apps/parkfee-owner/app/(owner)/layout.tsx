import type { ReactNode } from "react";
import { OwnerApp } from "../../components/owner/OwnerApp";

export default function OwnerLayout({ children }: { children: ReactNode }) {
  return <OwnerApp>{children}</OwnerApp>;
}
