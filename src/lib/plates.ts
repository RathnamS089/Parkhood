/**
 * Indian vehicle registration numbers, with Bengaluru RTO hints.
 * Standard: SS NN XXX NNNN (state, RTO, 0-3 series letters, 1-4 digits).
 * Bharat series: YY BH NNNN XX.
 */

export const STATE_CODES: Record<string, string> = {
  AN: "Andaman and Nicobar", AP: "Andhra Pradesh", AR: "Arunachal Pradesh", AS: "Assam", BR: "Bihar", CG: "Chhattisgarh",
  CH: "Chandigarh", DD: "Dadra and Nagar Haveli and Daman and Diu", DL: "Delhi", DN: "Dadra and Nagar Haveli", GA: "Goa",
  GJ: "Gujarat", HP: "Himachal Pradesh", HR: "Haryana", JH: "Jharkhand", JK: "Jammu and Kashmir", KA: "Karnataka",
  KL: "Kerala", LA: "Ladakh", LD: "Lakshadweep", MH: "Maharashtra", ML: "Meghalaya", MN: "Manipur", MP: "Madhya Pradesh",
  MZ: "Mizoram", NL: "Nagaland", OD: "Odisha", OR: "Odisha", PB: "Punjab", PY: "Puducherry", RJ: "Rajasthan", SK: "Sikkim",
  TN: "Tamil Nadu", TR: "Tripura", TS: "Telangana", TG: "Telangana", UK: "Uttarakhand", UA: "Uttarakhand", UP: "Uttar Pradesh",
  WB: "West Bengal",
};

/** Bengaluru-area RTOs (hints only; any valid Karnataka code is accepted). */
export const BENGALURU_RTOS: Record<string, string> = {
  "01": "Koramangala", "02": "Rajajinagar", "03": "Indiranagar", "04": "Yeshwanthpur", "05": "Jayanagar",
  "41": "Rajarajeshwari Nagar", "43": "Devanahalli", "50": "Yelahanka", "51": "Electronic City", "52": "Nelamangala",
  "53": "K.R. Puram", "57": "Shanthinagar", "58": "Chamrajpet", "59": "Chandapura", "60": "R.T. Nagar", "61": "Marathahalli",
};

export interface ParsedPlate {
  canonical: string;   // stored form, e.g. KA05MN1234
  display: string;     // KA 05 MN 1234
  kind: "standard" | "bh";
  state?: string;
  stateName?: string;
  rto?: string;
  bengaluruArea?: string;
}

const STANDARD = /^([A-Z]{2})(\d{1,2})([A-Z]{0,3})(\d{1,4})$/;
const BH = /^(\d{2})BH(\d{4})([A-Z]{1,2})$/;

export function cleanPlate(raw: string) {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/**
 * What the app shows for a plate: the state and the last 4 characters only,
 * e.g. "KA05MN4821" -> "KA •••• 4821". The full number is stored for the
 * booking record but never displayed.
 */
export function maskPlate(raw: string) {
  const s = cleanPlate(raw);
  if (s.length <= 4) return s;
  const p = parsePlate(s);
  const lead = p.ok ? (p.plate.kind === "bh" ? "BH" : p.plate.state) : /^[A-Z]{2}/.exec(s)?.[0];
  return `${lead ? `${lead} ` : ""}•••• ${s.slice(-4)}`;
}

/** Space out letter/digit groups as the user types: "ka05mn12" -> "KA 05 MN 12". */
export function formatPlateInput(raw: string) {
  return cleanPlate(raw).slice(0, 12).replace(/([A-Z])(?=\d)|(\d)(?=[A-Z])/g, "$1$2 ");
}

export function parsePlate(raw: string): { ok: true; plate: ParsedPlate } | { ok: false; error: string } {
  const s = cleanPlate(raw);
  if (!s) return { ok: false, error: "Enter the registration number" };
  const bh = s.match(BH);
  if (bh) {
    const yy = Number(bh[1]);
    const now = new Date().getFullYear() % 100;
    if (yy < 21 || yy > now) return { ok: false, error: `BH-series plates start with the year, 21 to ${now}` };
    if (bh[2] === "0000") return { ok: false, error: "The number can't be 0000" };
    return { ok: true, plate: { canonical: s, display: `${bh[1]} BH ${bh[2]} ${bh[3]}`, kind: "bh" } };
  }
  const m = s.match(STANDARD);
  if (!m) return { ok: false, error: "Use a format like KA 05 MN 1234 (or 22 BH 1234 AB)" };
  const [, state, rtoRaw, series, num] = m;
  if (!STATE_CODES[state]) return { ok: false, error: `${state} isn't an Indian state code` };
  if (/^0+$/.test(num)) return { ok: false, error: "The number can't be all zeros" };
  if (/^0+$/.test(rtoRaw)) return { ok: false, error: "The RTO code can't be 00" };
  // Delhi uses single-digit RTO codes (DL 1C ...); elsewhere pad to two digits.
  const rto = state === "DL" ? String(Number(rtoRaw)) : rtoRaw.padStart(2, "0");
  const canonical = `${state}${rto}${series}${num}`;
  return {
    ok: true,
    plate: {
      canonical,
      display: [state, rto, series, num].filter(Boolean).join(" "),
      kind: "standard",
      state,
      stateName: STATE_CODES[state],
      rto,
      bengaluruArea: state === "KA" ? BENGALURU_RTOS[rto] : undefined,
    },
  };
}

/** One-line hint under the field. */
export function plateHint(raw: string): string | null {
  const r = parsePlate(raw);
  if (!r.ok) return null;
  const p = r.plate;
  if (p.kind === "bh") return "Bharat series plate";
  if (p.bengaluruArea) return `Bengaluru · ${p.bengaluruArea} RTO (KA ${p.rto})`;
  if (p.state === "KA") return `Karnataka · KA ${p.rto}`;
  return `Registered in ${p.stateName}. That's fine, drivers from anywhere can book.`;
}

/** Same regex the database check uses (see migration 000008). */
export const PLATE_DB_REGEX = "^([A-Z]{2}[0-9]{1,2}[A-Z]{0,3}[0-9]{1,4}|[0-9]{2}BH[0-9]{4}[A-Z]{1,2})$";
