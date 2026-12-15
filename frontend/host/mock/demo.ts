/**
 * Mock mode: the sample host workspace. The demo driver account
 * (driver@parkfee.dev) hosts these two spaces; any other mock account starts
 * with an empty workspace. Bookings, ledger and payouts are sample data, and
 * no money moves.
 */
import {
  atLocal, commissionOf, dateOffset, defaultAvailability, formatTime, localDate, refreshLedger, takeHome,
  type Booking, type Entry, type Listing, type Owner, type Workspace,
} from "@shared/owner/domain";

export const demoOtp = "482901";
const listingId = "4af41294-7b49-4930-b626-95f7412e9651";
const secondListingId = "affc9b07-ed16-4be8-ac50-017f296c960d";
const sampleId = (prefix: number, index: number) => `${String(prefix).padStart(8, "0")}-7b49-4930-b626-${String(index).padStart(12, "0")}`;

export function createOwner(name: string, email: string, id = crypto.randomUUID()): Owner {
  return {
    id, role: "owner", name, email, phone: "", bio: "", property: "", permission: false, onboarded: false,
    verification: "unsubmitted", preferences: { theme: "system", hourlyPaise: 8000, availability: defaultAvailability(), autoApprove: true, email: true, push: false },
  };
}

export function emptyWorkspace(owner: Owner): Workspace {
  return { owner, listings: [], bookings: [], entries: [], notifications: [], payout: { eligiblePaise: 0, pendingPaise: 0, history: [], canRequest: false, manual: true } };
}

/** The sample workspace, hosted by `who` (the signed-in mock account). */
export function demoWorkspace(who: Pick<Owner, "id" | "name" | "email"> & { phone?: string | null }, now = Date.now()): Workspace {
  const today = localDate(now);
  const shortly = (hours: number) => new Date(now + hours * 3_600_000).toISOString();
  const owner = {
    ...createOwner(who.name, who.email, who.id),
    phone: who.phone || "+91 90000 12002", property: "12th Main Road, Indiranagar, Bengaluru",
    bio: "I host two covered parking bays in Indiranagar.", permission: true, onboarded: true, verification: "approved" as const,
  };
  const primary: Listing = {
    id: listingId, ownerId: owner.id, title: "Indiranagar Driveway", description: "Quiet, covered parking with easy entry from 12th Main Road.",
    address: "12th Main Road, Indiranagar, Bengaluru", area: "Indiranagar, Bengaluru", entranceLocation: "Black gate on 12th Main",
    latitude: 12.9698, longitude: 77.6449, propertyType: "Independent house", capacity: 2,
    length: 5.5, width: 2.7, clearance: 2.4, entranceWidth: 3.2, vehicles: ["Hatchback", "Sedan", "SUV"], facilities: ["Covered parking", "CCTV", "Lighting", "Gate"],
    photos: [{ id: sampleId(19, 1), url: "/demo/host/parking-1.webp", category: "Parking space" }],
    hourlyPaise: 8000, dailyPaise: 55000, monthlyPaise: null, minMinutes: 60, maxMinutes: 720, availability: defaultAvailability(),
    access: "owner_assisted", entryInstructions: "Pull up to the black gate and use the intercom.", gateInstructions: "Press the button marked Parking.",
    restrictions: "Keep the walkway clear.", autoApprove: false, permission: true, status: "live", verification: "approved", updatedAt: atLocal(today),
  };
  const secondary: Listing = {
    ...structuredClone(primary), id: secondListingId, title: "Koramangala Carport", address: "5th Block, Koramangala, Bengaluru",
    area: "Koramangala, Bengaluru", latitude: 12.9355, longitude: 77.614, capacity: 1, hourlyPaise: 6500, status: "paused",
    photos: [{ id: sampleId(19, 2), url: "/demo/host/parking-2.webp", category: "Parking space" }], access: "self_service",
  };
  // feePaise is the parking fee the driver paid; the owner earns it less ParkFee's commission.
  const booking = (index: number, name: string, initials: string, model: string, plate_masked: string, status: Booking["status"], startsAt: string, endsAt: string, bay: number, feePaise: number, type = "Sedan", spot = listingId): Booking => ({
    id: sampleId(22, index), listingId: spot, reference: "PF-" + (1040 + index), customer: { name, initials, phone: "+919000012003" },
    vehicle: { model, plate_masked, type }, startsAt, endsAt, bay, expectedPaise: takeHome(feePaise), parkingFeePaise: feePaise, status,
    paymentStatus: status === "cancelled" ? "refunded" : "paid",
  });
  // Pay first: Meera has paid and waits for an answer (15 minutes, as in the driver app).
  const answerBy = shortly(0.25);
  const bookings = [
    booking(1, "Priya Sharma", "PS", "Honda City", "KA •••• 4821", "confirmed", shortly(0.25), shortly(3.25), 1, 24000),
    { ...booking(2, "Rahul Menon", "RM", "Tata Nexon", "KA •••• 6742", "active", shortly(-1), shortly(1), 2, 16000, "SUV"), extension: { endsAt: shortly(1.5) } },
    { ...booking(3, "Meera Iyer", "MI", "Hyundai i20", "KA •••• 2918", "pending_approval", atLocal(dateOffset(today, 1), "10:00"), atLocal(dateOffset(today, 1), "13:00"), 1, 24000, "Hatchback"), answerBy },
    booking(4, "Karan Shah", "KS", "Skoda Slavia", "KA •••• 7130", "completed", atLocal(dateOffset(today, -1), "08:00"), atLocal(dateOffset(today, -1), "11:00"), 1, 24000),
    booking(5, "Nisha Rao", "NR", "Maruti Swift", "KA •••• 1824", "cancelled", atLocal(dateOffset(today, 2), "14:00"), atLocal(dateOffset(today, 2), "15:00"), 1, 8000, "Hatchback"),
    booking(6, "Dev Patel", "DP", "Toyota Glanza", "KA •••• 3097", "confirmed", atLocal(dateOffset(today, 3), "11:00"), atLocal(dateOffset(today, 3), "13:00"), 1, 13000, "Hatchback", secondListingId),
  ];
  const entries: Entry[] = [];
  const settlementId = sampleId(25, 1);
  const monthDates = [1, 3, 5, 7, 9, 11, 13, 15, 17, 19, 21, 23, 25, 27, 29, 31];
  const thisMonth = today.slice(0, 7) + "-01";
  const lastMonth = dateOffset(thisMonth, -1).slice(0, 7) + "-01";
  const amounts = [47000, 66000, 52000, 102000, 74000, 119000, 92000, 151000];
  for (const month of [lastMonth, thisMonth]) {
    monthDates.forEach((day, index) => {
      const date = month.slice(0, 8) + String(day).padStart(2, "0");
      if (date > today || localDate(atLocal(date)) !== date) return;
      const sequence = entries.length + 1;
      const grossPaise = amounts[index % amounts.length] + (month === thisMonth ? 15000 : 0);
      const commissionPaise = commissionOf(grossPaise);
      const ref = "PF-" + (930 + sequence);
      const startsAt = atLocal(date, "08:00");
      const endsAt = atLocal(date, "14:00");
      const spot = index % 5 === 4 ? secondListingId : listingId;
      const historical = { ...booking(30 + sequence, index % 2 ? "Ishaan Roy" : "Ananya Das", index % 2 ? "IR" : "AD", "Hyundai Verna", "KA •••• 2051",
        "completed", startsAt, endsAt, 1, grossPaise, "Sedan", spot), reference: ref };
      bookings.push(historical);
      entries.push({ id: sampleId(23, sequence), bookingId: historical.id, reference: ref, listingId: spot, description: "Parking booking", at: endsAt,
        grossPaise, commissionPaise, refundPaise: index === 3 && month === lastMonth ? 12000 : 0, status: month === lastMonth ? "settled" : date === today ? "pending" : "available",
        payoutId: month === lastMonth ? settlementId : null });
    });
  }
  const sums = (status: Entry["status"]) => entries.filter(item => item.status === status).reduce((total, item) => total + item.grossPaise - item.commissionPaise - item.refundPaise, 0);
  const settled = entries.filter(item => item.status === "settled").length;
  return refreshLedger({
    owner, listings: [primary, secondary], bookings, entries,
    notifications: [
      { id: sampleId(24, 1), kind: "approval", title: "New paid booking request", description: `Meera Iyer paid for a bay at Indiranagar Driveway. Accept by ${formatTime(answerBy)} or they're refunded in full.`, at: new Date(now).toISOString(), read: false, href: "/host/bookings/" + bookings[2].id },
      { id: sampleId(24, 2), kind: "arrival", title: "Rahul Menon has arrived", description: "Tata Nexon · KA •••• 6742 · Bay 2", at: shortly(-1), read: false, href: "/host/bookings/" + bookings[1].id },
      { id: sampleId(24, 3), kind: "payout", title: "Demo settlement completed", description: "The latest sample settlement is in your payout history.", at: atLocal(dateOffset(today, -1)), read: true, href: "/host/payouts" },
      { id: sampleId(24, 4), kind: "verification", title: "Demo listing approved", description: "Indiranagar Driveway is available in the demo workspace.", at: atLocal(dateOffset(today, -4)), read: true, href: "/host/parking/" + listingId },
    ],
    payout: { eligiblePaise: sums("available"), pendingPaise: sums("pending"), account: { label: "Demo settlement account", masked: "•••• 4028" }, canRequest: false, manual: true,
      history: [{ id: settlementId, amountPaise: sums("settled"), at: atLocal(dateOffset(today, -1)), status: "settled", reference: "DEMO-UTR-" + lastMonth.slice(0, 7).replace("-", ""), bookings: settled }] },
  }, now);
}
