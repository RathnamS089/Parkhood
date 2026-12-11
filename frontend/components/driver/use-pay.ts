"use client";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { localAlert } from "@/driver/lib/alerts";
import { useSession } from "@/driver/hooks/session";
import { errorMessage, getPaymentsInfo, openRazorpayCheckout, paymentService, type PaymentsInfo } from "@/driver/services";
import type { Booking, PaymentOrder } from "@shared/driver/types";

/** Which payment provider the server is set up for (null while loading). */
export function usePaymentsInfo() {
  const [info, setInfo] = useState<PaymentsInfo | null>(null);
  useEffect(() => {
    let live = true;
    void getPaymentsInfo().then((i) => { if (live) setInfo(i); });
    return () => { live = false; };
  }, []);
  return info;
}

/**
 * Runs a payment through whichever provider the server returned: the labelled
 * mock sheet when no Razorpay keys are set, Razorpay Checkout otherwise (test
 * mode in the demo app). The caller renders <MockPaymentSheet {...mockSheet} />.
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
