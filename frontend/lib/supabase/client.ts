"use client";
import { createBrowserClient } from "@supabase/ssr";
import { publicEnv } from "@shared/lib/env";

let client: ReturnType<typeof createBrowserClient> | undefined;

export function getBrowserClient() {
  if (!publicEnv.NEXT_PUBLIC_SUPABASE_URL || !publicEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    throw new Error("Supabase is not configured");
  }
  client ??= createBrowserClient(publicEnv.NEXT_PUBLIC_SUPABASE_URL, publicEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY);
  return client;
}
