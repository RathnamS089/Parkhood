"use client";
import { useCallback, useEffect, useState } from "react";
import type { LiveSlotState, RushSnapshot, TicketView } from "@shared/lib/rush/types";
import { errorMessage } from "@/driver/services/errors";
import { rushEnabled, rushService } from "@/driver/services/rush";

export interface RushRoom {
  /** False when the space doesn't use the line (request-to-book) or there's no rush server (tests). */
  on: boolean;
  ticket: TicketView | null;
  live: LiveSlotState[] | null;
  mine: number[];
  /** When the last update arrived, on this device's clock (for local countdowns). */
  receivedAt: number;
  connected: boolean;
  /** The driver had to wait in line at some point in this visit. */
  queued: boolean;
  error: string | null;
  leave(): Promise<void>;
  rejoin(): void;
}

/**
 * Joins the waiting room for a space and day, and keeps the ticket and the
 * live slot states up to date over Server-Sent Events. Rejoining after a
 * reload keeps the driver's place (the server knows this browser).
 */
export function useRush(parkingId: string, date: string, enabled: boolean): RushRoom {
  const on = enabled && rushEnabled();
  const [ticket, setTicket] = useState<TicketView | null>(null);
  const [snap, setSnap] = useState<RushSnapshot | null>(null);
  const [receivedAt, setReceivedAt] = useState(0);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  const [queued, setQueued] = useState(false);

  useEffect(() => {
    if (!on) return;
    let cancelled = false;
    let unsubscribe = () => {};
    /* eslint-disable react-hooks/set-state-in-effect -- resets the room when the space or day changes */
    setSnap(null);
    setTicket(null);
    setError(null);
    setQueued(false);
    /* eslint-enable react-hooks/set-state-in-effect */
    rushService.enter(parkingId, date).then((t) => {
      if (cancelled) return;
      if (t.state === "waiting") setQueued(true);
      setTicket(t);
      setReceivedAt(Date.now());
      unsubscribe = rushService.subscribe(parkingId, date, t.id, (s) => {
        if (cancelled) return;
        setSnap(s);
        if (s.ticket) {
          if (s.ticket.state === "waiting") setQueued(true);
          setTicket(s.ticket);
        }
        setReceivedAt(Date.now());
      }, setConnected);
    }).catch((e) => { if (!cancelled) setError(errorMessage(e)); });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [on, parkingId, date, round]);

  const leave = useCallback(async () => {
    if (!ticket) return;
    try {
      setTicket(await rushService.leave(ticket.id));
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [ticket]);

  return {
    on, ticket, live: snap?.slots ?? null, mine: snap?.mine ?? [], receivedAt, connected, queued, error,
    leave, rejoin: () => setRound((r) => r + 1),
  };
}

/** Re-renders every `ms` so countdowns move. */
export function useTicker(ms = 1000, active = true) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms, active]);
  return now;
}
