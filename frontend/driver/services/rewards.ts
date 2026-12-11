/**
 * rewardsService: ParkFee cash. Each paid booking earns a scratch card; its
 * cashback unlocks when the driver checks out and can be used at checkout
 * (rules in lib/rewards.ts). The mock keeps the ledger in the browser. The
 * shared backend has no rewards tables yet, so rewards are off there and the
 * UI hides them (rewardsService.enabled).
 */
import { APP_MODE } from "@shared/driver/config";
import type { RewardsSummary, ScratchCard } from "@shared/driver/types";
import { ServiceError } from "./errors";
import { cardForBooking, cashBalance, rewardsSummary, scratchCard } from "./mock/rewards";
import { requireUserId } from "./mock/session";
import { latency, mutate, sweep } from "./mock/store";

export interface RewardsService {
  readonly enabled: boolean;
  summary(): Promise<RewardsSummary>;
  /** Usable ParkFee cash right now. */
  balance(): Promise<number>;
  /** Reveal a card's cashback. */
  scratch(cardId: string): Promise<ScratchCard>;
  cardForBooking(bookingId: string): Promise<ScratchCard | null>;
}

export const mockRewards: RewardsService = {
  enabled: true,
  async summary() {
    await latency(200);
    const uid = requireUserId();
    return mutate((s) => { sweep(s); return rewardsSummary(s, uid); });
  },
  async balance() {
    const uid = requireUserId();
    return mutate((s) => { sweep(s); return cashBalance(s, uid); });
  },
  async scratch(cardId) {
    const uid = requireUserId();
    return mutate((s) => { sweep(s); return scratchCard(s, uid, cardId); });
  },
  async cardForBooking(bookingId) {
    const uid = requireUserId();
    return mutate((s) => { sweep(s); return cardForBooking(s, uid, bookingId); });
  },
};

const off = () => Promise.reject(new ServiceError("Rewards aren't on the shared backend yet.", "unavailable", 503));
export const sharedRewards: RewardsService = {
  enabled: false,
  summary: off,
  balance: () => Promise.resolve(0),
  scratch: off,
  cardForBooking: () => Promise.resolve(null),
};

export const rewardsService: RewardsService = APP_MODE === "shared" ? sharedRewards : mockRewards;
