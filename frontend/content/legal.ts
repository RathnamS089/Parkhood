/**
 * Legal documents. These are working drafts for the pilot and MUST be
 * reviewed by a lawyer before production launch (see docs/PLAN.md).
 * Versioned with platform_config.terms_version.
 */
export const LEGAL_VERSION = "2026-12-15";

export const LEGAL_DOCS: Record<string, { title: string; sections: [string, string][] }> = {
  terms: {
    title: "Terms of Service",
    sections: [
      ["What ParkFee is", "ParkFee is a marketplace that connects people who have private parking space (hosts) with people who need parking (drivers). ParkFee does not own or operate parking spaces."],
      ["Accounts", "You must be 18 or older and give accurate information. You are responsible for activity on your account. Admin access is never granted through sign-up."],
      ["Bookings", "An instant booking is confirmed straight away; a request is confirmed when the host accepts it. Times are shown in India Standard Time. You must leave the space by the end of your booking or extend it in the app."],
      ["Payment", "Drivers pay the host directly in cash on arrival. The amount is shown before you book. ParkFee takes no fee, processes no payments and holds no money for anyone. Extra time and overstay charges are also paid to the host in cash."],
      ["Conduct", "Use spaces only for parking the registered vehicle. Do not block gates, other vehicles or public roads. Follow each listing's house rules."],
      ["Liability", "Hosts provide spaces as described; drivers park at their own risk except where a host or ParkFee is legally responsible. Report incidents promptly in the app."],
      ["Enforcement", "ParkFee and hosts will never clamp, immobilise or tow a vehicle through the platform. Overstays are handled through the disclosed overstay policy and support."],
      ["Changes", "We will notify you of material changes and ask you to accept updated terms."],
    ],
  },
  privacy: {
    title: "Privacy Policy",
    sections: [
      ["What we collect", "Name, email, mobile number, vehicle details, bookings, whether cash was received, and location only when you grant permission and only for search or check-in."],
      ["Why", "To run bookings, show you nearby parking, verify hosts and listings, prevent fraud, and meet legal obligations."],
      ["Who sees what", "Hosts see a driver's name, vehicle and phone only for confirmed bookings. Drivers see a host's exact address and entry instructions only once a booking is confirmed."],
      ["Identity documents", "Verification documents are stored in a private bucket visible only to you and our verification staff, and are deleted after review except where law requires retention."],
      ["Your rights", "You can download your data and delete your account from Settings. Under India's Digital Personal Data Protection Act, 2023 you may also request correction or withdraw consent."],
      ["Processors", "Supabase (database, auth, storage), Google (maps, sign-in, AI), Resend (email), and push providers."],
    ],
  },
  "host-agreement": {
    title: "Host Agreement",
    sections: [
      ["Your right to list", "You confirm you own the space or have written permission from the owner, landlord or residents' association to rent it. Public roads, footpaths and shared common areas cannot be listed without that approval."],
      ["Accuracy", "Dimensions, photos, access steps and availability must be accurate. AI suggestions are drafts that you must check."],
      ["Verification", "Listings stay unpublished until ParkFee reviews them. We may ask for proof of ownership or permission."],
      ["Confirmed bookings", "You cannot cancel or block time already booked except in an emergency. Host cancellations may affect your reliability score."],
      ["Earnings", "The driver pays you the full booking amount in cash when they arrive. ParkFee takes no commission. Mark the cash as received in the app; if a driver doesn't pay, report it and ParkFee follows up."],
      ["Local rules", "Renting residential parking may require permission under your society bye-laws, lease or local regulations. You are responsible for compliance and taxes on your income."],
    ],
  },
  cancellation: {
    title: "Cancellation Policy",
    sections: [
      ["Nothing to refund", "Drivers pay the host in cash on arrival, so nothing is paid upfront and cancelling costs nothing."],
      ["Notice", "Each space asks for notice: flexible (1 hour), moderate (6 hours) or strict (24 hours). Please cancel in the app before then so the host can offer the time to someone else."],
      ["Late cancellations and no-shows", "These cost nothing, but repeated ones may limit your account."],
      ["Host cancellations and problems", "If a host cancels, or the space is unavailable on arrival, the driver owes nothing. Report it from the booking."],
      ["Unanswered requests", "A booking request the host does not answer in time expires automatically, and the time is free again."],
    ],
  },
  community: {
    title: "Community Guidelines",
    sections: [
      ["Respect", "Be on time, communicate early, and treat each other's property with care."],
      ["Honest reviews", "Reviews must describe a real booking. We remove reviews that are abusive, off-topic or share personal data."],
      ["Safety first", "If anything feels unsafe, leave and call 112. Then report it in the app."],
    ],
  },
  disputes: {
    title: "Damage and Dispute Procedure",
    sections: [
      ["Report quickly", "Report damage or disputes from the booking within 24 hours with photos where possible."],
      ["Review", "ParkFee support reviews evidence from both sides and may contact you. We aim to respond within 2 working days."],
      ["Outcome", "Cash is paid between driver and host, so ParkFee does not issue refunds. We record the outcome, may limit accounts that break the rules, and do not decide liability for vehicle damage; for that, use your insurance or the appropriate authorities."],
    ],
  },
};
