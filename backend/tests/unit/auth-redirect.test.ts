import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@backend/lib/supabase/server", () => ({ createClient: vi.fn() }));
const { safeNext } = await import("@backend/lib/auth");

describe("safeNext", () => {
  it("allows only same-site relative paths", () => {
    expect(safeNext("/bookings")).toBe("/bookings");
    expect(safeNext("//evil.com")).toBe("/");
    expect(safeNext("https://evil.com")).toBe("/");
    expect(safeNext("/\\evil.com")).toBe("/");
    expect(safeNext(null)).toBe("/");
  });
});
