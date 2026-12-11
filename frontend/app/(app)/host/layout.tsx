import { requireOnboarded } from "@backend/lib/auth";

/** Host pages need the host role; /host/start handles signup itself. */
export default async function HostLayout({ children }: LayoutProps<"/host">) {
  await requireOnboarded("/host");
  return children;
}
