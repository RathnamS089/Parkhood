/**
 * MOCK DATA for independent frontend development (NEXT_PUBLIC_APP_MODE=mock).
 * These are invented listings, owners and reviews; nothing here is a real
 * place to park. Each listing's pictures are 3D map views of the real
 * neighbourhood around its invented location. The UI labels mock data as such.
 */
import { POLICIES } from "@shared/driver/lib/labels";
import type { AccessMethod, CheckInMethod, Facility, OwnerPublic, Photo, Review, SiteInfo, VehicleType, WeeklyWindow } from "@shared/driver/types";

export interface MockListing {
  id: string;
  title: string;
  approx_area: string;
  approx: { lat: number; lng: number };
  exact: { lat: number; lng: number; address: string };
  scene: "driveway" | "carport" | "basement" | "bike";
  palette: number;
  hourly_paise: number;
  vehicle_types: VehicleType[];
  facilities: Facility[];
  verified: boolean;
  instant_book: boolean;
  description: string;
  owner: OwnerPublic;
  dimensions: { length_cm: number; width_cm: number; height_cm: number | null };
  entrance: { width_cm: number; height_cm: number | null };
  house_rules: string[];
  policy: keyof typeof POLICIES;
  access_method: AccessMethod;
  check_in_method: CheckInMethod;
  instructions: string;
  min_minutes: number;
  max_minutes: number;
  buffer_minutes: number;
  hours: WeeklyWindow[];
  /** Fraction of open slots taken by other (fictional) drivers. */
  busyness: number;
  reviews: Omit<Review, "id">[];
  /** Set on spaces listed in the owner app (apps/parkfee-owner) and passed on by the owner link (backend/lib/owner-link and shared/lib/owner-link). */
  linked?: LinkedExtras;
}

/**
 * What an owner-app listing brings that the demo listings don't: its own
 * photos, several bays, blocked dates and the time other drivers (and the
 * owner's own bookings) already hold. Times are ISO instants.
 */
export interface LinkedExtras {
  /** Live and approved in the owner app: shown in search. Paused or archived spaces stay only for bookings already made. */
  bookable: boolean;
  owner_listing_status: string;
  capacity: number;
  /** Shown on the listing. The entrance photo is only handed out with a confirmed booking. */
  photos: Photo[];
  entrance_photo: Photo | null;
  site: SiteInfo;
  blocks: { start: string; end: string }[];
  /** How long before arrival a booking has to be made. */
  notice_minutes: number;
  daily_paise: number | null;
  /** Bays already taken: the owner's own bookings and every driver's bookings, by booking id. */
  busy: { id: string; start: string; end: string }[];
  updated_at: string;
}

const every = (start: string, end: string, days = [0, 1, 2, 3, 4, 5, 6]): WeeklyWindow[] => days.map((weekday) => ({ weekday, start, end }));
const weekdays = [1, 2, 3, 4, 5];

const owner = (id: number, first_name: string, joined: string, rating: number | null, response: number | null, verified = true): OwnerPublic => ({
  id: `00000000-0000-4000-a000-0000000000${String(id).padStart(2, "0")}`,
  first_name, avatar_url: null, joined_at: `${joined}T10:00:00+05:30`, verified, rating, response_time_minutes: response,
});

const rv = (author_name: string, parking_rating: number, owner_rating: number, comment: string, date: string): Omit<Review, "id"> => ({
  booking_id: null, author_name, parking_rating, owner_rating, comment, created_at: `${date}T18:00:00+05:30`,
});

const lid = (n: number) => `6b1f0c2e-8a4d-4c7e-9f00-0000000000${String(n).padStart(2, "0")}`;

export const MOCK_LISTINGS: MockListing[] = [
  {
    id: lid(1), title: "Gated driveway near JP Nagar Metro", approx_area: "JP Nagar 6th Phase",
    approx: { lat: 12.9068, lng: 77.5762 }, exact: { lat: 12.90693, lng: 77.57641, address: "No. 14, 24th Main, 6th Phase, JP Nagar, Bengaluru 560078 (demo address)" },
    scene: "driveway", palette: 0, hourly_paise: 4000, vehicle_types: ["hatchback", "sedan", "suv", "two_wheeler"],
    facilities: ["cctv", "lighting", "gated", "independent_access"], verified: true, instant_book: true,
    description: "Independent house with a wide driveway two minutes' walk from the metro. The gate stays unlocked in the day; you park on the left side.",
    owner: owner(1, "Lakshmi", "2025-06-12", 4.9, 8), dimensions: { length_cm: 520, width_cm: 260, height_cm: null }, entrance: { width_cm: 300, height_cm: null },
    house_rules: ["Park on the left half only", "No honking at the gate", "Engine off once parked"], policy: "flexible",
    access_method: "open_access", check_in_method: "self", instructions: "Gate latch lifts from the outside. Park on the left half, nose in. Close the gate behind you.",
    min_minutes: 60, max_minutes: 720, buffer_minutes: 0, hours: every("06:00", "24:00"), busyness: 0.25,
    reviews: [rv("Arjun", 5, 5, "Easy to find and the metro is right there.", "2026-11-28"), rv("Divya", 5, 5, "Lakshmi aunty was very kind. Clean spot.", "2026-11-19"), rv("Karthik", 4, 5, "Gate is a bit narrow for an SUV but fine.", "2026-11-02")],
  },
  {
    id: lid(2), title: "Covered carport off 15th Cross", approx_area: "JP Nagar 2nd Phase",
    approx: { lat: 12.9131, lng: 77.5915 }, exact: { lat: 12.91327, lng: 77.59166, address: "No. 211, 15th Cross, 2nd Phase, JP Nagar, Bengaluru 560078 (demo address)" },
    scene: "carport", palette: 1, hourly_paise: 5000, vehicle_types: ["hatchback", "sedan", "suv"],
    facilities: ["covered", "cctv", "lighting", "ev_charging"], verified: true, instant_book: true,
    description: "Roofed carport with a 15 A socket for slow EV charging (bring your own cable). Quiet residential street.",
    owner: owner(2, "Ravi", "2025-09-01", 4.8, 15), dimensions: { length_cm: 500, width_cm: 280, height_cm: 230 }, entrance: { width_cm: 290, height_cm: 230 },
    house_rules: ["EV charging only with your own certified cable", "No washing vehicles", "Keep the side door clear"], policy: "moderate",
    access_method: "host_assisted", check_in_method: "otp", instructions: "Ring the bell at the green gate. Ravi or his son will open it and check your 6-digit code.",
    min_minutes: 60, max_minutes: 1440, buffer_minutes: 15, hours: every("07:00", "23:00"), busyness: 0.35,
    reviews: [rv("Meera", 5, 5, "Charged my Nexon overnight. Ravi was quick to open up.", "2026-12-01"), rv("Sameer", 5, 4, "Covered parking in the rain is gold.", "2026-11-22")],
  },
  {
    id: lid(3), title: "Apartment basement bay, Jayanagar", approx_area: "Jayanagar 4th Block",
    approx: { lat: 12.9256, lng: 77.5843 }, exact: { lat: 12.92552, lng: 77.58418, address: "Flat owners' bay B-7, Sree Residency, 11th Main, 4th Block, Jayanagar, Bengaluru 560011 (demo address)" },
    scene: "basement", palette: 2, hourly_paise: 6000, vehicle_types: ["hatchback", "sedan"],
    facilities: ["covered", "cctv", "security_guard", "lighting", "gated"], verified: true, instant_book: true,
    description: "Allotted basement bay in a gated apartment, a short walk from 4th Block shopping complex. Guard at the gate 24×7.",
    owner: owner(3, "Farhan", "2025-03-20", 4.7, 30), dimensions: { length_cm: 480, width_cm: 240, height_cm: 210 }, entrance: { width_cm: 320, height_cm: 210 },
    house_rules: ["Max height 2.1 m (no roof carriers)", "Show the QR code to security", "Speed limit 5 km/h in the basement"], policy: "moderate",
    access_method: "security_assisted", check_in_method: "qr", instructions: "Show the QR code to the guard at Gate 2. Take the ramp down, bay B-7 is on the right after the pillar.",
    min_minutes: 60, max_minutes: 1440, buffer_minutes: 10, hours: every("00:00", "24:00"), busyness: 0.45,
    reviews: [rv("Nisha", 5, 4, "Very safe. Guard knew about my booking.", "2026-11-30"), rv("Pradeep", 4, 4, "Tight turn on the ramp for a long sedan.", "2026-11-14"), rv("Ananya", 5, 5, "", "2026-10-29")],
  },
  {
    id: lid(4), title: "Two-wheeler spot by the market", approx_area: "Jayanagar 9th Block",
    approx: { lat: 12.9297, lng: 77.5835 }, exact: { lat: 12.92981, lng: 77.58367, address: "No. 37, 36th Cross, 9th Block, Jayanagar, Bengaluru 560069 (demo address)" },
    scene: "bike", palette: 3, hourly_paise: 1500, vehicle_types: ["two_wheeler"],
    facilities: ["lighting", "cctv"], verified: false, instant_book: true,
    description: "Space for one scooter or bike inside the compound wall. Handy for the Jayanagar Metro and the market.",
    owner: owner(4, "Kavya", "2026-08-05", 4.6, 20, false), dimensions: { length_cm: 220, width_cm: 100, height_cm: null }, entrance: { width_cm: 120, height_cm: null },
    house_rules: ["Two-wheelers only", "Helmet lock recommended"], policy: "flexible",
    access_method: "open_access", check_in_method: "self", instructions: "Push the small side gate. Park against the right wall under the light.",
    min_minutes: 30, max_minutes: 720, buffer_minutes: 0, hours: every("00:00", "24:00"), busyness: 0.2,
    reviews: [rv("Rohit", 5, 5, "Cheap and right by the metro.", "2026-11-25")],
  },
  {
    id: lid(5), title: "Wide driveway near Koramangala BDA", approx_area: "Koramangala 5th Block",
    approx: { lat: 12.9347, lng: 77.6186 }, exact: { lat: 12.93484, lng: 77.61872, address: "No. 523, 8th Main, 5th Block, Koramangala, Bengaluru 560095 (demo address)" },
    scene: "driveway", palette: 4, hourly_paise: 8000, vehicle_types: ["hatchback", "sedan", "suv", "other"],
    facilities: ["cctv", "lighting", "gated", "independent_access"], verified: true, instant_book: true,
    description: "Fits a full-size SUV. Restaurants and the BDA complex are a 5-minute walk.",
    owner: owner(5, "Sunil", "2025-01-15", 4.9, 5), dimensions: { length_cm: 560, width_cm: 300, height_cm: null }, entrance: { width_cm: 340, height_cm: null },
    house_rules: ["Weekend nights get busy: arrive on time", "No parking on the footpath outside"], policy: "strict",
    access_method: "host_assisted", check_in_method: "otp", instructions: "Call on arrival using the in-app button. Sunil opens the sliding gate and checks your code.",
    min_minutes: 120, max_minutes: 720, buffer_minutes: 15, hours: every("10:00", "23:30"), busyness: 0.5,
    reviews: [rv("Ishaan", 5, 5, "Perfect for dinner in Koramangala.", "2026-12-05"), rv("Tara", 5, 5, "Sunil was waiting at the gate.", "2026-11-27")],
  },
  {
    id: lid(6), title: "Office-hours spot near Indiranagar Metro", approx_area: "Indiranagar",
    approx: { lat: 12.9779, lng: 77.6395 }, exact: { lat: 12.97802, lng: 77.63933, address: "No. 1102, HAL 2nd Stage, Indiranagar, Bengaluru 560008 (demo address)" },
    scene: "carport", palette: 5, hourly_paise: 7000, vehicle_types: ["hatchback", "sedan", "suv"],
    facilities: ["covered", "lighting", "gated"], verified: true, instant_book: false,
    description: "Weekday spot while the owner is at work. Two-minute walk to the metro and 100 Feet Road.",
    owner: owner(6, "Priya", "2025-11-30", 4.8, 45), dimensions: { length_cm: 500, width_cm: 260, height_cm: 240 }, entrance: { width_cm: 280, height_cm: 240 },
    house_rules: ["Weekdays only", "Leave by 7 PM sharp"], policy: "moderate",
    access_method: "security_assisted", check_in_method: "qr", instructions: "Show the QR code to the watchman. Park in the covered slot marked P2.",
    min_minutes: 120, max_minutes: 600, buffer_minutes: 30, hours: every("09:00", "19:00", weekdays), busyness: 0.3,
    reviews: [rv("Varun", 5, 5, "Saved me from MG Road parking chaos.", "2026-11-18")],
  },
  {
    id: lid(7), title: "Shaded spot near Lalbagh West Gate", approx_area: "Basavanagudi",
    approx: { lat: 12.9449, lng: 77.5781 }, exact: { lat: 12.94477, lng: 77.57826, address: "No. 8, Bull Temple Road cross, Basavanagudi, Bengaluru 560004 (demo address)" },
    scene: "driveway", palette: 6, hourly_paise: 3500, vehicle_types: ["two_wheeler", "hatchback", "sedan"],
    facilities: ["lighting"], verified: true, instant_book: true,
    description: "Under a big rain tree, so the car stays cool. Walk to Lalbagh West Gate and the old tiffin rooms.",
    owner: owner(7, "Gopal", "2025-07-08", 4.5, 60), dimensions: { length_cm: 480, width_cm: 250, height_cm: null }, entrance: { width_cm: 270, height_cm: null },
    house_rules: ["Morning walkers welcome from 6 AM", "Leaves fall on cars: it's a tree"], policy: "flexible",
    access_method: "open_access", check_in_method: "self", instructions: "Enter through the open gate and park along the wall under the tree.",
    min_minutes: 60, max_minutes: 600, buffer_minutes: 0, hours: every("06:00", "21:00"), busyness: 0.15,
    reviews: [rv("Shreya", 4, 5, "Great for a Lalbagh morning walk.", "2026-11-09")],
  },
  {
    id: lid(8), title: "Secure stilt parking, HSR Sector 2", approx_area: "HSR Layout",
    approx: { lat: 12.9121, lng: 77.6468 }, exact: { lat: 12.91208, lng: 77.64703, address: "Stilt bay 3, No. 142, 19th Main, Sector 2, HSR Layout, Bengaluru 560102 (demo address)" },
    scene: "basement", palette: 7, hourly_paise: 5500, vehicle_types: ["hatchback", "sedan", "suv"],
    facilities: ["covered", "cctv", "security_guard", "lighting", "gated"], verified: true, instant_book: true,
    description: "Stilt-floor bay in a small building near the 27th Main cafés and offices.",
    owner: owner(8, "Anil", "2025-05-18", 4.7, 25), dimensions: { length_cm: 500, width_cm: 250, height_cm: 220 }, entrance: { width_cm: 300, height_cm: 220 },
    house_rules: ["Max height 2.2 m", "No overnight stays without asking"], policy: "moderate",
    access_method: "security_assisted", check_in_method: "qr", instructions: "Show the QR code at the security cabin. Bay 3 is the second from the ramp.",
    min_minutes: 60, max_minutes: 900, buffer_minutes: 15, hours: every("07:00", "23:00"), busyness: 0.4,
    reviews: [rv("Neha", 5, 4, "Felt very safe leaving the car here.", "2026-12-02"), rv("Manoj", 4, 4, "", "2026-11-21")],
  },
  {
    id: lid(9), title: "Driveway near Manipal Hospital", approx_area: "HAL Airport Road",
    approx: { lat: 12.9584, lng: 77.6488 }, exact: { lat: 12.95826, lng: 77.64867, address: "No. 64, Kodihalli, HAL Airport Road, Bengaluru 560017 (demo address)" },
    scene: "driveway", palette: 1, hourly_paise: 4500, vehicle_types: ["hatchback", "sedan", "suv", "two_wheeler"],
    facilities: ["lighting", "gated", "independent_access"], verified: true, instant_book: true,
    description: "For hospital visits: 6-minute walk to the main entrance, open late, long stays welcome.",
    owner: owner(9, "Mary", "2025-02-11", 5, 10), dimensions: { length_cm: 520, width_cm: 270, height_cm: null }, entrance: { width_cm: 290, height_cm: null },
    house_rules: ["Quiet after 10 PM", "Overnight stays allowed"], policy: "flexible",
    access_method: "open_access", check_in_method: "self", instructions: "The gate code is in the app after booking. Park in front of the grey door.",
    min_minutes: 60, max_minutes: 1440, buffer_minutes: 0, hours: every("00:00", "24:00"), busyness: 0.3,
    reviews: [rv("Rahul", 5, 5, "Mary checked in on us during a stressful day. Thank you.", "2026-11-30")],
  },
  {
    id: lid(10), title: "Bike bay near MG Road Metro", approx_area: "MG Road",
    approx: { lat: 12.9748, lng: 77.6079 }, exact: { lat: 12.97477, lng: 77.60812, address: "Rear yard, No. 9, Church Street cross, Bengaluru 560001 (demo address)" },
    scene: "bike", palette: 0, hourly_paise: 2000, vehicle_types: ["two_wheeler"],
    facilities: ["cctv", "lighting", "covered"], verified: true, instant_book: true,
    description: "Covered rear yard for bikes, a short walk from MG Road Metro and Church Street.",
    owner: owner(10, "Joseph", "2025-10-02", 4.6, 35), dimensions: { length_cm: 220, width_cm: 100, height_cm: 220 }, entrance: { width_cm: 110, height_cm: 220 },
    house_rules: ["Two-wheelers only", "No leaving helmets on the bike"], policy: "flexible",
    access_method: "host_assisted", check_in_method: "otp", instructions: "Joseph runs the shop in front. Tell him your code.",
    min_minutes: 30, max_minutes: 600, buffer_minutes: 0, hours: every("09:00", "22:00"), busyness: 0.35,
    reviews: [],
  },
  {
    id: lid(11), title: "Tech park side lane, Whitefield", approx_area: "Whitefield",
    approx: { lat: 12.9702, lng: 77.7492 }, exact: { lat: 12.97031, lng: 77.74933, address: "No. 22, ITPL Main Road cross, Whitefield, Bengaluru 560066 (demo address)" },
    scene: "carport", palette: 2, hourly_paise: 4000, vehicle_types: ["hatchback", "sedan", "suv"],
    facilities: ["covered", "lighting"], verified: false, instant_book: true,
    description: "Covered spot 8 minutes from the tech park gate. Weekday office hours.",
    owner: owner(11, "Deepa", "2026-10-21", null, null, false), dimensions: { length_cm: 500, width_cm: 260, height_cm: 230 }, entrance: { width_cm: 280, height_cm: 230 },
    house_rules: ["Weekdays only"], policy: "moderate",
    access_method: "open_access", check_in_method: "self", instructions: "Park under the shed on the left. The gate is open during listed hours.",
    min_minutes: 120, max_minutes: 660, buffer_minutes: 0, hours: every("08:00", "20:00", weekdays), busyness: 0.2,
    reviews: [],
  },
  {
    id: lid(12), title: "Corner plot near Banashankari Temple", approx_area: "Banashankari 2nd Stage",
    approx: { lat: 12.9252, lng: 77.5596 }, exact: { lat: 12.92531, lng: 77.55977, address: "No. 3, 27th Cross, BSK 2nd Stage, Bengaluru 560070 (demo address)" },
    scene: "driveway", palette: 3, hourly_paise: 3000, vehicle_types: ["two_wheeler", "hatchback", "sedan", "suv"],
    facilities: ["gated"], verified: true, instant_book: true,
    description: "Open corner plot with space for two cars. Temple and the BDA complex are close by.",
    owner: owner(12, "Shankar", "2025-04-04", 4.4, 40), dimensions: { length_cm: 550, width_cm: 300, height_cm: null }, entrance: { width_cm: 350, height_cm: null },
    house_rules: ["Festival days get busy"], policy: "flexible",
    access_method: "open_access", check_in_method: "self", instructions: "Enter from 27th Cross. Park on the side closest to the wall.",
    min_minutes: 60, max_minutes: 720, buffer_minutes: 0, hours: every("05:30", "21:30"), busyness: 0.25,
    reviews: [rv("Lavanya", 4, 4, "Simple and close to the temple.", "2026-11-12")],
  },
];

/**
 * Views of the real neighbourhood: 3D map renders of each demo listing's
 * location (OpenFreeMap tiles, OpenStreetMap data), saved as JPEGs in
 * public/demo/places. Listing photos show the approximate area; the entrance
 * view with the exact pin is only handed out with a confirmed booking's
 * access details. Hosts' own photos replace these in shared mode.
 */
const MAP_CREDIT = { author: "© OpenStreetMap contributors, OpenMapTiles, OpenFreeMap", licence: "ODbL", licence_url: "https://www.openstreetmap.org/copyright", source_url: "https://openfreemap.org" };
const n = (l: MockListing) => Number(l.id.slice(-2));

export function photosFor(l: MockListing): Photo[] {
  if (l.linked) return l.linked.photos;
  const base = `/demo/places/l${n(l)}`;
  return [
    { id: `${l.id}-1`, url: `${base}-area.jpg`, alt: `3D view of ${l.approx_area}. The shaded circle is the area the space is in; the exact spot is shared after booking.`, kind: "space", credit: MAP_CREDIT },
    { id: `${l.id}-2`, url: `${base}-street.jpg`, alt: `Street-level 3D view across ${l.approx_area}`, kind: "access_route", credit: MAP_CREDIT },
  ];
}

/** The exact spot, with a pin on the bay. Only for confirmed bookings. */
export function entrancePhotoFor(l: MockListing): Photo | null {
  if (l.linked) return l.linked.entrance_photo;
  return {
    id: `${l.id}-entrance`, url: `/demo/places/l${n(l)}-entrance.jpg`, kind: "entrance", credit: MAP_CREDIT,
    alt: `3D view of the exact spot. The pin marks ${BAY_NAME[l.scene].toLowerCase()} at ${l.exact.address.replace(/ \(demo address\)$/, "").split(",").slice(0, 2).join(",")}.`,
  };
}

export const MOCK_USER = {
  id: "11111111-2222-4333-8444-555555555555",
  email: "driver@parkfee.dev",
  full_name: "Demo Driver",
  phone: "+91 98450 00000",
};

/** MOCK operations account for the admin space. Demo login: admin@parkfee.dev / ParkFee2026 */
export const MOCK_ADMIN = {
  id: "11111111-2222-4333-8444-aaaaaaaaaaaa",
  email: "admin@parkfee.dev",
  full_name: "Asha (ParkFee ops)",
  phone: "+91 98450 00001",
};

const LAYOUT: Record<MockListing["scene"], string> = {
  driveway: "Open driveway in front of an independent house. The bay runs from the gate to the porch; the house is on your right as you drive in.",
  carport: "Roofed carport on the side of the house, reached through the main gate. One car-width bay under the roof.",
  basement: "Marked bay in a residential basement, down a single ramp from the street. Pillars on both sides of the bay.",
  bike: "Paved yard inside the compound wall with marked two-wheeler spots along the wall.",
};
const BAY_NAME: Record<MockListing["scene"], string> = { driveway: "Driveway bay", carport: "Carport bay", basement: "Basement bay B-7", bike: "Bike spot 2" };

/** MOCK site plan and owner terms, derived from the listing. */
export function siteFor(l: MockListing): SiteInfo {
  if (l.linked) return l.linked.site;
  return {
    spaces: [{
      id: `${l.id}-bay-1`, label: BAY_NAME[l.scene], length_cm: l.dimensions.length_cm, width_cm: l.dimensions.width_cm,
      height_cm: l.dimensions.height_cm, covered: l.facilities.includes("covered") || l.scene === "carport" || l.scene === "basement",
      vehicle_types: l.vehicle_types,
    }],
    layout: LAYOUT[l.scene],
    terms: [
      ...l.house_rules,
      "Park only in the bay named in your booking, inside its markings.",
      "Arrive within 10 minutes of your start time. After that the booking is cancelled as a no-show and the bay goes to the next driver in the queue.",
      "Leave by your departure time. Overstay after a 10-minute grace is charged at 1.5× the hourly rate.",
      "Keep the gate closed behind you and don't block neighbours or the owner's own vehicle.",
      `${l.owner.first_name} and ParkFee aren't responsible for valuables left in the vehicle.`,
    ],
    terms_version: `${l.id.slice(-2)}-2026-12-01`,
  };
}
