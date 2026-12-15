"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { errorMessage, LINK_EVENT } from "@/driver/services";

/** Load data from a service with loading, error and reload. Cancels stale results. */
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [state, setState] = useState<{ data: T | undefined; error: string | null; loading: boolean }>({ data: undefined, error: null, loading: true });
  const seq = useRef(0);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- deps are passed by the caller
  const run = useCallback(fn, deps);
  const load = useCallback(async (silent = false) => {
    const id = ++seq.current;
    if (!silent) setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const data = await run();
      if (id === seq.current) setState({ data, error: null, loading: false });
    } catch (e) {
      if (id === seq.current) setState((s) => ({ ...s, error: errorMessage(e), loading: false }));
    }
  }, [run]);
  useEffect(() => {
    void load();
  }, [load]);
  // Mock mode: the host workspace changed something (a new price, an accepted request), so reload quietly.
  useEffect(() => {
    const onLink = () => void load(true);
    window.addEventListener(LINK_EVENT, onLink);
    return () => window.removeEventListener(LINK_EVENT, onLink);
  }, [load]);
  const setData = useCallback((d: T) => setState({ data: d, error: null, loading: false }), []);
  return { ...state, reload: load, setData };
}
