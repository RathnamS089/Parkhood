import type { DriverDetails, DriverDetailsInput, DriverDetailsPublic, IdType } from "@shared/driver/types";

/**
 * Driving licence and ID checks. Format checks only: they catch typos, they
 * don't prove the documents are real (that needs a DigiLocker/Parivahan
 * check on the backend later). The full ID number never leaves this step:
 * only its last 4 characters are stored.
 */

export const ID_LABEL: Record<IdType, string> = { aadhaar: "Aadhaar", pan: "PAN card", passport: "Passport", voter_id: "Voter ID" };
export const ID_HINT: Record<IdType, string> = {
  aadhaar: "12 digits, e.g. 2345 6789 0123",
  pan: "10 characters, e.g. ABCDE1234F",
  passport: "1 letter and 7 digits, e.g. K1234567",
  voter_id: "3 letters and 7 digits, e.g. ABC1234567",
};

const compact = (v: string) => v.toUpperCase().replace(/[\s-]/g, "");

/** Indian state/UT codes used on driving licences. */
const STATES = new Set("AN AP AR AS BR CH CG DD DL DN GA GJ HP HR JH JK KA KL LA LD MH ML MN MP MZ NL OD OR PB PY RJ SK TN TR TS UK UP WB".split(" "));

/** "KA01 20190012345" → "KA0120190012345". Format: state (2) + RTO (2) + year (4) + number (7). */
export function parseLicence(raw: string, now = new Date()): { ok: true; value: string } | { ok: false; error: string } {
  const v = compact(raw);
  if (!v) return { ok: false, error: "Enter your driving licence number." };
  const m = /^([A-Z]{2})(\d{2})(\d{4})(\d{7})$/.exec(v);
  if (!m) return { ok: false, error: "Licence numbers look like KA01 20190012345 (state, RTO, year, 7 digits)." };
  if (!STATES.has(m[1])) return { ok: false, error: `${m[1]} isn't an Indian state code.` };
  const year = Number(m[3]);
  if (year < 1950 || year > now.getFullYear()) return { ok: false, error: "The year in the licence number doesn't look right." };
  return { ok: true, value: v };
}

/* Verhoeff checksum, used by Aadhaar's last digit. */
const D = [[0,1,2,3,4,5,6,7,8,9],[1,2,3,4,0,6,7,8,9,5],[2,3,4,0,1,7,8,9,5,6],[3,4,0,1,2,8,9,5,6,7],[4,0,1,2,3,9,5,6,7,8],[5,9,8,7,6,0,4,3,2,1],[6,5,9,8,7,1,0,4,3,2],[7,6,5,9,8,2,1,0,4,3],[8,7,6,5,9,3,2,1,0,4],[9,8,7,6,5,4,3,2,1,0]];
const P = [[0,1,2,3,4,5,6,7,8,9],[1,5,7,6,2,8,3,0,9,4],[5,8,0,3,7,9,6,1,4,2],[8,9,1,6,0,4,3,5,2,7],[9,4,5,3,1,2,6,8,7,0],[4,2,8,6,5,7,3,9,0,1],[2,7,9,3,8,0,6,4,1,5],[7,0,4,6,9,1,3,2,5,8]];
const INV = [0,4,3,2,1,5,6,7,8,9];
export function verhoeffValid(num: string) {
  let c = 0;
  num.split("").reverse().forEach((ch, i) => { c = D[c][P[i % 8][Number(ch)]]; });
  return c === 0;
}
/** Check digit that makes `num + digit` Verhoeff-valid (used by tests and sample data). */
export function verhoeffDigit(num: string) {
  let c = 0;
  num.split("").reverse().forEach((ch, i) => { c = D[c][P[(i + 1) % 8][Number(ch)]]; });
  return String(INV[c]);
}

export function parseIdNumber(type: IdType, raw: string): { ok: true; value: string } | { ok: false; error: string } {
  const v = compact(raw);
  if (!v) return { ok: false, error: `Enter your ${ID_LABEL[type]} number.` };
  const bad = { ok: false as const, error: `That doesn't look like a ${ID_LABEL[type]} number (${ID_HINT[type]}).` };
  switch (type) {
    case "aadhaar":
      if (!/^[2-9]\d{11}$/.test(v)) return bad;
      if (!verhoeffValid(v)) return { ok: false, error: "That Aadhaar number has a typo (the check digit doesn't match)." };
      return { ok: true, value: v };
    case "pan": return /^[A-Z]{5}\d{4}[A-Z]$/.test(v) ? { ok: true, value: v } : bad;
    case "passport": return /^[A-Z]\d{7}$/.test(v) ? { ok: true, value: v } : bad;
    case "voter_id": return /^[A-Z]{3}\d{7}$/.test(v) ? { ok: true, value: v } : bad;
  }
}

/** Validates and reduces what the driver typed to what is kept: full licence, ID type, ID last 4. */
export function toStoredDetails(input: DriverDetailsInput, now = new Date()): { ok: true; value: Omit<DriverDetails, "updated_at"> } | { ok: false; field: keyof DriverDetailsInput; error: string } {
  const lic = parseLicence(input.licence_number, now);
  if (!lic.ok) return { ok: false, field: "licence_number", error: lic.error };
  const id = parseIdNumber(input.id_type, input.id_number);
  if (!id.ok) return { ok: false, field: "id_number", error: id.error };
  return { ok: true, value: { licence_number: lic.value, id_type: input.id_type, id_last4: id.value.slice(-4) } };
}

/** "KA01••••••••345" style: enough for an owner to compare at the gate. */
/** State and last 4 characters only, e.g. "KA0120190012345" -> "KA •••• 2345". */
export function maskLicence(v: string) {
  const s = compact(v);
  return s.length <= 6 ? s : `${s.slice(0, 2)} •••• ${s.slice(-4)}`;
}

export function publicDetails(d: DriverDetails): DriverDetailsPublic {
  return { licence_masked: maskLicence(d.licence_number), id_type: d.id_type, id_last4: d.id_last4 };
}
