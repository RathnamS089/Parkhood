"use client";
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { authService } from "@/driver/services";
import type { Session } from "@shared/driver/types";

interface Ctx { session: Session | null; loading: boolean; refresh(): Promise<void> }
const SessionContext = createContext<Ctx>({ session: null, loading: true, refresh: async () => {} });

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const refresh = useCallback(async () => {
    try {
      setSession(await authService.getSession());
    } catch {
      setSession(null);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial session load
    void refresh();
    return authService.onChange((s) => { setSession(s); setLoading(false); });
  }, [refresh]);
  return <SessionContext.Provider value={{ session, loading, refresh }}>{children}</SessionContext.Provider>;
}

export const useSession = () => useContext(SessionContext);
