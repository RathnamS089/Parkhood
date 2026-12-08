"use client";
import { useRouter } from "next/navigation";
import { Search } from "lucide-react";
import { Button } from "@/components/ui/button";

export function HeroSearch({ signedIn }: { signedIn: boolean }) {
  const router = useRouter();
  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const q = String(new FormData(e.currentTarget).get("q") ?? "").trim();
    const target = `/explore${q ? `?q=${encodeURIComponent(q)}` : ""}`;
    router.push(signedIn ? target : `/signup?next=${encodeURIComponent(target)}`);
  }
  return (
    <form onSubmit={onSubmit} role="search" className="flex flex-col gap-3 sm:flex-row sm:items-center">
      <label htmlFor="hero-q" className="sr-only">Where are you going?</label>
      <div className="flex h-13 flex-1 items-center gap-2 rounded-full border-2 border-foreground bg-card px-5">
        <Search className="size-5 text-muted-foreground" aria-hidden />
        <input id="hero-q" name="q" placeholder="Metro station, hospital, address…" className="h-full w-full bg-transparent text-base outline-none placeholder:text-muted-foreground" />
      </div>
      <Button type="submit" variant="accent" size="lg">Find parking</Button>
    </form>
  );
}
