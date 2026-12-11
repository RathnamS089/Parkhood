import { describe, expect, it } from "vitest";
import { checkPassword, generatePassword } from "@shared/lib/password";
import { formatPlateInput, parsePlate, plateHint } from "@shared/lib/plates";
import { passwordSchema, registrationSchema } from "@shared/lib/validation";

describe("password strength", () => {
  it("rejects short, common, local and patterned passwords", () => {
    for (const pw of ["short1A!", "Password123!", "P@ssw0rd!2024", "Bangalore@123", "IloveBengaluru99", "1234567890", "Aaaaaa1234!x", "Qwerty!2345x"]) {
      expect(checkPassword(pw).ok, pw).toBe(false);
    }
  });
  it("rejects passwords containing the user's name or email", () => {
    expect(checkPassword("Rathnam#2026x", { name: "Rathnam S" }).ok).toBe(false);
    expect(checkPassword("butcher-Zq9!pw", { email: "butcher@example.com" }).message).toMatch(/name or email/);
  });
  it("accepts strong passwords and needs upper, lower and a digit", () => {
    expect(checkPassword("Tq7#mangoRiver").ok).toBe(true);
    expect(checkPassword("Purple elephant rides auto 9").ok).toBe(true);
    expect(checkPassword("purple elephant rides auto daily").ok).toBe(false);
  });
  it("generates passwords that pass its own check", () => {
    for (let i = 0; i < 50; i++) {
      const pw = generatePassword();
      expect(pw).toMatch(/^[A-Za-z2-9]{4}(-[A-Za-z2-9]{4}){3}$/);
      expect(checkPassword(pw).ok).toBe(true);
    }
  });
  it("is enforced by the shared schema", () => {
    expect(passwordSchema.safeParse("abc12345").success).toBe(false);
    expect(passwordSchema.safeParse("Tq7#mangoRiver").success).toBe(true);
  });
});

describe("registration numbers", () => {
  it("normalises and formats Bengaluru plates", () => {
    const r = parsePlate("ka-05-mn-1234");
    expect(r.ok && r.plate).toMatchObject({ canonical: "KA05MN1234", display: "KA 05 MN 1234", bengaluruArea: "Jayanagar" });
    expect(plateHint("KA51AB1")).toBe("Bengaluru · Electronic City RTO (KA 51)");
    expect(plateHint("KA19P123")).toBe("Karnataka · KA 19");
  });
  it("accepts other states, Delhi codes and BH series", () => {
    expect(registrationSchema.parse("mh 12 de 1433")).toBe("MH12DE1433");
    expect(registrationSchema.parse("DL 1C AB 1234")).toBe("DL1CAB1234");
    expect(registrationSchema.parse("TN9AA99")).toBe("TN09AA99");
    expect(registrationSchema.parse("22 BH 1234 AB")).toBe("22BH1234AB");
    expect(plateHint("MH12DE1433")).toMatch(/Maharashtra/);
  });
  it("rejects malformed plates", () => {
    for (const p of ["HELLO", "XX05MN1234", "KA05MN0000", "KA00AB1234", "19BH1234AB", "KA05MNOP1234", ""]) {
      expect(registrationSchema.safeParse(p).success, p).toBe(false);
    }
  });
  it("spaces groups as you type", () => {
    expect(formatPlateInput("ka05mn12")).toBe("KA 05 MN 12");
    expect(formatPlateInput("22bh1234ab")).toBe("22 BH 1234 AB");
  });
});
