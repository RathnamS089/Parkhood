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
    <form onSubmit={onSubmit} role="search" className="flex gap-2 rounded-xl border bg-card p-2 shadow-sm">
      <label htmlFor="hero-q" className="sr-only">Where are you going?</label>
      <div className="flex flex-1 items-center gap-2 px-2">
        <Search className="size-5 text-muted-foreground" aria-hidden />
        <input id="hero-q" name="q" placeholder="Metro station, hospital, address…" className="h-11 w-full bg-transparent text-base outline-none" />
      </div>
      <Button type="submit" variant="accent" size="lg">Find parking</Button>
    </form>
  );
}
