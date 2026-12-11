"use client";
/**
 * React wrappers for the procedural 3D vehicles. three.js is loaded on demand
 * (dynamic import inside effects), so screens that never show a car don't pay
 * for it, and server rendering only ever sees the light fallback.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Move3d } from "lucide-react";
import type { SiteSpace, Vehicle, VehicleType } from "@shared/driver/types";
import { cn } from "@/lib/utils";
import { VehicleIcon } from "../parking-card";
import { carSpecFor, STYLE_LABEL, type CarSpec } from "./spec";
import type { FitStage, Viewer } from "./scene";

type V = Pick<Vehicle, "type" | "make" | "model" | "colour"> & Partial<Pick<Vehicle, "fuel" | "length_cm" | "width_cm" | "height_cm">>;

function cssVar(name: string, fallback: string) {
  if (typeof window === "undefined") return fallback;
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v.startsWith("#") ? v : fallback;
}

function Fallback({ type, className }: { type: VehicleType; className?: string }) {
  return (
    <div className={cn("flex size-full items-center justify-center", className)}>
      <VehicleIcon type={type} className="size-10 text-muted-foreground/60" />
    </div>
  );
}

/** Live, draggable 3D view of a vehicle, optionally parked in a bay. */
function Stage3D({ spec, type, stage, autoRotate, label, className, children }: {
  spec: CarSpec; type: VehicleType; stage?: FitStage | null; autoRotate?: boolean; label: string; className?: string; children?: React.ReactNode;
}) {
  const host = useRef<HTMLDivElement>(null);
  const viewer = useRef<Viewer | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "none">("loading");
  const props = useRef({ spec, stage, autoRotate });

  useEffect(() => {
    let cancelled = false;
    import("./scene").then((m) => {
      if (cancelled || !host.current) return;
      if (!m.webglAvailable()) { setState("none"); return; }
      try {
        const theme = { ok: cssVar("--pop", "#12b886"), bad: "#e0484f", floor: "#dfe4e0" };
        viewer.current = m.mountViewer(host.current, { ...props.current, theme });
        setState("ready");
      } catch {
        setState("none");
      }
    }).catch(() => !cancelled && setState("none"));
    return () => {
      cancelled = true;
      viewer.current?.dispose();
      viewer.current = null;
    };
    // Mount once; later prop changes go through update() below.
  }, []);

  const stageKey = stage ? JSON.stringify(stage) : "";
  useEffect(() => {
    const theme = { ok: cssVar("--pop", "#12b886"), bad: "#e0484f", floor: "#dfe4e0" };
    props.current = { spec, stage, autoRotate };
    viewer.current?.update({ ...props.current, theme });
    // stageKey stands in for the stage object's contents.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spec.key, stageKey, autoRotate]);

  return (
    <div className={cn("relative isolate overflow-hidden rounded-xl bg-[radial-gradient(ellipse_at_50%_35%,var(--card),var(--muted))]", className)} role="img" aria-label={label}>
      <div ref={host} className="absolute inset-0" aria-hidden />
      {state !== "ready" && <Fallback type={type} className={cn("absolute inset-0", state === "loading" && "animate-pulse")} />}
      {state === "ready" && (
        <span className="pointer-events-none absolute right-2 top-2 inline-flex items-center gap-1 rounded-full bg-background/80 px-2 py-0.5 text-[11px] text-muted-foreground backdrop-blur">
          <Move3d className="size-3" aria-hidden />Drag to turn
        </span>
      )}
      {children}
    </div>
  );
}

function describe(v: V, spec: CarSpec) {
  const name = [v.make, v.model].filter(Boolean).join(" ") || STYLE_LABEL[spec.style];
  return `3D model of a ${v.colour ? v.colour.toLowerCase() + " " : ""}${name}, about ${spec.length.toFixed(1)} m long and ${spec.width.toFixed(1)} m wide`;
}

/** Turntable preview, used while adding or editing a vehicle. */
export function Car3D({ vehicle, className, autoRotate = true }: { vehicle: V; className?: string; autoRotate?: boolean }) {
  const spec = useMemo(() => carSpecFor(vehicle), [vehicle]);
  return (
    <Stage3D spec={spec} type={vehicle.type} autoRotate={autoRotate} label={describe(vehicle, spec)} className={className}>
      <span className="pointer-events-none absolute bottom-2 left-2 rounded-full bg-background/80 px-2 py-0.5 text-[11px] font-medium tabular-nums text-muted-foreground backdrop-blur">
        {STYLE_LABEL[spec.style]} · {spec.length.toFixed(2)} × {spec.width.toFixed(2)} × {spec.height.toFixed(2)} m
      </span>
    </Stage3D>
  );
}

/** The car parked in the bay it is booking, with the gate it drives through. */
export function FitPreview3D({ vehicle, space, entrance, fits, className }: {
  vehicle: V; space: SiteSpace; entrance: { width_cm: number; height_cm: number | null }; fits: boolean; className?: string;
}) {
  const spec = useMemo(() => carSpecFor(vehicle), [vehicle]);
  const stage: FitStage = useMemo(() => ({
    bay: { length: space.length_cm / 100, width: space.width_cm / 100, height: space.height_cm ? space.height_cm / 100 : null },
    gate: { width: entrance.width_cm / 100, height: entrance.height_cm ? entrance.height_cm / 100 : null },
    fits,
  }), [space.length_cm, space.width_cm, space.height_cm, entrance.width_cm, entrance.height_cm, fits]);
  const lengthGap = space.length_cm - Math.round(spec.length * 100);
  const sideGap = Math.round((space.width_cm - spec.width * 100) / 2);
  const gateGap = entrance.width_cm - Math.round(spec.width * 100);
  const chip = (ok: boolean, text: string) => (
    <span className={cn("rounded-full px-2.5 py-1 text-[13px] font-medium tabular-nums backdrop-blur", ok ? "bg-accent-soft/90 text-accent-text" : "bg-destructive/15 text-destructive")}>{text}</span>
  );
  const label = `${describe(vehicle, spec)}, parked in bay ${space.label}. ${fits ? "It fits." : "It does not fit."}`;
  return (
    <Stage3D spec={spec} type={vehicle.type} stage={stage} label={label} className={className}>
      <div className="pointer-events-none absolute inset-x-3 bottom-3 flex flex-wrap gap-1.5">
        {chip(lengthGap >= 0, `Length ${lengthGap >= 0 ? "+" : ""}${lengthGap} cm`)}
        {chip(sideGap >= 0, `Sides ${sideGap >= 0 ? "+" : ""}${sideGap} cm each`)}
        {chip(gateGap >= 20, `Gate ${gateGap >= 0 ? "+" : ""}${gateGap} cm`)}
      </div>
    </Stage3D>
  );
}

/** A still image of the vehicle for lists and chips, from one shared renderer. */
export function CarThumb({ vehicle, className }: { vehicle: V; className?: string }) {
  const spec = useMemo(() => carSpecFor(vehicle), [vehicle]);
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    import("./scene").then((m) => {
      if (cancelled || !m.webglAvailable()) return;
      return m.carSnapshot(spec).then((url) => { if (!cancelled) setSrc(url); });
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [spec]);
  return (
    <span className={cn("relative inline-flex items-center justify-center overflow-hidden", className)}>
      {src
        // eslint-disable-next-line @next/next/no-img-element -- data URL rendered in the browser
        ? <img src={src} alt="" className="size-full object-contain" draggable={false} />
        : <VehicleIcon type={vehicle.type} className="size-1/2 max-h-5 max-w-5" />}
    </span>
  );
}
