import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
const { safeNext } = await import("@/lib/auth");

describe("safeNext", () => {
  it("allows only same-site relative paths", () => {
    expect(safeNext("/bookings")).toBe("/bookings");
    expect(safeNext("//evil.com")).toBe("/explore");
    expect(safeNext("https://evil.com")).toBe("/explore");
    expect(safeNext("/\\evil.com")).toBe("/explore");
    expect(safeNext(null)).toBe("/explore");
  });
});
