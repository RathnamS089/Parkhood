"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { toast } from "sonner";
import { BrandMark } from "@/components/brand-mark";
import { formatINR } from "@/driver/lib/money";
import { fmtShortDate } from "@shared/driver/lib/time";
import { errorMessage } from "@/driver/services";
import type { ScratchCard as Card } from "@shared/driver/types";
import { cn } from "@/lib/utils";

/** What the revealed card says under the amount. */
export function cardStatusText(c: Pick<Card, "status" | "expires_at">) {
  switch (c.status) {
    case "pending": return "Unlocks after you check out";
    case "available": return c.expires_at ? `ParkFee cash · use by ${fmtShortDate(c.expires_at)}` : "Added to your ParkFee cash";
    case "used": return "Used";
    case "expired": return "Expired";
    case "void": return "Booking cancelled";
  }
}

/** The face under the scratch layer: the brand pin, the amount and what happens next. */
export function CardFace({ card, size = "md", pop = false }: { card: Card; size?: "md" | "lg"; pop?: boolean }) {
  const muted = card.status === "void" || card.status === "expired";
  return (
    <div className={cn("flex size-full flex-col items-center justify-center gap-1 bg-card px-4 text-center", muted && "text-muted-foreground")}>
      <BrandMark compact className={cn(size === "lg" ? "size-9" : "size-7", muted && "opacity-50 grayscale")} />
      <p className={cn("mt-1 text-muted-foreground", size === "lg" ? "text-[15px]" : "text-[13px]")}>{card.kind === "welcome" ? "Welcome gift" : "You won"}</p>
      {card.amount_paise == null && muted ? (
        <p className={cn("font-semibold", size === "lg" ? "text-[22px]" : "text-[17px]")}>Not opened</p>
      ) : card.amount_paise == null ? (
        <span className="h-10 w-24 animate-pulse rounded-lg bg-field" aria-label="Loading" />
      ) : (
        <motion.p
          initial={pop ? { scale: 0.6, opacity: 0 } : false} animate={{ scale: 1, opacity: 1 }} transition={{ type: "spring", damping: 14, stiffness: 260, delay: 0.05 }}
          className={cn("font-bold tabular-nums tracking-[-0.03em]", size === "lg" ? "text-[44px] leading-[1.05]" : "text-[30px] leading-tight", muted && "line-through decoration-2")}
        >
          {formatINR(card.amount_paise)}
        </motion.p>
      )}
      <p className={cn("font-medium", size === "lg" ? "text-[15px]" : "text-[13px]")}>cashback</p>
      <p className={cn("mt-1 text-muted-foreground", size === "lg" ? "text-[13px]" : "text-xs")}>{cardStatusText(card)}</p>
    </div>
  );
}

const PIN = "M24 41.2C20.9 36.8 12.8 29.1 12.8 19.6a11.2 11.2 0 0 1 22.4 0c0 9.5-8.1 17.2-11.2 21.6z";
const P = "M20.6 24.4V14.8h3.9c2.2 0 3.6 1.25 3.6 3.2s-1.4 3.2-3.6 3.2h-1.3v3.2zm2.6-5.3h1.1c.9 0 1.4-.4 1.4-1.1s-.5-1.1-1.4-1.1h-1.1z";

/** Paint the scratch layer: graphite with a dot grid, the ParkFee pin and a hint. */
function paintCover(ctx: CanvasRenderingContext2D, w: number, h: number) {
  ctx.globalCompositeOperation = "source-over";
  const g = ctx.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, "#2c2c2e");
  g.addColorStop(1, "#111113");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "rgba(255,255,255,0.07)";
  for (let y = 10; y < h; y += 14) for (let x = (y / 14) % 2 ? 17 : 10; x < w; x += 14) { ctx.beginPath(); ctx.arc(x, y, 1.1, 0, Math.PI * 2); ctx.fill(); }
  const s = Math.min(w, h) / 150; // pin is ~48 px on a 150 px card
  ctx.save();
  ctx.translate(w / 2 - 24 * s, h / 2 - 34 * s);
  ctx.scale(s, s);
  ctx.fillStyle = "#0f8f63";
  ctx.fill(new Path2D(PIN));
  ctx.fillStyle = "#fff";
  ctx.beginPath(); ctx.arc(24, 19.6, 7.4, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#0b3d2c";
  ctx.fill(new Path2D(P), "evenodd");
  ctx.restore();
  ctx.fillStyle = "rgba(255,255,255,0.82)";
  ctx.font = `600 ${Math.round(Math.max(12, 14 * s * 0.9))}px -apple-system, BlinkMacSystemFont, Inter, system-ui, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("Scratch to reveal", w / 2, h / 2 + 30 * s);
}

const CONFETTI = ["#0e8459", "#30d158", "#1d1d1f", "#8e8e93", "#c6eadb"];

/**
 * A scratch card. Drag across it (finger or mouse) to scratch; once about
 * 45 % is clear the rest falls away and the cashback pops. Keyboard: focus it
 * and press Enter or Space. The amount is fetched when scratching starts, so
 * it never sits in the page before the driver opens the card.
 */
export function ScratchCard({ card, onScratch, onRevealed, size = "md", className }: {
  card: Card;
  onScratch: (id: string) => Promise<Card>;
  onRevealed?: (c: Card) => void;
  size?: "md" | "lg";
  className?: string;
}) {
  const reduce = useReducedMotion();
  const [data, setData] = useState(card);
  const [revealed, setRevealed] = useState(card.scratched);
  const [touched, setTouched] = useState(false);
  const [burst, setBurst] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const last = useRef<{ x: number; y: number } | null>(null);
  const moves = useRef(0);
  const asked = useRef<Promise<Card> | null>(null);
  const done = useRef(card.scratched);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- the parent can hand in a fresher copy of the card
  useEffect(() => { setData(card); if (card.scratched) { done.current = true; setRevealed(true); } }, [card]);

  useEffect(() => {
    const c = canvas.current, el = wrap.current;
    if (!c || !el || revealed) return;
    const paint = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const { width, height } = el.getBoundingClientRect();
      c.width = Math.round(width * dpr);
      c.height = Math.round(height * dpr);
      const ctx = c.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      paintCover(ctx, width, height);
    };
    paint();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => { if (!moves.current) paint(); });
    ro.observe(el);
    return () => ro.disconnect();
  }, [revealed]);

  const fetchAmount = useCallback(() => {
    if (!asked.current) {
      asked.current = onScratch(card.id).then((c) => { setData(c); return c; });
      asked.current.catch((e) => { toast.error(errorMessage(e)); asked.current = null; });
    }
    return asked.current;
  }, [card.id, onScratch]);

  const finish = useCallback(async () => {
    if (done.current) return;
    done.current = true;
    try {
      const c = await fetchAmount();
      setRevealed(true);
      if (!reduce) setBurst(true);
      onRevealed?.(c);
    } catch {
      done.current = false;
    }
  }, [fetchAmount, onRevealed, reduce]);

  function scratchTo(x: number, y: number) {
    const c = canvas.current;
    const ctx = c?.getContext("2d");
    if (!c || !ctx) return;
    ctx.globalCompositeOperation = "destination-out";
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.lineWidth = size === "lg" ? 46 : 36;
    ctx.beginPath();
    const from = last.current ?? { x, y };
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(x + 0.01, y);
    ctx.stroke();
    last.current = { x, y };
    if (++moves.current % 8 === 0 && clearedShare(c) > 0.45) void finish();
  }

  const point = (e: React.PointerEvent) => {
    const r = canvas.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  return (
    <div
      ref={wrap}
      className={cn("relative isolate aspect-square select-none overflow-hidden rounded-[22px] border border-border bg-card", size === "lg" ? "w-full max-w-[300px]" : "w-full", className)}
    >
      <CardFace card={data} size={size} pop={revealed && touched} />
      <AnimatePresence>
        {!revealed && (
          <motion.canvas
            ref={canvas}
            key="cover"
            exit={{ opacity: 0, scale: 1.04 }}
            transition={{ duration: reduce ? 0.01 : 0.45, ease: [0.22, 1, 0.36, 1] }}
            role="button"
            tabIndex={0}
            aria-label={data.kind === "welcome" ? "Scratch card, welcome gift. Press Enter to reveal." : `Scratch card for ${data.title}. Press Enter to reveal.`}
            className="absolute inset-0 size-full cursor-grab touch-none rounded-[22px] outline-none focus-visible:ring-4 focus-visible:ring-ring active:cursor-grabbing"
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              setTouched(true);
              void fetchAmount();
              last.current = null;
              const p = point(e);
              scratchTo(p.x, p.y);
            }}
            onPointerMove={(e) => { if (e.buttons || e.pointerType === "touch") { const p = point(e); scratchTo(p.x, p.y); } }}
            onPointerUp={() => { last.current = null; if (canvas.current && clearedShare(canvas.current) > 0.45) void finish(); }}
            onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setTouched(true); void finish(); } }}
          />
        )}
      </AnimatePresence>
      {!revealed && !touched && !reduce && (
        <span aria-hidden className="pf-scratch-shine pointer-events-none absolute inset-0 rounded-[22px]" />
      )}
      {burst && (
        <span aria-hidden className="pointer-events-none absolute inset-0">
          {Array.from({ length: 26 }, (_, i) => {
            const a = (i / 26) * Math.PI * 2 + (i % 3) * 0.3;
            const d = 70 + (i % 5) * 18;
            return (
              <motion.span
                key={i}
                className="absolute left-1/2 top-1/2 block rounded-[2px]"
                style={{ width: i % 2 ? 6 : 8, height: i % 2 ? 10 : 6, background: CONFETTI[i % CONFETTI.length] }}
                initial={{ x: -4, y: -4, opacity: 1, rotate: 0 }}
                animate={{ x: Math.cos(a) * d - 4, y: Math.sin(a) * d - 4 + 30, opacity: 0, rotate: (i % 2 ? 1 : -1) * 220 }}
                transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
                onAnimationComplete={i === 0 ? () => setBurst(false) : undefined}
              />
            );
          })}
        </span>
      )}
    </div>
  );
}

/** Share of the scratch layer already cleared, sampled on a coarse grid. */
function clearedShare(c: HTMLCanvasElement) {
  const ctx = c.getContext("2d");
  if (!ctx || !c.width || !c.height) return 0;
  const { data } = ctx.getImageData(0, 0, c.width, c.height);
  const step = Math.max(4, Math.round(c.width / 40));
  let clear = 0, all = 0;
  for (let y = 0; y < c.height; y += step) {
    for (let x = 0; x < c.width; x += step) {
      all++;
      if (data[(y * c.width + x) * 4 + 3] < 40) clear++;
    }
  }
  return all ? clear / all : 0;
}
