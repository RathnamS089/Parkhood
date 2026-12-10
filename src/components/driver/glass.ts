"use client";
import { useTheme } from "next-themes";

/**
 * Which Liquid Glass to use. Clear glass paints what lies behind it from the
 * page itself and can't see CSS filters, so dark mode (which darkens the map
 * with a filter) gets tinted glass instead.
 */
export function useGlass() {
  const { resolvedTheme } = useTheme();
  const dark = resolvedTheme === "dark";
  return dark ? { material: "tinted" as const, tint: "bg-[#22262b] text-white" } : { material: "clear" as const, tint: "" };
}
