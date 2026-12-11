"use client";
import { Button } from "@/components/ui/button";

export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main id="main" className="mx-auto flex min-h-[60dvh] max-w-md flex-col items-center justify-center px-5 text-center">
      <h1 className="font-display text-5xl font-black leading-[0.9]">Something went wrong</h1>
      <p className="mt-2 text-muted-foreground">Please try again. If it keeps happening, contact support.</p>
      <Button className="mt-6" onClick={reset}>Try again</Button>
    </main>
  );
}
