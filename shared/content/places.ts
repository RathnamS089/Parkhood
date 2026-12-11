/**
 * Offline place list for destination search until Google Places is set up.
 * Coordinates are approximate (rounded to ~100 m) and good enough to rank
 * nearby parking; the UI labels them as approximate.
 */
import { googleMapsDirectionsUrl } from "@shared/lib/directions";

export type PlaceKind = "metro" | "hospital" | "mall" | "office" | "landmark" | "area" | "station" | "college" | "restaurant";
export interface Place { name: string; kind: PlaceKind; lat: number; lng: number; aliases?: string[] }

export const PLACES: Place[] = [
  // Areas
  { name: "JP Nagar 6th Phase", kind: "area", lat: 12.9063, lng: 77.5857, aliases: ["jp nagar", "jpnagar"] },
  { name: "JP Nagar 2nd Phase", kind: "area", lat: 12.9137, lng: 77.5921 },
  { name: "JP Nagar 7th Phase", kind: "area", lat: 12.8948, lng: 77.5830 },
  { name: "Jayanagar 4th Block", kind: "area", lat: 12.9250, lng: 77.5838, aliases: ["jayanagar"] },
  { name: "Jayanagar 9th Block", kind: "area", lat: 12.9300, lng: 77.5830 },
  { name: "Banashankari 2nd Stage", kind: "area", lat: 12.9255, lng: 77.5590, aliases: ["banashankari", "bsk"] },
  { name: "BTM Layout 2nd Stage", kind: "area", lat: 12.9166, lng: 77.6101, aliases: ["btm"] },
  { name: "Koramangala 5th Block", kind: "area", lat: 12.9352, lng: 77.6190, aliases: ["koramangala"] },
  { name: "HSR Layout Sector 2", kind: "area", lat: 12.9116, lng: 77.6474, aliases: ["hsr"] },
  { name: "Indiranagar 100 Feet Road", kind: "area", lat: 12.9719, lng: 77.6412, aliases: ["indiranagar"] },
  { name: "Basavanagudi", kind: "area", lat: 12.9416, lng: 77.5738 },
  { name: "Malleshwaram 8th Cross", kind: "area", lat: 13.0031, lng: 77.5703, aliases: ["malleswaram"] },
  { name: "Whitefield", kind: "area", lat: 12.9698, lng: 77.7500 },
  { name: "Electronic City Phase 1", kind: "area", lat: 12.8452, lng: 77.6602, aliases: ["ecity", "e city"] },
  { name: "Bannerghatta Road (Meenakshi Mall)", kind: "area", lat: 12.8760, lng: 77.5960, aliases: ["bannerghatta"] },
  // Metro (Green line south)
  { name: "Yelachenahalli Metro", kind: "metro", lat: 12.8960, lng: 77.5701 },
  { name: "JP Nagar Metro", kind: "metro", lat: 12.9073, lng: 77.5733 },
  { name: "Banashankari Metro", kind: "metro", lat: 12.9152, lng: 77.5736 },
  { name: "Rashtreeya Vidyalaya Road Metro", kind: "metro", lat: 12.9215, lng: 77.5802, aliases: ["rv road", "r v road"] },
  { name: "Jayanagar Metro", kind: "metro", lat: 12.9295, lng: 77.5801 },
  { name: "South End Circle Metro", kind: "metro", lat: 12.9382, lng: 77.5800 },
  { name: "Lalbagh Metro", kind: "metro", lat: 12.9465, lng: 77.5800 },
  { name: "National College Metro", kind: "metro", lat: 12.9505, lng: 77.5737 },
  { name: "Majestic (Kempegowda) Metro", kind: "metro", lat: 12.9757, lng: 77.5728, aliases: ["majestic", "kempegowda"] },
  // Metro (Purple line)
  { name: "MG Road Metro", kind: "metro", lat: 12.9755, lng: 77.6067, aliases: ["mg road"] },
  { name: "Trinity Metro", kind: "metro", lat: 12.9730, lng: 77.6170 },
  { name: "Indiranagar Metro", kind: "metro", lat: 12.9784, lng: 77.6385 },
  { name: "Cubbon Park Metro", kind: "metro", lat: 12.9810, lng: 77.5970 },
  { name: "Vidhana Soudha Metro", kind: "metro", lat: 12.9797, lng: 77.5907 },
  // Metro (Yellow line)
  { name: "Ragigudda Metro", kind: "metro", lat: 12.9136, lng: 77.5931 },
  { name: "Jayadeva Hospital Metro", kind: "metro", lat: 12.9178, lng: 77.5990 },
  { name: "BTM Layout Metro", kind: "metro", lat: 12.9165, lng: 77.6102 },
  { name: "Central Silk Board Metro", kind: "metro", lat: 12.9175, lng: 77.6230, aliases: ["silk board"] },
  { name: "HSR Layout Metro", kind: "metro", lat: 12.9087, lng: 77.6331 },
  { name: "Electronic City Metro", kind: "metro", lat: 12.8452, lng: 77.6602 },
  // Hospitals
  { name: "Jayadeva Institute of Cardiology", kind: "hospital", lat: 12.9177, lng: 77.5993, aliases: ["jayadeva"] },
  { name: "NIMHANS", kind: "hospital", lat: 12.9416, lng: 77.5966 },
  { name: "Apollo Hospital, Bannerghatta Road", kind: "hospital", lat: 12.8956, lng: 77.5980, aliases: ["apollo"] },
  { name: "Fortis Hospital, Bannerghatta Road", kind: "hospital", lat: 12.8946, lng: 77.5988, aliases: ["fortis"] },
  { name: "St. John's Medical College Hospital", kind: "hospital", lat: 12.9306, lng: 77.6200, aliases: ["st johns"] },
  { name: "Manipal Hospital, Old Airport Road", kind: "hospital", lat: 12.9590, lng: 77.6489, aliases: ["manipal"] },
  { name: "Sakra World Hospital", kind: "hospital", lat: 12.9310, lng: 77.6870, aliases: ["sakra"] },
  { name: "Narayana Health City", kind: "hospital", lat: 12.8130, lng: 77.6930, aliases: ["narayana"] },
  { name: "Victoria Hospital", kind: "hospital", lat: 12.9620, lng: 77.5730 },
  // Malls and markets
  { name: "Forum South Bengaluru (Konanakunte)", kind: "mall", lat: 12.8890, lng: 77.5620 },
  { name: "Nexus Koramangala (Forum)", kind: "mall", lat: 12.9346, lng: 77.6113, aliases: ["forum koramangala", "forum mall"] },
  { name: "Vega City Mall", kind: "mall", lat: 12.9077, lng: 77.6000, aliases: ["vega"] },
  { name: "Phoenix Marketcity", kind: "mall", lat: 12.9970, lng: 77.6966 },
  { name: "Orion Mall", kind: "mall", lat: 13.0110, lng: 77.5550 },
  { name: "Mantri Square Mall", kind: "mall", lat: 12.9916, lng: 77.5707 },
  { name: "UB City", kind: "mall", lat: 12.9716, lng: 77.5960 },
  { name: "Garuda Mall", kind: "mall", lat: 12.9701, lng: 77.6098 },
  { name: "Commercial Street", kind: "mall", lat: 12.9822, lng: 77.6083 },
  { name: "Jayanagar 4th Block Shopping Complex", kind: "mall", lat: 12.9290, lng: 77.5835 },
  { name: "KR Market", kind: "mall", lat: 12.9629, lng: 77.5776, aliases: ["city market"] },
  // Offices
  { name: "Manyata Tech Park", kind: "office", lat: 13.0475, lng: 77.6206 },
  { name: "Embassy Golf Links", kind: "office", lat: 12.9539, lng: 77.6434, aliases: ["egl"] },
  { name: "Bagmane Tech Park", kind: "office", lat: 12.9810, lng: 77.6620 },
  { name: "ITPL Whitefield", kind: "office", lat: 12.9857, lng: 77.7337, aliases: ["itpb", "itpl"] },
  { name: "Infosys Electronic City", kind: "office", lat: 12.8452, lng: 77.6602 },
  { name: "RMZ Ecospace", kind: "office", lat: 12.9260, lng: 77.6830, aliases: ["ecospace"] },
  // Restaurants (approximate)
  { name: "Vidyarthi Bhavan, Basavanagudi", kind: "restaurant", lat: 12.9450, lng: 77.5712, aliases: ["vidyarthi bhavan"] },
  { name: "MTR, Lalbagh Road", kind: "restaurant", lat: 12.9551, lng: 77.5857, aliases: ["mtr", "mavalli tiffin room"] },
  { name: "Brahmin's Coffee Bar, Shankarapuram", kind: "restaurant", lat: 12.9493, lng: 77.5682, aliases: ["brahmins coffee bar"] },
  { name: "CTR, Malleshwaram", kind: "restaurant", lat: 12.9987, lng: 77.5694, aliases: ["ctr", "central tiffin room"] },
  { name: "Meghana Foods, Koramangala", kind: "restaurant", lat: 12.9339, lng: 77.6159, aliases: ["meghana"] },
  { name: "Toit, Indiranagar", kind: "restaurant", lat: 12.9791, lng: 77.6408, aliases: ["toit"] },
  { name: "Udupi Garden, BTM Layout", kind: "restaurant", lat: 12.9150, lng: 77.6105 },
  { name: "Adigas, JP Nagar", kind: "restaurant", lat: 12.9085, lng: 77.5855, aliases: ["adigas"] },
  // Landmarks, stations, colleges
  { name: "Lalbagh Botanical Garden", kind: "landmark", lat: 12.9507, lng: 77.5848, aliases: ["lalbagh"] },
  { name: "Cubbon Park", kind: "landmark", lat: 12.9763, lng: 77.5929 },
  { name: "M. Chinnaswamy Stadium", kind: "landmark", lat: 12.9789, lng: 77.5996, aliases: ["chinnaswamy", "stadium"] },
  { name: "Bangalore Palace", kind: "landmark", lat: 12.9987, lng: 77.5921 },
  { name: "Sindhoor Convention Hall, JP Nagar", kind: "landmark", lat: 12.9066, lng: 77.5863, aliases: ["sindhoor"] },
  { name: "Ragigudda Anjaneya Temple", kind: "landmark", lat: 12.9128, lng: 77.5891, aliases: ["ragigudda"] },
  { name: "Brigade Road", kind: "landmark", lat: 12.9719, lng: 77.6070 },
  { name: "Church Street", kind: "landmark", lat: 12.9750, lng: 77.6050 },
  { name: "KSR Bengaluru City Railway Station", kind: "station", lat: 12.9781, lng: 77.5695, aliases: ["city railway station", "ksr"] },
  { name: "Yeshwanthpur Railway Station", kind: "station", lat: 13.0230, lng: 77.5510 },
  { name: "Kempegowda Bus Station (Majestic)", kind: "station", lat: 12.9775, lng: 77.5720, aliases: ["ksrtc majestic"] },
  { name: "Christ University", kind: "college", lat: 12.9343, lng: 77.6060 },
  { name: "IIM Bangalore", kind: "college", lat: 12.8945, lng: 77.6015, aliases: ["iimb"] },
  { name: "RV College of Engineering", kind: "college", lat: 12.9237, lng: 77.4987, aliases: ["rvce"] },
];

const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();

/** Rank places for a typed query: whole-name prefix, then word prefixes, then substring. */
export function searchPlaces(q: string, limit = 8): Place[] {
  const query = norm(q);
  if (!query) return [];
  const words = query.split(" ");
  const scored = PLACES.map((p) => {
    const names = [p.name, ...(p.aliases ?? [])].map(norm);
    let score = 0;
    for (const n of names) {
      if (n === query) score = Math.max(score, 100);
      else if (n.startsWith(query)) score = Math.max(score, 80);
      else if (words.every((w) => n.split(" ").some((t) => t.startsWith(w)))) score = Math.max(score, 60);
      else if (n.includes(query)) score = Math.max(score, 40);
    }
    return { p, score };
  }).filter((x) => x.score > 0);
  return scored.sort((a, b) => b.score - a.score || a.p.name.length - b.p.name.length).slice(0, limit).map((x) => x.p);
}

export const PLACE_KIND_LABEL: Record<PlaceKind, string> = {
  metro: "Metro", hospital: "Hospital", restaurant: "Restaurant", mall: "Shopping", office: "Office", landmark: "Landmark", area: "Area", station: "Station", college: "College",
};

/** Great-circle distance in metres. */
export function haversine(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const R = 6371000, toRad = (x: number) => (x * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat), dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Walking minutes from straight-line metres (streets add ~30%, 80 m/min). */
export const walkMinutes = (m: number) => Math.max(1, Math.round((m * 1.3) / 80));

export function walkingDirectionsUrl(from: { lat: number; lng: number }, to: { lat: number; lng: number }) {
  return googleMapsDirectionsUrl(to, { origin: from, mode: "walking" });
}
