/**
 * Password strength rules shared by sign-up, reset and settings.
 * No network calls: everything runs in the browser and in tests.
 */

// Common and locally popular passwords (checked case-insensitively, with
// trailing digits/symbols stripped, so "Bangalore@123" is caught too).
const COMMON = new Set([
  "password", "passw0rd", "qwerty", "qwertyuiop", "asdfgh", "asdfghjkl", "zxcvbnm", "letmein", "welcome", "admin",
  "iloveyou", "abc", "abcd", "abcdef", "monkey", "dragon", "sunshine", "princess", "football", "cricket", "india",
  "bharat", "hindustan", "bangalore", "bengaluru", "bengalore", "mumbai", "delhi", "chennai", "hyderabad", "kolkata",
  "krishna", "ganesh", "shiva", "sairam", "jaihind", "jaishriram", "omsairam", "lovely", "sachin", "virat",
  "dhoni", "kohli", "rcb", "parkfee", "parking", "changeme", "secret", "login", "master", "superman", "batman",
  "trustno1", "freedom", "whatever", "computer", "internet", "samsung", "iphone", "google", "hello", "test",
]);
const SEQUENCES = ["abcdefghijklmnopqrstuvwxyz", "qwertyuiopasdfghjklzxcvbnm", "01234567890", "09876543210"];

export interface PasswordContext { email?: string | null; name?: string | null }
export interface PasswordCheck {
  /** 0 (very weak) to 4 (very strong). */
  score: 0 | 1 | 2 | 3 | 4;
  ok: boolean;
  rules: { id: string; label: string; met: boolean }[];
  /** First problem to fix, for error messages. */
  message: string | null;
}

export const MIN_LENGTH = 10;
export const MAX_LENGTH = 72; // bcrypt limit used by Supabase Auth

function hasSequence(pw: string) {
  const s = pw.toLowerCase();
  for (const seq of SEQUENCES) for (let i = 0; i + 4 <= seq.length; i++) if (s.includes(seq.slice(i, i + 4))) return true;
  return false;
}

function personalParts(ctx: PasswordContext) {
  const parts = [ctx.email?.split("@")[0], ...(ctx.name?.split(/\s+/) ?? [])];
  return parts.map((p) => (p ?? "").toLowerCase().replace(/[^a-z0-9]/g, "")).filter((p) => p.length >= 3);
}

export function checkPassword(pw: string, ctx: PasswordContext = {}): PasswordCheck {
  const lower = /[a-z]/.test(pw), upper = /[A-Z]/.test(pw), digit = /\d/.test(pw), symbol = /[^A-Za-z0-9]/.test(pw);
  const core = pw.replace(/^[^A-Za-z]+|[^A-Za-z]+$/g, "").toLowerCase();
  const deLeet = (x: string) => x.replace(/@/g, "a").replace(/\$/g, "s").replace(/!/g, "i").replace(/0/g, "o")
    .replace(/1/g, "i").replace(/3/g, "e").replace(/4/g, "a").replace(/5/g, "s").replace(/[^a-z]/g, "");
  const plain = deLeet(core);
  const whole = deLeet(pw.toLowerCase());
  const common = /^\d+$/.test(pw) || COMMON.has(pw.toLowerCase()) || COMMON.has(core) || COMMON.has(plain)
    || [...COMMON].some((w) => w.length >= 6 && whole.includes(w));
  const personal = personalParts(ctx).some((p) => pw.toLowerCase().includes(p));
  const repeats = /(.)\1{3,}/.test(pw);
  const sequence = hasSequence(pw);
  const longEnough = pw.length >= MIN_LENGTH;
  // Matches Supabase Auth's "digits, lower and uppercase letters" requirement so server and client agree.
  const varied = lower && upper && digit;

  const rules = [
    { id: "length", label: `At least ${MIN_LENGTH} characters`, met: longEnough && pw.length <= MAX_LENGTH },
    { id: "mix", label: "Upper and lower case letters and a number", met: varied },
    { id: "common", label: "Not a common password, name or place", met: pw.length > 0 && !common && !personal },
    { id: "pattern", label: "No runs like 1234, abcd or aaaa", met: pw.length > 0 && !repeats && !sequence },
  ];

  // Rough entropy estimate, then penalties.
  const pool = (lower ? 26 : 0) + (upper ? 26 : 0) + (digit ? 10 : 0) + (symbol ? 32 : 0);
  let bits = pw.length * Math.log2(Math.max(pool, 1));
  if (common) bits = Math.min(bits, 10);
  if (personal) bits -= 20;
  if (repeats) bits -= 15;
  if (sequence) bits -= 15;
  const score = (bits < 28 ? 0 : bits < 40 ? 1 : bits < 55 ? 2 : bits < 75 ? 3 : 4) as PasswordCheck["score"];
  const ok = rules.every((r) => r.met) && score >= 3;
  const firstUnmet = rules.find((r) => !r.met);
  const message = ok ? null
    : pw.length > MAX_LENGTH ? `Use at most ${MAX_LENGTH} characters`
    : firstUnmet ? (firstUnmet.id === "common" && personal ? "Don't use your name or email in your password" : firstUnmet.label)
    : "Make it a little longer";
  return { score, ok, rules, message };
}

export const STRENGTH_LABELS = ["Very weak", "Weak", "Fair", "Strong", "Very strong"] as const;

/**
 * Random password from the browser's CSPRNG: four groups of four characters
 * joined by hyphens (about 90 bits), always containing upper, lower and digits.
 * Ambiguous characters (0/O, 1/l/I) are left out so it can be typed from a phone.
 */
export function generatePassword(rand: (n: number) => Uint32Array = (n) => crypto.getRandomValues(new Uint32Array(n))): string {
  const sets = ["ABCDEFGHJKLMNPQRSTUVWXYZ", "abcdefghijkmnopqrstuvwxyz", "23456789"];
  const all = sets.join("");
  for (;;) {
    const r = rand(16);
    const chars = Array.from(r, (x) => all[x % all.length]);
    const pw = [0, 4, 8, 12].map((i) => chars.slice(i, i + 4).join("")).join("-");
    if (sets.every((s) => [...pw].some((c) => s.includes(c))) && checkPassword(pw).ok) return pw;
  }
}
