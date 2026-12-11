"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { Camera, Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/misc";
import { PHOTO_KINDS, listingPhotoUrl } from "@shared/lib/listing";
import { getBrowserClient } from "@/lib/supabase/client";
import type { Row } from "@backend/lib/listing-data";
import { cn } from "@/lib/utils";
import { compressImage } from "../image-utils";
import type { WizardContext } from "../wizard";
import Link from "next/link";
import { ArrowLeft, ArrowRight } from "lucide-react";

type Kind = keyof typeof PHOTO_KINDS;

export function PhotosStep({ bundle, userId, supabaseUrl, onMissing }: WizardContext) {
  const router = useRouter();
  const id = bundle.property.id;
  const [images, setImages] = useState<Row[]>(bundle.images);
  const [kind, setKind] = useState<Kind>("space");
  const [uploading, setUploading] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  const has = (k: Kind) => images.some((i) => i.kind === k);

  async function refreshMissing() {
    const res = await fetch(`/api/host/listings/${id}`);
    if (res.ok) onMissing((await res.json()).missing ?? []);
  }

  async function upload(files: FileList | null) {
    if (!files?.length) return;
    const list = Array.from(files).slice(0, 12 - images.length);
    setUploading(list.length);
    const sb = getBrowserClient();
    for (const file of list) {
      try {
        const blob = await compressImage(file);
        const path = `${userId}/${id}/${crypto.randomUUID()}.jpg`;
        const up = await sb.storage.from("listing-photos").upload(path, blob, { contentType: "image/jpeg", upsert: false });
        if (up.error) throw new Error(up.error.message);
        const res = await fetch(`/api/host/listings/${id}/photos`, {
          method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ storage_path: path, kind }),
        });
        const body = await res.json().catch(() => null);
        if (!res.ok) {
          await sb.storage.from("listing-photos").remove([path]);
          throw new Error(body?.error?.message ?? "Could not save photo");
        }
        setImages((x) => [...x, body.image]);
      } catch (e) {
        toast.error((e as Error).message);
      } finally {
        setUploading((n) => n - 1);
      }
    }
    if (input.current) input.current.value = "";
    await refreshMissing();
    router.refresh();
  }

  async function remove(img: Row) {
    const res = await fetch(`/api/host/listings/${id}/photos/${img.id}`, { method: "DELETE" });
    if (!res.ok) return toast.error("Could not remove photo");
    setImages((x) => x.filter((i) => i.id !== img.id));
    await refreshMissing();
  }

  return (
    <div className="space-y-5">
      <Notice title="Good photos get booked faster">
        Take them in daylight. Show the whole space, the gate from the street, and the way in. Avoid faces, number plates and your house number. We strip location data from photos when you upload.
      </Notice>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {(Object.keys(PHOTO_KINDS) as Kind[]).map((k) => (
          <button key={k} type="button" onClick={() => setKind(k)} aria-pressed={kind === k}
            className={cn("pf-lift rounded-2xl border-2 p-3 text-left text-sm", kind === k ? "border-foreground bg-card" : "border-foreground/15")}>
            <span className="block font-semibold">{PHOTO_KINDS[k]}</span>
            <span className={cn("font-mono text-[11px]", has(k) ? "text-accent-text" : "text-muted-foreground")}>
              {has(k) ? `${images.filter((i) => i.kind === k).length} added` : k === "space" || k === "entrance" ? "Required" : "Optional"}
            </span>
          </button>
        ))}
      </div>
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp,image/heic" multiple capture="environment" className="sr-only" id="photo-input" onChange={(e) => upload(e.target.files)} />
      <Button type="button" variant="accent" onClick={() => input.current?.click()} disabled={uploading > 0 || images.length >= 12}>
        {uploading > 0 ? <Loader2 className="animate-spin" /> : <Camera />}
        {uploading > 0 ? `Uploading ${uploading}…` : `Add ${PHOTO_KINDS[kind].toLowerCase()} photos`}
      </Button>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <AnimatePresence>
          {images.map((img) => (
            <motion.li key={img.id} layout initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.9 }} className="group relative overflow-hidden rounded-2xl bg-muted">
              {/* eslint-disable-next-line @next/next/no-img-element -- Supabase public URLs, already resized */}
              <img src={listingPhotoUrl(supabaseUrl, img.storage_path)} alt={`${PHOTO_KINDS[img.kind as Kind]} photo`} className="aspect-[4/3] w-full object-cover" />
              <span className="absolute left-2 top-2 rounded-full bg-night/80 px-2 py-0.5 font-mono text-[11px] text-paper">{PHOTO_KINDS[img.kind as Kind]}</span>
              <Button type="button" size="icon" variant="ghost" aria-label="Remove photo" onClick={() => remove(img)}
                className="absolute right-2 top-2 bg-paper/90 text-ink opacity-90 hover:bg-paper"><Trash2 /></Button>
            </motion.li>
          ))}
        </AnimatePresence>
      </ul>
      <div className="sticky bottom-20 z-10 mt-8 flex items-center justify-between gap-3 rounded-full bg-background/90 p-2 backdrop-blur md:bottom-4">
        <Button asChild variant="ghost"><Link href="?step=2"><ArrowLeft /> Back</Link></Button>
        <Button asChild variant="accent"><Link href="?step=4">Continue <ArrowRight /></Link></Button>
      </div>
    </div>
  );
}
