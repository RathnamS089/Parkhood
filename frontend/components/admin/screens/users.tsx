"use client";
import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import { toast } from "sonner";
import { useAsync } from "@/driver/hooks/use-async";
import { fmtShortDate } from "@shared/driver/lib/time";
import { errorMessage } from "@/driver/services";
import { adminService } from "@/admin/service";
import type { AdminUser } from "@shared/admin/types";
import { Badge, Button, Card, ErrorState, Field, Input, MockBadge, Segmented, Sheet, Skeleton, Textarea } from "@/components/driver/ui";
import { AdminHeader, DemoNote, StatusBadge } from "../bits";

type Filter = "all" | "driver" | "host" | "suspended";

export function AdminUsersScreen() {
  const users = useAsync(() => adminService.users(), []);
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [target, setTarget] = useState<AdminUser | null>(null);

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (users.data ?? []).filter((u) =>
      (filter === "all" || (filter === "suspended" ? u.status === "suspended" : u.roles.includes(filter))) &&
      (!needle || u.name.toLowerCase().includes(needle) || (u.email ?? "").toLowerCase().includes(needle)));
  }, [users.data, q, filter]);

  async function lift(u: AdminUser) {
    try {
      await adminService.setSuspended(u.id, false);
      toast.success(`${u.name} can use ParkFee again`);
      void users.reload(true);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }

  return (
    <>
      <AdminHeader title="Users" subtitle="Suspending someone stops their sign-in, takes their spaces out of search and holds their payouts." />
      <DemoNote>Accounts in this browser are real sign-ins (suspend the demo driver, then try signing in as them). Hosts and other drivers are invented.</DemoNote>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <label className="relative min-w-[240px] flex-1 sm:max-w-sm">
          <span className="sr-only">Search users</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name or email" className="pl-9" />
        </label>
        <Segmented label="Show" size="sm" className="w-full sm:w-auto" value={filter} onChange={setFilter} options={[
          { value: "all", label: "All" }, { value: "driver", label: "Drivers" }, { value: "host", label: "Hosts" }, { value: "suspended", label: "Suspended" },
        ]} />
      </div>
      {users.error ? <ErrorState message={users.error} onRetry={() => void users.reload()} /> : (
        <Card className="relative overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="text-left text-[13px] text-muted-foreground">
              <tr className="border-b border-border">
                <th className="px-4 py-3 font-medium">Name</th>
                <th className="px-3 py-3 font-medium">Role</th>
                <th className="px-3 py-3 font-medium">Joined</th>
                <th className="px-3 py-3 text-right font-medium">Bookings</th>
                <th className="px-3 py-3 text-right font-medium">Spaces</th>
                <th className="px-3 py-3 font-medium">Status</th>
                <th className="px-4 py-3"><span className="sr-only">Action</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {!users.data ? <tr><td colSpan={7} className="p-4"><Skeleton className="h-48 w-full" /></td></tr> : rows.length === 0 ? (
                <tr><td colSpan={7} className="px-4 py-8 text-center text-muted-foreground">No one matches.</td></tr>
              ) : rows.map((u) => (
                <tr key={u.id}>
                  <td className="px-4 py-3">
                    <span className="flex items-center gap-2 font-medium">{u.name}{u.kind === "demo" && <MockBadge>Demo</MockBadge>}</span>
                    {u.email && <span className="block text-[13px] text-muted-foreground">{u.email}</span>}
                    {u.status === "suspended" && u.suspended_reason && <span className="mt-0.5 block text-[13px] text-destructive">“{u.suspended_reason}”</span>}
                  </td>
                  <td className="px-3 py-3"><span className="flex flex-wrap gap-1">{u.roles.map((r) => <Badge key={r} tone={r === "admin" ? "info" : "neutral"} className="capitalize">{r}</Badge>)}</span></td>
                  <td className="whitespace-nowrap px-3 py-3 text-muted-foreground">{u.joined_at ? fmtShortDate(u.joined_at) : "–"}</td>
                  <td className="px-3 py-3 text-right tabular-nums">{u.bookings}</td>
                  <td className="px-3 py-3 text-right tabular-nums">{u.listings}</td>
                  <td className="px-3 py-3"><StatusBadge status={u.status} /></td>
                  <td className="px-4 py-3 text-right">
                    {u.roles.includes("admin") ? null : u.status === "suspended"
                      ? <Button size="sm" variant="outline" onClick={() => void lift(u)}>Lift</Button>
                      : <Button size="sm" variant="ghost" className="text-destructive" onClick={() => setTarget(u)}>Suspend</Button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
      <SuspendSheet user={target} onClose={() => setTarget(null)} onDone={() => void users.reload(true)} />
    </>
  );
}

function SuspendSheet({ user, onClose, onDone }: { user: AdminUser | null; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const host = user?.roles.includes("host");
  function close() { setReason(""); setError(null); onClose(); }
  async function submit() {
    if (!user) return;
    setBusy(true);
    setError(null);
    try {
      await adminService.setSuspended(user.id, true, reason);
      toast.success(`${user.name} is suspended`);
      onDone();
      close();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Sheet open={Boolean(user)} onOpenChange={(o) => !o && close()} title={`Suspend ${user?.name ?? ""}`}
      description={host ? "They can't sign in, their spaces leave search and their payouts are held. Existing bookings stay." : "They can't sign in or book. Existing bookings stay."}
      footer={<Button block variant="danger" loading={busy} onClick={() => void submit()}>Suspend</Button>}>
      <Field label="Reason" htmlFor="suspend-reason" hint="Goes in the audit log.">
        <Textarea id="suspend-reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Three no-show complaints this week; asked to verify ID." />
      </Field>
      {error && <p role="alert" className="mt-2 text-sm text-destructive">{error}</p>}
    </Sheet>
  );
}
