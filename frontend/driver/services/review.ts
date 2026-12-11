/** reviewService: rate the parking and the owner after a completed booking (one review per booking). */
import { APP_MODE } from "@shared/driver/config";
import type { Review } from "@shared/driver/types";
import { ServiceError } from "./errors";
import { request } from "./http";
import { requireUserId } from "./mock/session";
import { latency, load, mutate, uuid } from "./mock/store";

export interface ReviewInput { booking_id: string; parking_rating: number; owner_rating: number; comment: string | null }

export interface ReviewService {
  submit(input: ReviewInput): Promise<Review>;
  forParking(parkingId: string): Promise<Review[]>;
}

function checkRatings(i: ReviewInput) {
  for (const r of [i.parking_rating, i.owner_rating]) if (!Number.isInteger(r) || r < 1 || r > 5) throw new ServiceError("Pick 1 to 5 stars.", "validation", 422);
  if (i.comment && i.comment.length > 1000) throw new ServiceError("Keep the review under 1000 characters.", "validation", 422);
}

export const mockReviews: ReviewService = {
  async submit(input) {
    await latency(400);
    checkRatings(input);
    const uid = requireUserId();
    return mutate((s) => {
      const b = s.bookings.find((x) => x.id === input.booking_id && x.driver_id === uid);
      if (!b) throw new ServiceError("Booking not found.", "not_found", 404);
      if (b.status !== "completed") throw new ServiceError("You can review after checking out.", "conflict", 409);
      if (b.reviewed) throw new ServiceError("You've already reviewed this booking.", "conflict", 409);
      const name = s.accounts.find((a) => a.user.id === uid)?.user.full_name?.split(" ")[0] ?? "Driver";
      const r = { id: uuid(), booking_id: b.id, author_name: name, parking_rating: input.parking_rating, owner_rating: input.owner_rating, comment: input.comment?.trim() || null, created_at: new Date().toISOString() };
      s.reviews.push({ ...r, listing_id: b.listing_id });
      b.reviewed = true;
      return r;
    });
  },
  async forParking(parkingId) {
    await latency(200);
    return load().reviews.filter((r) => r.listing_id === parkingId).map(({ listing_id: _l, ...r }) => r);
  },
};

export const sharedReviews: ReviewService = {
  submit: (input) => request<Review>(`/driver/bookings/${input.booking_id}/review`, { method: "POST", body: input }),
  forParking: (id) => request<Review[]>(`/driver/parking/${id}/reviews`),
};

export const reviewService: ReviewService = APP_MODE === "shared" ? sharedReviews : mockReviews;
