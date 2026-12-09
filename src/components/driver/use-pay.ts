"use client";
import { useState } from "react";
import { toast } from "sonner";
import { localAlert } from "@/driver/lib/alerts";
import { useSession } from "@/driver/hooks/session";
import { errorMessage, openRazorpayCheckout, paymentService } from "@/driver/services";
import type { Booking, PaymentOrder } from "@/driver/types";

/**
 * Runs a payment through whichever provider the backend returned: opens the
 * labelled mock sheet in mock mode, Razorpay Checkout in shared mode. The
 * caller renders <MockPaymentSheet {...mockSheet} />.
 */
export function usePay(onPaid: (b: Booking) => void) {
  const { session } = useSession();
  const [order, setOrder] = useState<PaymentOrder | null>(null);
  const [busy, setBusy] = useState(false);

  async function confirm(o: PaymentOrder, response: Parameters<typeof paymentService.confirm>[1]) {
    setBusy(true);
    try {
      const { result, booking } = await paymentService.confirm(o, response);
      setOrder(null);
      if (result.status === "captured") onPaid(booking);
      else {
        toast.error("Payment failed: not booked yet", { description: result.message ?? "You weren't charged. Your hold stays until its timer ends, so you can try again." });
        localAlert("Not booked", "Payment failed. Try again before your 10-minute hold ends.");
      }
    } catch (e) {
      setOrder(null);
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function start(o: PaymentOrder) {
    if (o.provider === "mock") { setOrder(o); return; }
    try {
      const r = await openRazorpayCheckout(o, { name: session?.user.full_name, email: session?.user.email, contact: session?.user.phone });
      await confirm(o, r);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }

  const mockSheet = {
    order,
    open: Boolean(order),
    busy,
    onResult: (r: "success" | "failure" | "dismiss") => {
      if (!order) return;
      if (r === "dismiss") { if (!busy) setOrder(null); return; }
      void confirm(order, { provider: "mock", mock_outcome: r });
    },
  };
  return { start, mockSheet, busy };
}
