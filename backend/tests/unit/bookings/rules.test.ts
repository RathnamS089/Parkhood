import { describe, expect, it } from "vitest";
import { gstPaise, platformFeePaise, priceForDb, serverQuote } from "@backend/lib/bookings/pricing";
import { fitProblem, listingTermsVersion, splitTermLines, termsVersion, windowProblem } from "@backend/lib/bookings/rules";

const at = (local: string) => new Date(`${local}+05:30`).toISOString();
const NOW = Date.parse(at("2027-01-13T09:05:00"));
const LIMITS = { min_minutes: 60, max_minutes: 720, min_notice_minutes: 30, advance_booking_days: 14 };

describe("windowProblem (same rules as search_parking)", () => {
  it("accepts a normal window", () => {
    expect(windowProblem(LIMITS, at("2027-01-13T10:00:00"), at("2027-01-13T12:00:00"), NOW)).toBeNull();
  });
  it("explains every refusal in plain words", () => {
    expect(windowProblem(LIMITS, at("2027-01-13T12:00:00"), at("2027-01-13T10:00:00"), NOW)).toBe("Departure must be after arrival.");
    expect(windowProblem(LIMITS, at("2027-01-13T10:15:00"), at("2027-01-13T12:00:00"), NOW)).toBe("Times must be on 30-minute steps.");
    expect(windowProblem(LIMITS, at("2027-01-13T07:00:00"), at("2027-01-13T09:00:00"), NOW)).toBe("That time has already passed.");
    expect(windowProblem(LIMITS, at("2027-01-13T09:30:00"), at("2027-01-13T11:00:00"), NOW)).toBe("This owner needs 30 minutes notice. Pick a later start.");
    expect(windowProblem({ ...LIMITS, min_notice_minutes: 120 }, at("2027-01-13T10:00:00"), at("2027-01-13T12:00:00"), NOW)).toBe("This owner needs 2 hours notice. Pick a later start.");
    expect(windowProblem({ ...LIMITS, min_notice_minutes: 0 }, at("2027-01-13T09:00:00"), at("2027-01-13T11:00:00"), NOW)).toBe("That start time has passed. Pick a later one.");
    expect(windowProblem(LIMITS, at("2027-01-28T10:00:00"), at("2027-01-28T12:00:00"), NOW)).toBe("You can book up to 14 days ahead here.");
    expect(windowProblem(LIMITS, at("2027-01-13T10:00:00"), at("2027-01-13T10:30:00"), NOW)).toBe("Minimum stay here is 1 h.");
    expect(windowProblem(LIMITS, at("2027-01-13T10:00:00"), at("2027-01-13T22:30:00"), NOW)).toBe("Maximum stay here is 12 h.");
    expect(windowProblem({ ...LIMITS, max_minutes: 43200 }, at("2027-01-13T10:00:00"), at("2027-01-14T10:30:00"), NOW)).toBe("A booking can be up to 24 hours long.");
  });
  it("lets a start inside the notice's last minute through, like search_parking", () => {
    expect(windowProblem({ ...LIMITS, min_notice_minutes: 56 }, at("2027-01-13T10:00:00"), at("2027-01-13T11:00:00"), NOW)).toBeNull();
    expect(windowProblem({ ...LIMITS, min_notice_minutes: 57 }, at("2027-01-13T10:00:00"), at("2027-01-13T11:00:00"), NOW)).not.toBeNull();
  });
});

describe("owner's terms version", () => {
  it("is the same fingerprint the listing details route sends (site.terms_version)", () => {
    // Pinned: GET /driver/parking/:id must produce these for the same lines.
    expect(termsVersion(["No overnight parking", "Reverse in, please"])).toBe("t-z0pppr");
    expect(termsVersion([])).toBe("t-ztntfp");
  });
  it("reads house rules, then restrictions, one per line, without bullets", () => {
    expect(splitTermLines("- No overnight parking\r\n\n• Reverse in, please ")).toEqual(["No overnight parking", "Reverse in, please"]);
    expect(listingTermsVersion({ house_rules: "- No overnight parking", restrictions: "* Reverse in, please" })).toBe("t-z0pppr");
    expect(listingTermsVersion({ house_rules: null, restrictions: null })).toBe("t-ztntfp");
  });
});

describe("fitProblem (shared/lib/fit.ts rules)", () => {
  const space = { length_cm: 450, width_cm: 230, max_height_cm: 210, entrance_width_cm: 260, supported_classes: ["hatchback", "sedan"] as const };
  const car = { vehicle_class: "sedan" as const, length_cm: 440, width_cm: 180, height_cm: 150 };
  it("passes when one space fits", () => {
    expect(fitProblem([{ ...space, supported_classes: [...space.supported_classes] }], car)).toBeNull();
  });
  it("names the problem", () => {
    const s = { ...space, supported_classes: [...space.supported_classes] };
    expect(fitProblem([s], { ...car, vehicle_class: "suv" })).toBe("This space doesn't take that vehicle type.");
    expect(fitProblem([s], { ...car, length_cm: 470 })).toBe("Your vehicle doesn't fit this space: space is 20 cm too short.");
    expect(fitProblem([{ ...s, entrance_width_cm: 190 }], car)).toMatch(/gate is 190 cm/);
  });
  it("is fine when any one of several spaces fits", () => {
    const s = { ...space, supported_classes: [...space.supported_classes] };
    expect(fitProblem([{ ...s, length_cm: 400 }, s], car)).toBeNull();
  });
});

describe("serverQuote", () => {
  const id = "6b1f0c2e-8a4d-4c7e-9f00-000000000001";
  it("prices per started 30 minutes, 10% platform fee, GST on the fee only", () => {
    const q = serverQuote(id, { hourly_paise: 4000 }, at("2027-01-13T10:00:00"), at("2027-01-13T12:00:00"));
    expect(q).toMatchObject({ parking_id: id, minutes: 120, parking_fee_paise: 8000, platform_fee_paise: 800, tax_paise: 144, total_paise: 8944, source: "backend" });
    expect(q.lines).toEqual([
      { label: "₹40 × 2 h", paise: 8000 },
      { label: "Platform fee", paise: 800 },
      { label: "GST (18% on platform fee)", paise: 144 },
    ]);
  });
  it("charges at least ₹5 platform fee", () => {
    expect(platformFeePaise(2500)).toBe(500);
    expect(platformFeePaise(0)).toBe(0);
    expect(gstPaise(500)).toBe(90);
    const q = serverQuote(id, { hourly_paise: 1000 }, at("2027-01-13T10:00:00"), at("2027-01-13T11:00:00"));
    expect(q).toMatchObject({ parking_fee_paise: 1000, platform_fee_paise: 500, tax_paise: 90, total_paise: 1590 });
  });
  it("uses the listing's weekend rate and keeps the pricing module's lines", () => {
    // 2027-01-16 is a Saturday.
    const q = serverQuote(id, { hourly_paise: 4000, weekend_hourly_paise: 6000 }, at("2027-01-16T10:00:00"), at("2027-01-16T12:00:00"));
    expect(q.parking_fee_paise).toBe(12000);
    expect(q.lines[0]).toEqual({ label: "Parking, 2 h", paise: 12000 });
  });
  it("hands the database the driver's side only (commission is added there)", () => {
    const q = serverQuote(id, { hourly_paise: 4000 }, at("2027-01-13T10:00:00"), at("2027-01-13T12:00:00"));
    expect(priceForDb(q)).toEqual({ parking_fee_paise: 8000, service_fee_paise: 800, tax_paise: 144, total_paise: 8944, breakdown: { minutes: 120, lines: q.lines, source: "backend" } });
  });
});
