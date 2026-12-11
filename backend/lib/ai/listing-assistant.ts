import "server-only";
import { serverEnv } from "@backend/lib/env.server";
import { FACILITIES, PHOTO_KINDS, PROPERTY_TYPES } from "@shared/lib/listing";
import type { ListingBundle } from "@backend/lib/listing-data";
import { VEHICLE_CLASS_LABELS, type VehicleClass } from "@shared/types/db";

export interface ListingSuggestions {
  source: "ai" | "rules";
  title: string;
  description: string;
  visible_features: string[];
  possible_obstacles: string[];
  narrow_entrance: boolean;
  missing_photos: string[];
  notes: string;
}

const SCHEMA = {
  type: "object",
  properties: {
    title: { type: "string", description: "Listing title, 8-80 characters, no house number or exact address" },
    description: { type: "string", description: "2-4 short sentences for drivers, 60-600 characters" },
    visible_features: { type: "array", items: { type: "string" }, description: "Features clearly visible in the photos" },
    possible_obstacles: { type: "array", items: { type: "string" }, description: "Things in the photos that could make parking harder" },
    narrow_entrance: { type: "boolean", description: "True if the entrance looks tight for a mid-size car" },
    missing_photos: { type: "array", items: { type: "string" }, description: "Photos the host should add" },
    notes: { type: "string", description: "One sentence of advice for the host" },
  },
  required: ["title", "description", "visible_features", "possible_obstacles", "narrow_entrance", "missing_photos", "notes"],
};

const SYSTEM = `You help homeowners in Bengaluru write parking listings for ParkFee, a peer-to-peer parking marketplace.
Write plainly and honestly in Indian English. Use only the facts given and what is clearly visible in the photos.
Never claim or certify dimensions, safety, legality or ownership; never invent facilities.
Never include a house number, exact street address, phone number or gate code.
If something is unclear from the photos, leave it out rather than guess.`;

function facts(b: ListingBundle) {
  const p = b.property;
  const fac = b.facilities ? Object.entries(FACILITIES).filter(([k]) => b.facilities?.[k]).map(([, v]) => v) : [];
  const spaces = b.spaces.filter((s) => s.is_active).map((s) => ({
    label: s.label,
    size: `${s.length_cm} x ${s.width_cm} cm (host-reported)`,
    entrance_width_cm: s.entrance_width_cm,
    covered: s.covered,
    fits: (s.supported_classes as VehicleClass[]).map((c) => VEHICLE_CLASS_LABELS[c]),
  }));
  return {
    property_type: PROPERTY_TYPES[p.property_type as keyof typeof PROPERTY_TYPES],
    locality: p.locality,
    access_method: p.access_method,
    facilities: fac,
    spaces,
    photos: b.images.map((i) => PHOTO_KINDS[i.kind as keyof typeof PHOTO_KINDS]),
    current_title: p.title === "Untitled parking" ? null : p.title,
    current_description: p.description,
  };
}

function missingPhotos(b: ListingBundle) {
  const kinds = new Set(b.images.map((i) => i.kind));
  const out: string[] = [];
  if (!kinds.has("space")) out.push("A wide shot of the parking space");
  if (!kinds.has("entrance")) out.push("The entrance or gate from the street");
  if (!kinds.has("access_route")) out.push("The route from the gate to the space");
  return out;
}

/** Deterministic suggestions used when Gemini is not configured or fails. */
export function ruleBasedSuggestions(b: ListingBundle): ListingSuggestions {
  const p = b.property;
  const active = b.spaces.filter((s) => s.is_active);
  const covered = active.some((s) => s.covered) || b.facilities?.weather_protection;
  const type = (PROPERTY_TYPES[p.property_type as keyof typeof PROPERTY_TYPES] ?? "Private").toLowerCase();
  const where = p.locality ?? "Bengaluru";
  const title = `${covered ? "Covered" : "Private"} ${type} parking in ${where}`.slice(0, 80);
  const classes = [...new Set(active.flatMap((s) => s.supported_classes as VehicleClass[]))].map((c) => VEHICLE_CLASS_LABELS[c]);
  const fac = b.facilities ? Object.entries(FACILITIES).filter(([k]) => b.facilities?.[k]).map(([, v]) => v.toLowerCase()) : [];
  const parts = [
    `${active.length > 1 ? `${active.length} parking spaces` : "A parking space"} at a ${type} in ${where}.`,
    classes.length ? `Suits ${classes.join(", ")}.` : "",
    fac.length ? `Includes ${fac.join(", ")}.` : "",
    p.access_method === "open_access" ? "You can park without waiting for anyone." : "The host or security will let you in.",
  ];
  const narrow = active.some((s) => s.entrance_width_cm != null && s.entrance_width_cm < 250);
  return {
    source: "rules",
    title,
    description: parts.filter(Boolean).join(" "),
    visible_features: [],
    possible_obstacles: [],
    narrow_entrance: narrow,
    missing_photos: missingPhotos(b),
    notes: "Written from the details you entered. Check it reads the way you want before saving.",
  };
}

async function photoParts(b: ListingBundle, supabaseUrl: string) {
  const parts: { inlineData: { mimeType: string; data: string } }[] = [];
  for (const img of b.images.slice(0, 4)) {
    const url = `${supabaseUrl}/storage/v1/object/public/listing-photos/${img.storage_path.split("/").map(encodeURIComponent).join("/")}`;
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
      const type = res.headers.get("content-type") ?? "";
      if (!res.ok || !/^image\/(jpeg|png|webp)$/.test(type)) continue;
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.byteLength > 4 * 1024 * 1024) continue;
      parts.push({ inlineData: { mimeType: type, data: buf.toString("base64") } });
    } catch {
      // Skip photos that fail to load; the text facts are still useful.
    }
  }
  return parts;
}

/**
 * Ask Gemini for listing suggestions. Every field is a suggestion the host
 * edits before saving; nothing here certifies the listing.
 */
export async function suggestListing(b: ListingBundle, supabaseUrl: string): Promise<{ result: ListingSuggestions; usage?: { input?: number; output?: number }; error?: string }> {
  const fallback = ruleBasedSuggestions(b);
  if (!serverEnv.GEMINI_API_KEY) return { result: fallback, error: "not_configured" };
  const body = {
    systemInstruction: { parts: [{ text: SYSTEM }] },
    contents: [{
      role: "user",
      parts: [
        { text: `Listing facts (JSON):\n${JSON.stringify(facts(b))}\n\nSuggest a title and description, list features you can see in the photos, possible obstacles, whether the entrance looks narrow, and which photos are missing.` },
        ...(await photoParts(b, supabaseUrl)),
      ],
    }],
    generationConfig: { responseMimeType: "application/json", responseJsonSchema: SCHEMA },
  };
  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(serverEnv.GEMINI_MODEL)}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": serverEnv.GEMINI_API_KEY },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30000),
    });
    const json = await res.json().catch(() => null);
    if (!res.ok) return { result: fallback, error: `gemini_${res.status}: ${json?.error?.message ?? ""}`.slice(0, 300) };
    const text: string | undefined = json?.candidates?.[0]?.content?.parts?.find((x: { text?: string }) => x.text)?.text;
    const parsed = text ? JSON.parse(text) : null;
    if (!parsed || typeof parsed.title !== "string" || typeof parsed.description !== "string") {
      return { result: fallback, error: "gemini_bad_output" };
    }
    const arr = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, 8) : []);
    return {
      result: {
        source: "ai",
        title: parsed.title.slice(0, 100),
        description: parsed.description.slice(0, 2000),
        visible_features: arr(parsed.visible_features),
        possible_obstacles: arr(parsed.possible_obstacles),
        narrow_entrance: Boolean(parsed.narrow_entrance) || fallback.narrow_entrance,
        missing_photos: [...new Set([...fallback.missing_photos, ...arr(parsed.missing_photos)])].slice(0, 6),
        notes: typeof parsed.notes === "string" ? parsed.notes.slice(0, 300) : "",
      },
      usage: { input: json?.usageMetadata?.promptTokenCount, output: json?.usageMetadata?.candidatesTokenCount },
    };
  } catch (e) {
    return { result: fallback, error: `gemini_failed: ${(e as Error).message}`.slice(0, 300) };
  }
}
