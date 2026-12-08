"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Bike, Car, Plus, Star, Trash2, Zap } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge, EmptyState } from "@/components/ui/misc";
import { VehicleFields, readVehicle } from "@/components/vehicles/vehicle-fields";
import { vehicleSchema } from "@/lib/validation";
import { parsePlate } from "@/lib/plates";
import { FUEL_LABELS } from "@/content/vehicle-catalog";
import { VEHICLE_CLASS_LABELS, type Vehicle } from "@/types/db";

export function VehicleManager({ initial }: { initial: Vehicle[] }) {
  const router = useRouter();
  const [vehicles, setVehicles] = useState(initial);
  const [adding, setAdding] = useState(initial.length === 0);
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [busy, setBusy] = useState<string | null>(null);

  async function add(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const raw = readVehicle(new FormData(e.currentTarget));
    const parsed = vehicleSchema.safeParse(raw);
    if (!parsed.success) {
      const errs: Record<string, string> = {};
      for (const i of parsed.error.issues) errs[String(i.path[0])] ??= i.message;
      return setErrors(errs);
    }
    setErrors({});
    setBusy("add");
    const res = await fetch("/api/vehicles", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(raw) });
    const body = await res.json().catch(() => null);
    setBusy(null);
    if (!res.ok) return toast.error(body?.error?.message ?? "Could not save vehicle");
    setVehicles((v) => [...v.map((x) => (body.vehicle.is_default ? { ...x, is_default: false } : x)), body.vehicle]);
    setAdding(false);
    toast.success("Vehicle added");
    router.refresh();
  }

  async function makeDefault(id: string) {
    setBusy(id);
    const res = await fetch(`/api/vehicles/${id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ is_default: true }) });
    setBusy(null);
    if (!res.ok) return toast.error("Could not update");
    setVehicles((v) => v.map((x) => ({ ...x, is_default: x.id === id })));
  }

  async function remove(id: string) {
    if (!window.confirm("Remove this vehicle?")) return;
    setBusy(id);
    const res = await fetch(`/api/vehicles/${id}`, { method: "DELETE" });
    setBusy(null);
    if (!res.ok) return toast.error("Could not remove vehicle");
    router.refresh();
    setVehicles((v) => v.filter((x) => x.id !== id));
    toast.success("Vehicle removed");
  }

  return (
    <div className="space-y-4">
      {vehicles.length === 0 && !adding && (
        <EmptyState icon={<Car />} title="No vehicles yet" description="Add your car or bike to start booking." />
      )}
      <ul className="space-y-3">
        {vehicles.map((v) => (
          <li key={v.id}>
            <Card className="pf-lift flex items-center gap-4 p-4">
              <div className="grid size-11 place-items-center rounded-full bg-accent-soft text-accent-text">{v.vehicle_class === "two_wheeler" ? <Bike className="size-5" aria-hidden /> : <Car className="size-5" aria-hidden />}</div>
              <div className="min-w-0 flex-1">
                <p className="font-medium">{v.make_model}</p>
                <p className="text-sm text-muted-foreground">
                  <span className="mr-1 rounded border border-foreground/30 px-1.5 py-px font-mono text-xs tracking-wider text-foreground">{(() => { const r = parsePlate(v.registration_number); return r.ok ? r.plate.display : v.registration_number; })()}</span>
                  {" "}{[VEHICLE_CLASS_LABELS[v.vehicle_class], v.colour, v.fuel_type && v.fuel_type !== "electric" ? FUEL_LABELS[v.fuel_type] : null].filter(Boolean).join(" · ")}
                </p>
                <div className="mt-1 flex gap-1.5">
                  {v.is_default && <Badge tone="success">Default</Badge>}
                  {v.is_ev && <Badge><Zap className="size-3" aria-hidden /> EV</Badge>}
                </div>
              </div>
              {!v.is_default && (
                <Button variant="ghost" size="icon" aria-label="Make default" onClick={() => makeDefault(v.id)} loading={busy === v.id}>
                  <Star />
                </Button>
              )}
              <Button variant="ghost" size="icon" aria-label={`Remove ${v.make_model}`} onClick={() => remove(v.id)} disabled={busy === v.id}>
                <Trash2 />
              </Button>
            </Card>
          </li>
        ))}
      </ul>
      {adding ? (
        <Card className="p-5">
          <form onSubmit={add} className="space-y-4" noValidate>
            <h2 className="font-display text-3xl font-extrabold leading-none">Add a vehicle</h2>
            <VehicleFields errors={errors} />
            <div className="flex gap-2">
              <Button type="submit" variant="accent" loading={busy === "add"}>Save vehicle</Button>
              {vehicles.length > 0 && <Button type="button" variant="ghost" onClick={() => setAdding(false)}>Cancel</Button>}
            </div>
          </form>
        </Card>
      ) : (
        <Button variant="outline" onClick={() => setAdding(true)}><Plus /> Add vehicle</Button>
      )}
    </div>
  );
}
