/**
 * One commission everywhere: the shared constant, the owner link, the admin
 * space, the host workspace and the database default all agree.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { COMMISSION_BPS as ADMIN_BPS } from "@shared/admin/lib";
import { COMMISSION_BPS, hostPayout, hostTakeHome } from "@shared/lib/commission";
import { hostTakeHome as listingTakeHome } from "@shared/lib/listing";
import { ownerPayout } from "@shared/lib/owner-link/transitions";
import { COMMISSION_BPS as HOST_BPS, commissionOf, takeHome } from "@shared/owner/domain";

const root = resolve(__dirname, "../../..");

describe("commission", () => {
  it("is 15% of the parking fee, rounded to the paisa, and the owner keeps the rest", () => {
    expect(COMMISSION_BPS).toBe(1500);
    expect(hostTakeHome(8000)).toEqual({ commission: 1200, payout: 6800 });
    expect(hostTakeHome(333)).toEqual({ commission: 50, payout: 283 });
    expect(hostPayout(16000)).toBe(13600);
    expect(listingTakeHome(16000)).toEqual(hostTakeHome(16000));
  });

  it("is the same in the owner link, the admin space, the host workspace and the database", () => {
    expect(ownerPayout(16000)).toBe(hostPayout(16000));
    expect(ADMIN_BPS).toBe(COMMISSION_BPS);
    expect(HOST_BPS).toBe(COMMISSION_BPS);
    expect({ commission: commissionOf(16000), payout: takeHome(16000) }).toEqual(hostTakeHome(16000));
    const migrations = join(root, "backend/supabase/migrations");
    const sql = readdirSync(migrations).filter((f) => f.endsWith(".sql")).map((f) => readFileSync(join(migrations, f), "utf8")).join("\n");
    expect(sql).toContain(`('commission_bps', '${COMMISSION_BPS}'`);
    for (const m of sql.matchAll(/config_int\('commission_bps', (\d+)\)/g)) expect(Number(m[1])).toBe(COMMISSION_BPS);
  });
});
