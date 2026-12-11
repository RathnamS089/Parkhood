/**
 * The driver app's only door to data. UI components import from here and
 * never from mock/ or fixtures directly. NEXT_PUBLIC_APP_MODE picks the adapter.
 */
export { authService, mockOpenResetLink } from "./auth";
export { parkingService } from "./parking";
export { availabilityService } from "./availability";
export { bookingService, mockBooking } from "./booking";
export { paymentService, openRazorpayCheckout, getPaymentsInfo, type PaymentsInfo } from "./payment";
export { vehicleService } from "./vehicle";
export { notificationService } from "./notification";
export { reviewService } from "./review";
export { identityService } from "./identity";
export { waitlistService, mockWaitlist } from "./waitlist";
export { rewardsService } from "./rewards";
export { placesService, recentSearches } from "./places";
export { publicParkingService, type PublicLot, type PublicLotResponse, type PublicLotsResponse } from "./public-parking";
export { ServiceError, errorMessage, isServiceError } from "./errors";
export { resetMockStore } from "./mock/store";
export { startOwnerLink, LINK_EVENT } from "./owner-link";
export { isLinkedId as isOwnerAppSpace } from "@shared/mock/linked";
