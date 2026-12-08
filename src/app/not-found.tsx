import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main id="main" className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center px-5 text-center">
      <p className="text-sm font-medium text-accent">404</p>
      <h1 className="mt-2 text-2xl font-semibold">This page doesn't exist</h1>
      <p className="mt-2 text-muted-foreground">The link may be old, or you may not have access to it.</p>
      <Button asChild className="mt-6"><Link href="/">Go home</Link></Button>
    </main>
  );
}
