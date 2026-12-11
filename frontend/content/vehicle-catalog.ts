import type { VehicleClass } from "@shared/types/db";

export type Fuel = "petrol" | "diesel" | "cng" | "electric" | "hybrid";
export interface CatalogModel {
  make: string;
  model: string;
  cls: VehicleClass;
  fuel: Fuel;
  /** Typical length × width × height in cm, rounded from published specs. Approximate: variants differ. */
  dims: [number, number, number];
}

/** Common cars and two-wheelers on Bengaluru roads. Used only to pre-fill the form; every field stays editable. */
export const VEHICLE_CATALOG: CatalogModel[] = [
  // Maruti Suzuki
  { make: "Maruti Suzuki", model: "Alto K10", cls: "hatchback", fuel: "petrol", dims: [353, 149, 152] },
  { make: "Maruti Suzuki", model: "S-Presso", cls: "hatchback", fuel: "petrol", dims: [357, 152, 157] },
  { make: "Maruti Suzuki", model: "Wagon R", cls: "hatchback", fuel: "petrol", dims: [366, 162, 168] },
  { make: "Maruti Suzuki", model: "Celerio", cls: "hatchback", fuel: "petrol", dims: [370, 166, 156] },
  { make: "Maruti Suzuki", model: "Swift", cls: "hatchback", fuel: "petrol", dims: [386, 174, 153] },
  { make: "Maruti Suzuki", model: "Baleno", cls: "hatchback", fuel: "petrol", dims: [399, 175, 150] },
  { make: "Maruti Suzuki", model: "Ignis", cls: "hatchback", fuel: "petrol", dims: [370, 169, 160] },
  { make: "Maruti Suzuki", model: "Dzire", cls: "sedan", fuel: "petrol", dims: [400, 174, 153] },
  { make: "Maruti Suzuki", model: "Ciaz", cls: "sedan", fuel: "petrol", dims: [449, 173, 149] },
  { make: "Maruti Suzuki", model: "Fronx", cls: "suv", fuel: "petrol", dims: [400, 177, 155] },
  { make: "Maruti Suzuki", model: "Brezza", cls: "suv", fuel: "petrol", dims: [400, 179, 169] },
  { make: "Maruti Suzuki", model: "Grand Vitara", cls: "suv", fuel: "hybrid", dims: [435, 180, 165] },
  { make: "Maruti Suzuki", model: "Ertiga", cls: "muv", fuel: "petrol", dims: [440, 174, 169] },
  { make: "Maruti Suzuki", model: "XL6", cls: "muv", fuel: "petrol", dims: [445, 178, 178] },
  { make: "Maruti Suzuki", model: "Eeco", cls: "muv", fuel: "cng", dims: [368, 148, 183] },
  // Hyundai
  { make: "Hyundai", model: "Grand i10 Nios", cls: "hatchback", fuel: "petrol", dims: [382, 168, 152] },
  { make: "Hyundai", model: "i20", cls: "hatchback", fuel: "petrol", dims: [400, 178, 151] },
  { make: "Hyundai", model: "Aura", cls: "sedan", fuel: "petrol", dims: [400, 168, 152] },
  { make: "Hyundai", model: "Verna", cls: "sedan", fuel: "petrol", dims: [454, 177, 148] },
  { make: "Hyundai", model: "Exter", cls: "suv", fuel: "petrol", dims: [382, 171, 163] },
  { make: "Hyundai", model: "Venue", cls: "suv", fuel: "petrol", dims: [400, 177, 162] },
  { make: "Hyundai", model: "Creta", cls: "suv", fuel: "petrol", dims: [433, 179, 164] },
  { make: "Hyundai", model: "Alcazar", cls: "suv", fuel: "diesel", dims: [456, 180, 171] },
  // Tata
  { make: "Tata", model: "Tiago", cls: "hatchback", fuel: "petrol", dims: [377, 168, 154] },
  { make: "Tata", model: "Tiago EV", cls: "hatchback", fuel: "electric", dims: [377, 168, 154] },
  { make: "Tata", model: "Altroz", cls: "hatchback", fuel: "petrol", dims: [399, 176, 152] },
  { make: "Tata", model: "Tigor", cls: "sedan", fuel: "petrol", dims: [399, 168, 149] },
  { make: "Tata", model: "Punch", cls: "suv", fuel: "petrol", dims: [383, 174, 162] },
  { make: "Tata", model: "Punch EV", cls: "suv", fuel: "electric", dims: [386, 174, 163] },
  { make: "Tata", model: "Nexon", cls: "suv", fuel: "petrol", dims: [400, 180, 162] },
  { make: "Tata", model: "Nexon EV", cls: "suv", fuel: "electric", dims: [399, 181, 162] },
  { make: "Tata", model: "Curvv", cls: "suv", fuel: "petrol", dims: [431, 181, 163] },
  { make: "Tata", model: "Harrier", cls: "suv", fuel: "diesel", dims: [461, 192, 172] },
  { make: "Tata", model: "Safari", cls: "suv", fuel: "diesel", dims: [467, 192, 180] },
  // Mahindra
  { make: "Mahindra", model: "XUV 3XO", cls: "suv", fuel: "petrol", dims: [399, 182, 165] },
  { make: "Mahindra", model: "Thar", cls: "suv", fuel: "diesel", dims: [399, 182, 186] },
  { make: "Mahindra", model: "Bolero", cls: "suv", fuel: "diesel", dims: [400, 175, 188] },
  { make: "Mahindra", model: "Scorpio-N", cls: "suv", fuel: "diesel", dims: [466, 192, 186] },
  { make: "Mahindra", model: "XUV700", cls: "suv", fuel: "diesel", dims: [470, 189, 176] },
  { make: "Mahindra", model: "BE 6", cls: "suv", fuel: "electric", dims: [437, 191, 163] },
  // Kia
  { make: "Kia", model: "Sonet", cls: "suv", fuel: "petrol", dims: [400, 179, 164] },
  { make: "Kia", model: "Seltos", cls: "suv", fuel: "petrol", dims: [437, 180, 165] },
  { make: "Kia", model: "Carens", cls: "muv", fuel: "petrol", dims: [454, 180, 171] },
  // Toyota
  { make: "Toyota", model: "Glanza", cls: "hatchback", fuel: "petrol", dims: [399, 175, 150] },
  { make: "Toyota", model: "Urban Cruiser Hyryder", cls: "suv", fuel: "hybrid", dims: [437, 180, 165] },
  { make: "Toyota", model: "Innova Crysta", cls: "muv", fuel: "diesel", dims: [474, 183, 180] },
  { make: "Toyota", model: "Innova Hycross", cls: "muv", fuel: "hybrid", dims: [476, 185, 179] },
  { make: "Toyota", model: "Fortuner", cls: "suv", fuel: "diesel", dims: [480, 186, 184] },
  // Honda
  { make: "Honda", model: "Amaze", cls: "sedan", fuel: "petrol", dims: [400, 173, 150] },
  { make: "Honda", model: "City", cls: "sedan", fuel: "petrol", dims: [458, 175, 149] },
  { make: "Honda", model: "Elevate", cls: "suv", fuel: "petrol", dims: [431, 179, 165] },
  // Others
  { make: "Renault", model: "Kwid", cls: "hatchback", fuel: "petrol", dims: [373, 158, 149] },
  { make: "Renault", model: "Kiger", cls: "suv", fuel: "petrol", dims: [399, 175, 161] },
  { make: "Renault", model: "Triber", cls: "muv", fuel: "petrol", dims: [399, 174, 164] },
  { make: "Volkswagen", model: "Virtus", cls: "sedan", fuel: "petrol", dims: [456, 175, 151] },
  { make: "Volkswagen", model: "Taigun", cls: "suv", fuel: "petrol", dims: [422, 176, 161] },
  { make: "Skoda", model: "Slavia", cls: "sedan", fuel: "petrol", dims: [454, 175, 151] },
  { make: "Skoda", model: "Kushaq", cls: "suv", fuel: "petrol", dims: [423, 176, 161] },
  { make: "MG", model: "Comet EV", cls: "hatchback", fuel: "electric", dims: [297, 151, 164] },
  { make: "MG", model: "Windsor EV", cls: "suv", fuel: "electric", dims: [430, 185, 168] },
  { make: "MG", model: "ZS EV", cls: "suv", fuel: "electric", dims: [432, 181, 165] },
  { make: "MG", model: "Hector", cls: "suv", fuel: "petrol", dims: [470, 184, 176] },
  { make: "BYD", model: "Atto 3", cls: "suv", fuel: "electric", dims: [446, 188, 162] },
  // Two-wheelers
  { make: "Honda", model: "Activa", cls: "two_wheeler", fuel: "petrol", dims: [183, 70, 116] },
  { make: "Honda", model: "Shine", cls: "two_wheeler", fuel: "petrol", dims: [205, 74, 112] },
  { make: "Honda", model: "Dio", cls: "two_wheeler", fuel: "petrol", dims: [181, 70, 116] },
  { make: "TVS", model: "Jupiter", cls: "two_wheeler", fuel: "petrol", dims: [185, 67, 116] },
  { make: "TVS", model: "Ntorq 125", cls: "two_wheeler", fuel: "petrol", dims: [186, 71, 116] },
  { make: "TVS", model: "Apache RTR 160", cls: "two_wheeler", fuel: "petrol", dims: [209, 73, 111] },
  { make: "TVS", model: "iQube", cls: "two_wheeler", fuel: "electric", dims: [181, 65, 114] },
  { make: "Suzuki", model: "Access 125", cls: "two_wheeler", fuel: "petrol", dims: [187, 69, 116] },
  { make: "Hero", model: "Splendor Plus", cls: "two_wheeler", fuel: "petrol", dims: [200, 72, 105] },
  { make: "Hero", model: "Pleasure+", cls: "two_wheeler", fuel: "petrol", dims: [177, 71, 116] },
  { make: "Bajaj", model: "Pulsar 150", cls: "two_wheeler", fuel: "petrol", dims: [206, 77, 106] },
  { make: "Bajaj", model: "Chetak", cls: "two_wheeler", fuel: "electric", dims: [189, 73, 113] },
  { make: "Yamaha", model: "FZ", cls: "two_wheeler", fuel: "petrol", dims: [199, 78, 108] },
  { make: "Yamaha", model: "Ray ZR", cls: "two_wheeler", fuel: "petrol", dims: [179, 68, 115] },
  { make: "Royal Enfield", model: "Classic 350", cls: "two_wheeler", fuel: "petrol", dims: [215, 79, 109] },
  { make: "Royal Enfield", model: "Hunter 350", cls: "two_wheeler", fuel: "petrol", dims: [206, 80, 106] },
  { make: "Royal Enfield", model: "Bullet 350", cls: "two_wheeler", fuel: "petrol", dims: [211, 79, 113] },
  { make: "KTM", model: "Duke 200", cls: "two_wheeler", fuel: "petrol", dims: [200, 87, 127] },
  { make: "Ather", model: "450X", cls: "two_wheeler", fuel: "electric", dims: [184, 74, 111] },
  { make: "Ather", model: "Rizta", cls: "two_wheeler", fuel: "electric", dims: [190, 74, 113] },
  { make: "Ola", model: "S1 Pro", cls: "two_wheeler", fuel: "electric", dims: [186, 71, 116] },
];

export const COLOURS = ["White", "Silver", "Grey", "Black", "Red", "Blue", "Brown", "Beige", "Green", "Yellow", "Orange", "Maroon"] as const;
export const FUEL_LABELS: Record<Fuel, string> = { petrol: "Petrol", diesel: "Diesel", cng: "CNG", electric: "Electric", hybrid: "Hybrid" };

export function makesFor(twoWheeler: boolean) {
  return [...new Set(VEHICLE_CATALOG.filter((m) => (m.cls === "two_wheeler") === twoWheeler).map((m) => m.make))].sort();
}
export function modelsFor(make: string, twoWheeler: boolean) {
  return VEHICLE_CATALOG.filter((m) => m.make === make && (m.cls === "two_wheeler") === twoWheeler);
}
export function findModel(make: string, model: string) {
  return VEHICLE_CATALOG.find((m) => m.make === make && m.model === model);
}
