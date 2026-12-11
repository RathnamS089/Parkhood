"use client";
import Link from "next/link";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";

export function StepFooter({ step, saving, label = "Save and continue" }: { step: number; saving: boolean; label?: string }) {
  return (
    <div className="sticky bottom-20 z-10 mt-8 flex items-center justify-between gap-3 rounded-full bg-background/90 p-2 backdrop-blur md:bottom-4">
      {step > 1 ? (
        <Button asChild variant="ghost"><Link href={`?step=${step - 1}`}><ArrowLeft /> Back</Link></Button>
      ) : <span />}
      <Button type="submit" variant="accent" loading={saving}>{label} <ArrowRight /></Button>
    </div>
  );
}
