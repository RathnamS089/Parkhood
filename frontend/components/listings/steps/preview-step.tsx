"use client";
import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { AlertTriangle, ArrowLeft, Check, FileUp, MapPin, Sparkles, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/input";
import { Badge, Notice } from "@/components/ui/misc";
import { FACILITIES, MISSING_LABELS, detailsSchema, listingPhotoUrl } from "@shared/lib/listing";
import { getBrowserClient } from "@/lib/supabase/client";
import { formatINR } from "@/lib/utils";
import { VEHICLE_CLASS_LABELS, type VehicleClass } from "@shared/types/db";
import { useSaveStep, zodErrors } from "../use-save";
import type { WizardContext } from "../wizard";

interface Suggestions {
  source: "ai" | "rules";
  title: string;
  description: string;
  visible_features: string[];
  possible_obstacles: string[];
  narrow_entrance: boolean;
  missing_photos: string[];
  notes: string;
}

export function PreviewStep({ bundle, userId, supabaseUrl, missing, onMissing }: WizardContext) {
  const router = useRouter();
  const p = bundle.property;
  const { save, saving, errors, setErrors } = useSaveStep(p.id, onMissing);
  const [title, setTitle] = useState(p.title === "Untitled parking" ? "" : p.title);
  const [description, setDescription] = useState(p.description ?? "");
  const [sugg, setSugg] = useState<Suggestions | null>(null);
  const [asking, setAsking] = useState(false);
  const [docs, setDocs] = useState<{ path: string; name: string }[]>([]);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const docInput = useRef<HTMLInputElement>(null);

  const cover = bundle.images.find((i) => i.kind === "space") ?? bundle.images[0];
  const classes = [...new Set(bundle.spaces.filter((s) => s.is_active).flatMap((s) => s.supported_classes as VehicleClass[]))];
  const facilities = bundle.facilities ? (Object.keys(FACILITIES) as (keyof typeof FACILITIES)[]).filter((k) => bundle.facilities?.[k]) : [];
  const canSubmit = ["draft", "rejected"].includes(p.status);
  const dirty = title !== (p.title === "Untitled parking" ? "" : p.title) || description !== (p.description ?? "");

  async function ask() {
    setAsking(true);
    const res = await fetch(`/api/host/listings/${p.id}/assist`, { method: "POST" });
    const body = await res.json().catch(() => null);
    setAsking(false);
    if (!res.ok) return toast.error(body?.error?.message ?? "The assistant isn't available right now");
    setSugg(body.suggestions);
  }

  async function saveDetails() {
    const parsed = detailsSchema.safeParse({ title, description });
    if (!parsed.success) { setErrors(zodErrors(parsed.error.issues)); return false; }
    return save({ step: "details", data: parsed.data });
  }

  async function uploadDoc(files: FileList | null) {
    const file = files?.[0];
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) return toast.error("Keep documents under 10 MB");
    if (!/^(image\/(jpeg|png|webp)|application\/pdf)$/.test(file.type)) return toast.error("Use a PDF, JPG, PNG or WebP file");
    setUploading(true);
    const ext = file.type === "application/pdf" ? "pdf" : file.type.split("/")[1];
    const path = `${userId}/listing-${p.id}/${crypto.randomUUID()}.${ext}`;
    const { error } = await getBrowserClient().storage.from("verification").upload(path, file, { contentType: file.type });
    setUploading(false);
    if (docInput.current) docInput.current.value = "";
    if (error) return toast.error(error.message);
    setDocs((d) => [...d, { path, name: file.name }]);
  }

  async function submit() {
    if (dirty && !(await saveDetails())) return;
    setSubmitting(true);
    const res = await fetch(`/api/host/listings/${p.id}/submit`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ document_paths: docs.map((d) => d.path) }),
    });
    const body = await res.json().catch(() => null);
    setSubmitting(false);
    if (!res.ok) return toast.error(body?.error?.message ?? "Could not submit");
    toast.success("Sent for verification. We'll let you know when it's live.");
    router.refresh();
  }

  return (
    <div className="space-y-8">
      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <div className="space-y-4">
          <Field label="Title" htmlFor="title" error={errors.title}>
            <Input id="title" value={title} maxLength={100} onChange={(e) => setTitle(e.target.value)} placeholder="Covered driveway near Sindhoor Convention Hall" aria-invalid={!!errors.title} />
          </Field>
          <Field label="Description" htmlFor="description" error={errors.description} hint={`${description.length}/2000. Say what makes it easy: wide gate, lit at night, 2 min to the metro.`}>
            <textarea id="description" value={description} maxLength={2000} rows={5} onChange={(e) => setDescription(e.target.value)} aria-invalid={!!errors.description}
              className="w-full rounded-md border-2 border-input bg-card px-4 py-3 text-base transition-colors focus:border-foreground sm:text-sm aria-[invalid=true]:border-destructive" />
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={ask} loading={asking}><Sparkles /> Suggest title and description</Button>
            <Button type="button" onClick={saveDetails} loading={saving} disabled={!dirty}>Save</Button>
          </div>
          <AnimatePresence>
            {sugg && (
              <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 8 }}>
                <Card className="space-y-4 border-2 border-pop p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <Sparkles className="size-4 text-accent-text" />
                      <Badge tone={sugg.source === "ai" ? "success" : "neutral"}>{sugg.source === "ai" ? "AI suggestion" : "Written from your details (AI not set up)"}</Badge>
                    </div>
                    <Button variant="ghost" size="icon" aria-label="Dismiss suggestions" onClick={() => setSugg(null)}><X /></Button>
                  </div>
                  <div>
                    <p className="font-semibold">{sugg.title}</p>
                    <p className="mt-1 text-sm text-muted-foreground">{sugg.description}</p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Button size="sm" variant="accent" onClick={() => { setTitle(sugg.title); setDescription(sugg.description); }}>Use both</Button>
                      <Button size="sm" variant="ghost" onClick={() => setTitle(sugg.title)}>Title only</Button>
                      <Button size="sm" variant="ghost" onClick={() => setDescription(sugg.description)}>Description only</Button>
                    </div>
                  </div>
                  {sugg.visible_features.length > 0 && <List title="Seen in your photos" items={sugg.visible_features} Icon={Check} />}
                  {(sugg.possible_obstacles.length > 0 || sugg.narrow_entrance) && (
                    <List title="Might make parking harder" items={[...(sugg.narrow_entrance ? ["The entrance may be narrow for bigger cars. Check the gate width you entered."] : []), ...sugg.possible_obstacles]} Icon={AlertTriangle} />
                  )}
                  {sugg.missing_photos.length > 0 && <List title="Photos to add" items={sugg.missing_photos} Icon={FileUp} link="?step=3" />}
                  {sugg.notes && <p className="text-sm">{sugg.notes}</p>}
                  <p className="font-mono text-[11px] text-muted-foreground">Suggestions only. Edit anything before saving. Nothing here verifies sizes, safety or ownership.</p>
                </Card>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        <div>
          <p className="mb-2 font-mono text-xs text-muted-foreground">How drivers will see it</p>
          <Card className="pf-lift overflow-hidden">
            {cover ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={listingPhotoUrl(supabaseUrl, cover.storage_path)} alt="" className="aspect-[4/3] w-full object-cover" />
            ) : <div className="pf-halftone aspect-[4/3] bg-deep" />}
            <div className="space-y-2 p-4">
              <p className="font-display text-2xl font-extrabold leading-tight">{title || "Your title"}</p>
              <p className="flex items-center gap-1 text-sm text-muted-foreground"><MapPin className="size-3.5" /> {p.locality ?? "Locality"} · approximate area</p>
              <p className="font-display text-3xl font-black">{bundle.pricing ? formatINR(bundle.pricing.hourly_paise) : "₹–"}<span className="font-sans text-sm font-normal text-muted-foreground"> / hour</span></p>
              <div className="flex flex-wrap gap-1">
                {classes.map((c) => <Badge key={c}>{VEHICLE_CLASS_LABELS[c]}</Badge>)}
                {facilities.map((f) => <Badge key={f} tone="success">{FACILITIES[f]}</Badge>)}
              </div>
            </div>
          </Card>
        </div>
      </div>

      <section aria-labelledby="ready-title" className="space-y-4">
        <h3 id="ready-title" className="font-display text-3xl font-black">Ready to submit?</h3>
        {missing.length > 0 ? (
          <ul className="space-y-2">
            {missing.map((m) => (
              <li key={m}>
                <Link href={`?step=${MISSING_LABELS[m]?.step ?? 9}`} className="pf-lift flex items-center justify-between rounded-2xl bg-card p-3 text-sm">
                  <span className="flex items-center gap-2"><span className="size-2 rounded-full bg-destructive" /> {MISSING_LABELS[m]?.label ?? m}</span>
                  <span className="font-mono text-xs text-muted-foreground">Step {MISSING_LABELS[m]?.step}</span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <Notice title="Everything's filled in.">{canSubmit ? "Submit and our team will check your listing, usually within a day." : "This listing has already been submitted."}</Notice>
        )}
        {canSubmit && (
          <div className="space-y-3 rounded-[22px] border-2 border-dashed border-foreground/25 p-4">
            <p className="text-sm"><span className="font-semibold">Proof you can rent this space (optional, speeds up checks).</span> Property tax receipt, rental agreement or a society letter. Only our verification team can see it.</p>
            <input ref={docInput} type="file" accept="application/pdf,image/jpeg,image/png,image/webp" className="sr-only" id="doc-input" onChange={(e) => uploadDoc(e.target.files)} />
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" size="sm" variant="outline" onClick={() => docInput.current?.click()} loading={uploading} disabled={docs.length >= 5}><FileUp /> Attach a document</Button>
              {docs.map((d) => <Badge key={d.path}>{d.name}</Badge>)}
            </div>
          </div>
        )}
        <div className="flex items-center justify-between gap-3">
          <Button asChild variant="ghost"><Link href="?step=8"><ArrowLeft /> Back</Link></Button>
          {canSubmit && <Button variant="accent" size="lg" onClick={submit} loading={submitting} disabled={missing.filter((m) => !(dirty && (m === "title" || m === "description"))).length > 0}>Submit for verification</Button>}
        </div>
      </section>
    </div>
  );
}

function List({ title, items, Icon, link }: { title: string; items: string[]; Icon: React.ComponentType<{ className?: string }>; link?: string }) {
  return (
    <div>
      <p className="mb-1 text-sm font-semibold">{title}{link && <Link href={link} className="ml-2 font-normal underline">Add photos</Link>}</p>
      <ul className="space-y-1 text-sm text-muted-foreground">
        {items.map((t) => <li key={t} className="flex gap-2"><Icon className="mt-0.5 size-4 shrink-0" /> {t}</li>)}
      </ul>
    </div>
  );
}
