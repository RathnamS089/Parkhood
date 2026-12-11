/** Key-value storage: localStorage in the browser, memory elsewhere (tests, server render). */
export interface KV {
  get(key: string): string | null;
  set(key: string, value: string): void;
  remove(key: string): void;
}

const memory = new Map<string, string>();
export const memoryKV: KV = {
  get: (k) => memory.get(k) ?? null,
  set: (k, v) => void memory.set(k, v),
  remove: (k) => void memory.delete(k),
};

function browserKV(): KV | null {
  try {
    if (typeof window === "undefined" || !window.localStorage) return null;
    const ls = window.localStorage;
    return { get: (k) => ls.getItem(k), set: (k, v) => ls.setItem(k, v), remove: (k) => ls.removeItem(k) };
  } catch {
    return null;
  }
}

export const kv = (): KV => browserKV() ?? memoryKV;

export function readJSON<T>(key: string, fallback: T): T {
  const raw = kv().get(key);
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}
export function writeJSON(key: string, value: unknown) {
  kv().set(key, JSON.stringify(value));
}
