"use client";
import { FlaskConical } from "lucide-react";
import { formatINR } from "@/driver/lib/money";
import type { PaymentOrder } from "@shared/driver/types";
import { Button, Sheet } from "./ui";

/**
 * MOCK PAYMENT PROVIDER. Stands in for Razorpay Checkout during independent
 * development. It never takes card details and never moves money; the tester
 * picks the outcome.
 */
export function MockPaymentSheet({ order, open, onResult, busy }: { order: PaymentOrder | null; open: boolean; onResult: (r: "success" | "failure" | "dismiss") => void; busy?: boolean }) {
  return (
    <Sheet open={open} onOpenChange={(o) => !o && onResult("dismiss")} title="Mock payment" description="Development only. No real payment is taken.">
      {order && (
        <div className="space-y-5">
          <div className="rounded-2xl border-2 border-dashed border-amber-400/70 bg-amber-50 p-4 text-amber-900 dark:bg-amber-950/40 dark:text-amber-100">
            <p className="flex items-center gap-2 font-semibold"><FlaskConical className="size-4" />Simulated payment provider</p>
            <p className="mt-1 text-sm">This replaces Razorpay until payment keys are connected. Choose what should happen. Nothing is charged.</p>
          </div>
          <dl className="space-y-1 text-sm">
            <div className="flex justify-between"><dt className="text-muted-foreground">Amount</dt><dd className="text-lg font-semibold">{formatINR(order.amount_paise)}</dd></div>
            <div className="flex justify-between"><dt className="text-muted-foreground">For</dt><dd>{order.purpose === "extension" ? "Parking extension" : "Parking booking"}</dd></div>
            <div className="flex justify-between"><dt className="text-muted-foreground">Order</dt><dd className="font-mono text-xs">{order.id}</dd></div>
          </dl>
          <div className="grid gap-2">
            <Button size="lg" loading={busy} onClick={() => onResult("success")}>Simulate successful payment</Button>
            <Button size="lg" variant="outline" disabled={busy} onClick={() => onResult("failure")}>Simulate failed payment</Button>
          </div>
        </div>
      )}
    </Sheet>
  );
}
