import { describe, expect, it } from "vitest";
import { onboardingSchema, phoneSchema, registrationSchema, vehicleSchema } from "@shared/lib/validation";

describe("validation", () => {
  it("normalises Indian mobile numbers", () => {
    expect(phoneSchema.parse("98765 43210")).toBe("+919876543210");
    expect(phoneSchema.parse("+919876543210")).toBe("+919876543210");
    expect(phoneSchema.safeParse("12345").success).toBe(false);
    expect(phoneSchema.safeParse("5876543210").success).toBe(false);
  });

  it("normalises registration numbers including BH series", () => {
    expect(registrationSchema.parse("ka 05 mn 1234")).toBe("KA05MN1234");
    expect(registrationSchema.parse("22BH1234AA")).toBe("22BH1234AA");
    expect(registrationSchema.safeParse("HELLO").success).toBe(false);
  });

  it("coerces optional vehicle dimensions", () => {
    const v = vehicleSchema.parse({ vehicle_class: "suv", registration_number: "KA01AB1234", make_model: "Creta", length_cm: "430", width_cm: "" });
    expect(v.length_cm).toBe(430);
    expect(v.width_cm).toBeNull();
  });

  it("requires terms acceptance during onboarding", () => {
    expect(onboardingSchema.safeParse({ full_name: "Asha", phone: "9876543210" }).success).toBe(false);
    expect(onboardingSchema.safeParse({ full_name: "Asha", phone: "9876543210", accept_terms: true }).success).toBe(true);
  });
});
