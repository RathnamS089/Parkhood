"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Archive, ArrowLeft, ArrowRight, CalendarDays, Camera, CarFront, Check, ChevronDown, CircleParking, Crosshair, ImagePlus, MapPin, Navigation, Pencil, Plus, ShieldCheck, Smartphone, Sparkles, Trash2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useForm, useWatch } from "react-hook-form";
import { z } from "zod";
import {
  atLocal, availableWindows, blankListing, dateOffset, durationLabel, facilities, formatDate, hoursSummary,
  formatTime, localDate, money, overlaps, photoCategories, reserved, validateAvailability, vehicles,
  type Availability, type Listing, type ListingInput, type Photo, type Workspace,
} from "@shared/owner/domain";
import { googleMapsDirectionsUrl, googleMapsPinUrl } from "@shared/lib/directions";
import { availabilityService, isMock, parkingService, photoService } from "@/host/services";
import type { Run } from "./dashboard";
import { PinMap } from "./pin-map";
import { Badge, Button, ButtonLink, EmptyState, Field, IconButton, InlineMessage, ListingBadge, PageTitle, PhotoView, SectionTitle, Toggle, VerificationBadge } from "./ui";

export function ParkingIndex({ data }: { data: Workspace }) {
  const [showArchived, setShowArchived] = useState(false);
  const listings = data.listings.filter(item => (item.status === "archived") === showArchived);
  return <>
    <PageTitle title="My parking"><ButtonLink href="/host/parking/new"><Plus size={17} /> Add parking</ButtonLink></PageTitle>
    <div className="segmented" aria-label="Listing filter">
      <button aria-pressed={!showArchived} className={!showArchived ? "selected" : ""} onClick={() => setShowArchived(false)}>Listings</button>
      <button aria-pressed={showArchived} className={showArchived ? "selected" : ""} onClick={() => setShowArchived(true)}>Archived</button>
    </div>
    {listings.length ? <div className="listing-grid">{listings.map(listing => {
      const all = data.bookings.filter(booking => booking.listingId === listing.id);
      const occupancy = all.filter(booking => booking.status === "active").length;
      const path = "/host/parking/" + listing.id;
      return <article className="card listing-card" key={listing.id}>
        <Link href={path} className={"listing-image-link" + (listing.status === "live" && !listing.availability.vacation ? "" : " is-paused")}><PhotoView photo={listing.photos[0]} alt={listing.title || "Parking space"} /><ListingBadge listing={listing} /></Link>
        <div className="listing-card-body">
          <div className="listing-title"><Link href={path}>{listing.title || "Untitled parking space"}</Link><strong>{money(listing.hourlyPaise)}<small> / hr</small></strong></div>
          <p className="location-line"><MapPin size={15} /> {listing.area || listing.address || "Location pending"}</p>
          <div className="listing-facts"><span><CalendarDays size={16} /> {all.length} bookings</span><span><CarFront size={16} /> {occupancy}/{listing.capacity} occupied</span></div>
          <footer>{listing.verification === "approved" ? <span /> : <VerificationBadge value={listing.verification} />}<Link className="text-link" href={listing.status === "draft" ? path + "/edit" : path}>{listing.status === "draft" ? "Continue draft" : "Manage"} <ArrowRight size={15} /></Link></footer>
        </div>
      </article>;
    })}</div> : <div className="card"><EmptyState title={showArchived ? "No archived spaces" : "No parking spaces yet"} icon={<CircleParking size={22} />}>
      {!showArchived && <ButtonLink href="/host/parking/new"><Plus size={16} /> Add your first space</ButtonLink>}
    </EmptyState></div>}
  </>;
}

export function ListingDetails({ data, listing, run, busy }: { data: Workspace; listing: Listing; run: Run; busy: boolean }) {
  const [preview, setPreview] = useState(false);
  const reviews = data.bookings.filter(booking => booking.linked && booking.listingId === listing.id && booking.review)
    .sort((a, b) => (b.review!.at).localeCompare(a.review!.at));
  const pinned = listing.latitude !== null && listing.longitude !== null;
  const [archive, setArchive] = useState(false);
  const path = "/host/parking/" + listing.id;
  const editable = listing.status !== "archived";
  const switchable = listing.verification === "approved" && ["live", "paused"].includes(listing.status) && !listing.availability.vacation;
  const accepting = listing.status === "live" && !listing.availability.vacation;
  return <>
    <PageTitle title={preview ? "Public listing preview" : listing.title || "Untitled parking space"} subtitle={preview ? listing.title : listing.area} back={{ href: "/host/parking", label: "My parking" }}>
      <button type="button" className="text-link" onClick={() => setPreview(!preview)}>{preview ? "Back to management" : "Preview as a driver"}</button>
      {editable && !preview && <ButtonLink href={path + "/edit"}><Pencil size={16} /> {listing.status === "draft" ? "Continue draft" : "Edit listing"}</ButtonLink>}
    </PageTitle>
    {preview && (listing.status !== "live" || listing.verification !== "approved" || listing.availability.vacation) && <InlineMessage>This listing is currently unavailable for new driver bookings.</InlineMessage>}
    <div className="detail-grid">
      <section className="card detail-card listing-detail">
        <PhotoView className="listing-hero" photo={listing.photos[0]} alt={listing.title} />
        {listing.photos.length > 1 && <div className="photo-strip">{listing.photos.slice(1).map(photo => <PhotoView key={photo.id} photo={photo} alt={photo.category} />)}</div>}
        {editable && !preview && <Link className="text-link" href={path + "/edit?step=3"}><Camera size={15} /> Manage photos</Link>}
        <SectionTitle title="About this space" /><p className="body-copy">{listing.description || "Description pending."}</p>
        <div className="tag-list">{listing.facilities.map(item => <Badge key={item}>{item}</Badge>)}</div>
        <dl className="definition-grid">
          <div><dt>Physical bays</dt><dd>{listing.capacity}</dd></div><div><dt>Bay dimensions</dt><dd>{listing.length} m × {listing.width} m</dd></div>
          <div><dt>Height clearance</dt><dd>{listing.clearance} m</dd></div><div><dt>Entrance width</dt><dd>{listing.entranceWidth} m</dd></div>
          <div><dt>Supported vehicles</dt><dd>{listing.vehicles.join(", ") || "Pending"}</dd></div><div><dt>Property type</dt><dd>{listing.propertyType || "Pending"}</dd></div>
          <div><dt>Location</dt><dd>{(preview ? listing.area : listing.address) || "Pending"}</dd></div>
          <div><dt>Access</dt><dd>{listing.access === "self_service" ? "Self-service" : "Owner-assisted"}</dd></div>
          {!preview && <><div><dt>Entrance location</dt><dd>{listing.entranceLocation || "Pending"}</dd></div><div><dt>Entry instructions</dt><dd>{listing.entryInstructions || "Pending"}</dd></div><div><dt>Gate instructions</dt><dd>{listing.gateInstructions || "None"}</dd></div></>}
          <div><dt>Restrictions</dt><dd>{listing.restrictions || "None"}</dd></div><div><dt>Booking length</dt><dd>{durationLabel(listing.minMinutes)} to {durationLabel(listing.maxMinutes)}</dd></div>
          <div><dt>Open hours</dt><dd>{hoursSummary(listing.availability.week)}</dd></div>
        </dl>
        {pinned && <div className="button-row">
          {/* Google Maps by URL: no API key. The owner checks the pin; drivers get the same directions once booked. */}
          <Button asChild variant="secondary"><a href={googleMapsDirectionsUrl({ lat: listing.latitude!, lng: listing.longitude! })} target="_blank" rel="noreferrer"><Navigation size={16} /> Directions in Google Maps</a></Button>
          <a className="text-link" href={googleMapsPinUrl({ lat: listing.latitude!, lng: listing.longitude! })} target="_blank" rel="noreferrer"><MapPin size={14} /> Check the pin</a>
        </div>}
        {reviews.length > 0 && <><SectionTitle title="Reviews from drivers" />
          {reviews.map(booking => <div className="link-review" key={booking.id}><strong>{booking.customer.name.split(" ")[0]} · {formatDate(booking.review!.at)}</strong>
            <span className="stars" aria-label={booking.review!.parkingRating + " out of 5 stars"}>{"★".repeat(booking.review!.parkingRating)}{"☆".repeat(5 - booking.review!.parkingRating)}</span>
            {booking.review!.comment && <p className="body-copy">{booking.review!.comment}</p>}</div>)}</>}
      </section>
      <aside className="card detail-card action-card">
        <SectionTitle title={preview ? "Pricing" : "Status and pricing"} />
        {!preview && (switchable ? <div className="form-switch-line"><div><strong>Accepting bookings</strong><small>{accepting ? "Drivers can book this space." : "New bookings are paused. Confirmed bookings still go ahead."}</small></div>
          <Toggle title={"Accept bookings for " + listing.title} checked={accepting} disabled={busy} change={checked => void run(() => parkingService.status(listing.id, checked ? "live" : "paused"),
            checked ? "Accepting bookings again." : "Paused. Confirmed bookings still go ahead.")} /></div>
          : <div className="tag-list"><ListingBadge listing={listing} />{listing.verification !== "approved" && <VerificationBadge value={listing.verification} />}</div>)}
        {isMock && data.link && !preview && <InlineMessage>{data.link.state !== "connected"
          ? <><Smartphone size={16} /> Drivers&rsquo; bookings can&rsquo;t reach this workspace right now. They&rsquo;ll show up once the connection is back.</>
          : data.link.visible[listing.id]
            ? <><Smartphone size={16} /> Drivers can find and book this space now. Changes here reach them within seconds.</>
            : <><Smartphone size={16} /> Drivers can&rsquo;t see this space until it is approved and accepting bookings.</>}</InlineMessage>}
        <dl className="definition-grid"><div><dt>Hourly rate</dt><dd>{money(listing.hourlyPaise)}</dd></div>
          {listing.dailyPaise !== null && <div><dt>Daily rate</dt><dd>{money(listing.dailyPaise)}</dd></div>}
          {listing.monthlyPaise !== null && <div><dt>Monthly rate</dt><dd>{money(listing.monthlyPaise)}</dd></div>}
        </dl>
        {editable && !preview && <>
          <Link className="text-link" href={path + "/edit?step=5"}><Pencil size={14} /> Change pricing</Link>
          <ButtonLink href={path + "/availability"} variant="secondary"><CalendarDays size={16} /> Manage availability</ButtonLink>
          {archive ? <><InlineMessage type="warning">Archiving removes the listing from your active spaces. Confirmed bookings must be completed first.</InlineMessage>
            <Button variant="danger" disabled={busy} onClick={() => void run(() => parkingService.status(listing.id, "archived"), "Listing archived.")}>Confirm archive</Button>
            <Button variant="ghost" onClick={() => setArchive(false)}>Keep listing</Button></>
            : <Button variant="ghost" onClick={() => setArchive(true)}><Archive size={15} /> Archive listing</Button>}
        </>}
      </aside>
    </div>
  </>;
}

const steps = [
  ["Location", "Where will drivers park?"], ["Parking details", "Describe your parking space"],
  ["Photographs", "Show drivers what to expect"], ["Facilities", "Select the facilities available"],
  ["Pricing", "Set your rates and booking limits"], ["Availability", "Choose when drivers can book"],
  ["Access instructions", "Explain how drivers enter"], ["Review", "Review your listing"],
] as const;

const required = (label: string, max = 250) => z.string().trim().min(1, "Enter " + label + ".").max(max);
// The same limits as the shared backend (the listing tables in Supabase).
const measurement = (label: string, min: number, max: number) => z.number().min(min, label + " must be between " + min + " m and " + max + " m.").max(max, label + " must be between " + min + " m and " + max + " m.");
const whole = (min: number, max: number) => z.number().int().min(min).max(max);
const rupees = (paise: number) => "₹" + (paise / 100).toLocaleString("en-IN");
const price = (min: number, max: number) => z.number().int().min(min, "Enter at least " + rupees(min) + ".").max(max, "Enter at most " + rupees(max) + ".");
const stepSchemas = [
  z.object({ address: required("the property address"), area: required("the locality", 80), entranceLocation: required("the entrance location", 200), propertyType: required("the property type"), latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180) }),
  z.object({ title: required("a listing title", 90), description: required("a description", 1800), capacity: whole(1, 50), length: measurement("Bay length", 1.5, 15), width: measurement("Bay width", 0.8, 6), clearance: measurement("Height clearance", 1, 6), entranceWidth: measurement("Entrance width", 0.8, 10), vehicles: z.array(z.string()).min(1, "Select at least one vehicle type.") }),
  z.object({ photos: z.array(z.object({ category: z.string() })).refine(photos => photos.some(photo => photo.category === "Parking space"), "Upload a parking space photograph.") }),
  z.object({ facilities: z.array(z.string()) }),
  z.object({ hourlyPaise: price(500, 100_000), dailyPaise: price(1000, 500_000).nullable(), monthlyPaise: price(10_000, 5_000_000).nullable(), minMinutes: whole(30, 43200), maxMinutes: whole(60, 43200), availability: z.object({ bufferMinutes: whole(0, 240) }) }).refine(value => value.maxMinutes >= value.minMinutes, "Maximum duration must be at least the minimum duration."),
  undefined,
  z.object({ entryInstructions: required("entry instructions", 1200), gateInstructions: z.string().max(200, "Keep the gate instructions to 200 characters."), restrictions: z.string().max(1000, "Keep the restrictions to 1,000 characters."), access: z.enum(["self_service", "owner_assisted"]) }),
  z.object({ permission: z.literal(true, "Confirm that you have permission to list this parking space.") }),
];

function checkStep(step: number, input: ListingInput) {
  const result = stepSchemas[step]?.safeParse(input);
  if (result && !result.success) {
    const issue = result.error.issues[0];
    const field = issue.path.join(" ").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().replace("paise", "price");
    const message = issue.message.startsWith("Invalid input") ? "Enter a valid " + field + "." : issue.message;
    throw new Error(issue.code === "custom" || !field ? message : field.charAt(0).toUpperCase() + field.slice(1) + " · " + message);
  }
  if (step === 5) validateAvailability(input.availability);
}

export function ListingWizard({ data, listing, run, busy }: { data: Workspace; listing?: Listing; run: Run; busy: boolean }) {
  const params = useSearchParams();
  const router = useRouter();
  const [step, setStep] = useState(() => Math.max(0, Math.min(7, (Number(params.get("step")) || 1) - 1)));
  const [error, setError] = useState("");
  const [localBusy, setLocalBusy] = useState(false);
  const [suggestion, setSuggestion] = useState<Awaited<ReturnType<typeof parkingService.suggest>>>();
  const [uploadProgress, setUploadProgress] = useState(0);
  const [mapFailed, setMapFailed] = useState(false);
  const { register, control, setValue, getValues } = useForm<ListingInput>({ defaultValues: listing ?? blankListing(data.owner) });
  useWatch({ control });
  const values = getValues();
  const isDraft = !listing || listing.status === "draft" || listing.verification === "rejected";
  const path = listing ? "/host/parking/" + listing.id : "/host/parking";
  const disable = localBusy || busy;

  function advance(target: number) {
    setError("");
    try {
      if (isDraft && target > step) for (let index = 0; index < target; index++) checkStep(index, values);
      setStep(target);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (issue) { setError((issue as Error).message); }
  }

  async function save(intent: "draft" | "submit" | "edit") {
    setError("");
    if (intent !== "draft") {
      for (let index = 0; index < steps.length; index++) {
        try { checkStep(index, getValues()); } catch (issue) { setStep(index); setError((issue as Error).message); return; }
      }
    }
    let saved: Listing | undefined;
    const ok = await run(async () => { saved = await parkingService.save(getValues(), intent, listing?.id); },
      intent === "draft" ? "Draft saved." : intent === "submit" ? "Listing submitted for review." : "Listing updated.");
    if (ok && saved) router.push("/host/parking/" + saved.id);
  }

  async function upload(files: FileList | null, category: Photo["category"]) {
    if (!files?.length) return;
    const current = getValues("photos");
    const keep = category === "Additional" ? current : current.filter(photo => photo.category !== category);
    const incoming = Array.from(files);
    if (keep.length + incoming.length > 7) { setError("Use up to seven photographs."); return; }
    setError(""); setLocalBusy(true);
    try {
      const uploaded = [];
      for (const file of incoming) uploaded.push(await photoService.upload(file, category, setUploadProgress));
      setValue("photos", [...keep, ...uploaded]);
    } catch (issue) { setError((issue as Error).message); }
    finally { setUploadProgress(0); setLocalBusy(false); }
  }

  function setPin({ lat, lng }: { lat: number; lng: number }) {
    setValue("latitude", lat);
    setValue("longitude", lng);
  }

  function locate() {
    setError("");
    if (!navigator.geolocation) { setError("This browser does not provide a location."); return; }
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      setPin({ lat: Math.round(coords.latitude * 1e6) / 1e6, lng: Math.round(coords.longitude * 1e6) / 1e6 });
    }, () => setError("Your location couldn’t be found. Place the pin on the map instead."), { timeout: 10000 });
  }

  const updateList = (key: "vehicles" | "facilities", item: string, checked: boolean) => setValue(key, checked ? [...values[key], item] : values[key].filter(value => value !== item));
  const number = (key: "capacity" | "length" | "width" | "clearance" | "entranceWidth" | "minMinutes" | "maxMinutes", label: string, step = 1) =>
    <Field label={label}><input type="number" step={step} min={0} {...register(key, { valueAsNumber: true })} /></Field>;

  const hours = (key: "minMinutes" | "maxMinutes", label: string) => <Field label={label}><input type="number" min="0.5" step="0.5" inputMode="decimal"
    value={Number.isFinite(values[key]) ? values[key] / 60 : ""} onChange={event => setValue(key, Math.round(Number(event.target.value) * 60))} /></Field>;

  const amount = (key: "hourlyPaise" | "dailyPaise" | "monthlyPaise", label: string) => <Field label={label}><input type="number" min="0" step="1" inputMode="numeric"
    value={values[key] === null ? "" : values[key] / 100}
    onChange={event => setValue(key, event.target.value === "" ? (key === "hourlyPaise" ? 0 : null) : Math.round(Number(event.target.value) * 100))} /></Field>;

  const pin = values.latitude !== null && values.longitude !== null && Math.abs(values.latitude) <= 90 && Math.abs(values.longitude) <= 180;

  return <>
    <PageTitle title={listing ? (isDraft ? "Complete listing" : "Edit parking") : "Add parking"} subtitle={listing?.title || "Set up a parking space for your property."} back={{ href: path, label: listing ? "Listing details" : "My parking" }} />
    <div className="wizard-layout">
      <nav className="card wizard-steps" aria-label="Listing steps">{steps.map(([label], index) => <button key={label} className={index === step ? "current" : ""} aria-current={index === step ? "step" : undefined} onClick={() => advance(index)} disabled={disable}>
        <span>{index < step ? <Check size={14} /> : index + 1}</span>{label}
      </button>)}</nav>
      <form className="card form-card wizard-card" onSubmit={event => { event.preventDefault(); if (step < 7) advance(step + 1); else void save(isDraft ? "submit" : "edit"); }} noValidate>
        <div className="wizard-heading"><span>Step {step + 1} of {steps.length}</span><h2>{steps[step][1]}</h2><progress className="wizard-progress" value={step + 1} max={8} /></div>
        {error && <InlineMessage type="error">{error}</InlineMessage>}
        {step === 0 && <>
          <Field label="Property address" help="Drivers see only the locality until they book."><input placeholder="House number and street" {...register("address")} /></Field>
          <div className="form-grid"><Field label="Locality"><input placeholder="Example: JP Nagar 6th Phase, Bengaluru" {...register("area")} /></Field>
            <Field label="Property type"><select {...register("propertyType")}><option value="">Select property type</option><option>Independent house</option><option>Apartment</option><option>Gated community</option><option>Commercial property</option><option>Other</option></select></Field></div>
          <Field label="Entrance location"><input placeholder="Example: Black gate off 12th Main Road" {...register("entranceLocation")} /></Field>
          <div className="pin-field">
            <div className="pin-field-head"><div><strong>Entrance pin</strong><small>Click the map where drivers turn in, or drag the pin.</small></div>
              <Button variant="secondary" onClick={locate}><Crosshair size={16} /> Use my location</Button></div>
            <PinMap point={pin ? { lat: values.latitude!, lng: values.longitude! } : null} onPick={setPin} onError={() => setMapFailed(true)} />
            <details className="settings-details coordinates-details" open={mapFailed || undefined}>
              <summary>Enter coordinates{pin && <span>{values.latitude!.toFixed(5)}, {values.longitude!.toFixed(5)}</span>}<ChevronDown size={16} className="summary-chevron" /></summary>
              <div className="form-grid">{(["latitude", "longitude"] as const).map(key => <Field label={key === "latitude" ? "Map pin latitude" : "Map pin longitude"} key={key}>
                <input type="number" step="any" value={values[key] ?? ""} onChange={event => setValue(key, event.target.value === "" ? null : Number(event.target.value))} /></Field>)}</div>
            </details>
          </div>
        </>}
        {step === 1 && <>
          <Field label="Parking title"><input placeholder="Example: Indiranagar Driveway" {...register("title")} /></Field>
          <Field label="Description"><textarea rows={4} placeholder="Describe the space and any details drivers should know." {...register("description")} /></Field>
          <div className="form-grid">{number("capacity", "Number of physical bays")}{number("length", "Bay length (m)", 0.01)}{number("width", "Bay width (m)", 0.01)}{number("clearance", "Height clearance (m)", 0.01)}{number("entranceWidth", "Entrance width (m)", 0.01)}</div>
          <ChoiceGroup label="Supported vehicles" values={vehicles} selected={values.vehicles} change={(item, checked) => updateList("vehicles", item, checked)} />
        </>}
        {step === 2 && <>
          <div className="photo-inputs">{photoCategories.map(category => <label className="photo-input" key={category}><ImagePlus size={20} /><strong>{category}</strong><small>{category === "Parking space" ? "Required" : "Optional"}</small>
            <input type="file" aria-label={category + " photograph"} accept="image/*" multiple={category === "Additional"} disabled={disable} onChange={event => {
              const selected = event.currentTarget.files;
              void upload(selected, category);
              event.currentTarget.value = "";
            }} /></label>)}</div>
          {uploadProgress > 0 && <div className="upload-progress"><span>Processing photograph · {uploadProgress}%</span><progress aria-label="Photograph upload progress" max={100} value={uploadProgress} /></div>}
          {values.photos.length > 0 && <div className="uploaded-grid">{values.photos.map(photo => <div key={photo.id}><PhotoView photo={photo} alt={photo.category} /><span>{photo.category}</span><IconButton label={"Remove " + photo.category + " photograph"} onClick={() => setValue("photos", getValues("photos").filter(item => item.id !== photo.id))}><Trash2 size={16} /></IconButton></div>)}</div>}
          {values.photos.length > 0 && <Button variant="secondary" disabled={disable} onClick={async () => {
            setError(""); setLocalBusy(true);
            try { setSuggestion(await parkingService.suggest(values.photos)); }
            catch (issue) { setError((issue as Error).message); }
            finally { setLocalBusy(false); }
          }}><Sparkles size={17} /> {isMock ? "Preview demo suggestions" : "Suggest listing details"}</Button>}
          {suggestion && <div className="suggestion-box"><h3>{isMock ? "Sample assistant suggestion" : suggestion.title}</h3><p>{suggestion.description}</p>
            {suggestion.facilities.length > 0 && <p>Visible facilities · {suggestion.facilities.join(", ")}</p>}
            {suggestion.obstacles.length > 0 && <p>Potential obstacles · {suggestion.obstacles.join(", ")}</p>}
            {suggestion.missingPhotos.length > 0 && <p>Missing photos · {suggestion.missingPhotos.join(", ")}</p>}
            <p>Confirm the measurements and supported vehicles yourself.</p>
            <Button variant="secondary" onClick={() => {
              setValue("title", suggestion.title); setValue("description", suggestion.description);
              setValue("facilities", [...new Set([...values.facilities, ...suggestion.facilities.filter(item => facilities.some(facility => facility === item))])]);
              setSuggestion(undefined);
            }}>Apply suggestion</Button></div>}
        </>}
        {step === 3 && <ChoiceGroup label="Facilities" values={facilities} selected={values.facilities} change={(item, checked) => updateList("facilities", item, checked)} />}
        {step === 4 && <div className="form-grid">{amount("hourlyPaise", "Hourly price (₹)")}{amount("dailyPaise", "Daily price (₹, optional)")}{amount("monthlyPaise", "Monthly price (₹, optional)")}
          {hours("minMinutes", "Shortest booking (hours)")}{hours("maxMinutes", "Longest booking (hours)")}
        </div>}
        {step === 5 && <AvailabilityFields value={values.availability} onChange={value => setValue("availability", value)} />}
        {step === 6 && <>
          <Field label="Access type"><select {...register("access")}><option value="self_service">Self-service parking</option><option value="owner_assisted">Owner-assisted parking</option></select></Field>
          <Field label="Entry instructions"><textarea {...register("entryInstructions")} rows={3} /></Field><Field label="Gate instructions"><textarea {...register("gateInstructions")} rows={3} /></Field>
          <Field label="Parking restrictions"><textarea {...register("restrictions")} rows={3} /></Field>
          <label className="check-line"><input type="checkbox" {...register("autoApprove")} /> Automatically approve eligible requests</label>
        </>}
        {step === 7 && <>
          <ListingReview listing={values} />
          <label className="check-line"><input type="checkbox" {...register("permission")} /> I own this space or have permission to list it. I confirm the dimensions and supported vehicles.</label>
          {isDraft && <InlineMessage>Your listing will stay in review until ParkFee approves it.</InlineMessage>}
        </>}
        <footer className="wizard-actions">
          {step > 0 ? <Button variant="ghost" disabled={disable} onClick={() => advance(step - 1)}><ArrowLeft size={15} /> Back</Button> : <span />}
          <div>{isDraft && <Button disabled={disable} variant="secondary" onClick={() => void save("draft")}>Save draft</Button>}
            {!isDraft && <Button disabled={disable} onClick={() => void save("edit")}>Save changes</Button>}
            {(isDraft || step < 7) && <Button disabled={disable} variant={isDraft ? "primary" : "secondary"} type="submit">{step === 7 ? "Submit for review" : "Continue"} <ArrowRight size={16} /></Button>}
          </div>
        </footer>
      </form>
    </div>
  </>;
}

function ChoiceGroup({ label, values, selected, change }: { label: string; values: readonly string[]; selected: string[]; change: (item: string, checked: boolean) => void }) {
  return <fieldset className="choice-field"><legend>{label}</legend><div className="choice-grid">{values.map(item => <label className="check-line choice-item" key={item}><input type="checkbox" checked={selected.includes(item)} onChange={event => change(item, event.target.checked)} /> {item}</label>)}</div></fieldset>;
}

function ListingReview({ listing }: { listing: ListingInput }) {
  const days = listing.availability.week.filter(day => day.enabled).map(day => day.day + " " + day.opens + "–" + day.closes + (day.overnight ? " (+1 day)" : ""));
  const content: [string, ReactNode][] = [
    ["Location", [listing.address, listing.area, listing.propertyType, listing.entranceLocation, listing.latitude !== null && listing.longitude !== null ? listing.latitude + ", " + listing.longitude : ""].filter(Boolean).join(" · ")],
    ["Parking details", [listing.description, listing.capacity + " bays", listing.length + " × " + listing.width + " m", "Clearance " + listing.clearance + " m", "Entrance " + listing.entranceWidth + " m", listing.vehicles.join(", ")].filter(Boolean).join(" · ")],
    ["Facilities", listing.facilities.join(", ")], ["Pricing", [money(listing.hourlyPaise) + "/hr", listing.dailyPaise ? money(listing.dailyPaise) + "/day" : "", listing.monthlyPaise ? money(listing.monthlyPaise) + "/month" : "", durationLabel(listing.minMinutes) + " to " + durationLabel(listing.maxMinutes)].filter(Boolean).join(" · ")],
    ["Availability", [days.join(", "), listing.availability.blocks.length + " blocked periods", listing.availability.bufferMinutes + " min between bookings", listing.availability.noticeMinutes + " min notice", listing.availability.vacation ? "Vacation mode on" : ""].filter(Boolean).join(" · ")],
    ["Access", [listing.access === "self_service" ? "Self-service" : "Owner-assisted", listing.entryInstructions, listing.gateInstructions, listing.restrictions, listing.autoApprove ? "Automatic approval" : "Manual approval"].filter(Boolean).join(" · ")],
  ];
  return <div className="listing-review"><h3>{listing.title || "Untitled parking space"}</h3><div className="photo-strip">{listing.photos.map(photo => <PhotoView key={photo.id} photo={photo} alt={photo.category} />)}</div>
    <dl className="definition-grid">{content.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value || "None selected"}</dd></div>)}</dl></div>;
}

export function AvailabilityFields({ value, onChange, compact = false }: { value: Availability; onChange: (value: Availability) => void; compact?: boolean }) {
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [fullDay, setFullDay] = useState(false);
  const [error, setError] = useState("");
  return <div className="availability-fields">
    <div className="form-switch-line"><div><strong>Vacation mode</strong><small>Pause new bookings while you are away. Confirmed bookings stay in place.</small></div>
      <Toggle title="Vacation mode" checked={value.vacation} change={vacation => onChange({ ...value, vacation })} /></div>
    <fieldset className="choice-field"><legend>Recurring weekly schedule</legend>
      <div className="week-times">{value.week.map((day, index) => {
        function update(change: Partial<(typeof value.week)[number]>) {
          onChange({ ...value, week: value.week.map((item, current) => index === current ? { ...item, ...change } : item) });
        }
        return <div className="week-time" key={day.day}>
          <label className="check-line"><input type="checkbox" checked={day.enabled} onChange={event => update({ enabled: event.target.checked })} /> {day.day}</label>
          <input aria-label={day.day + " opens"} type="time" disabled={!day.enabled} value={day.opens} onChange={event => update({ opens: event.target.value })} />
          <span>–</span><input aria-label={day.day + " closes"} type="time" disabled={!day.enabled} value={day.closes} onChange={event => update({ closes: event.target.value })} />
          <label className="check-line"><input type="checkbox" checked={day.overnight} disabled={!day.enabled} onChange={event => update({ overnight: event.target.checked })} /> Overnight</label>
        </div>;
      })}</div>
    </fieldset>
    <div className="form-grid"><Field label="Booking buffer (minutes)"><input type="number" min="0" max="10080" value={value.bufferMinutes} onChange={event => onChange({ ...value, bufferMinutes: Number(event.target.value) })} /></Field>
      <Field label="Minimum notice (minutes)"><input type="number" min="0" max="10080" value={value.noticeMinutes} onChange={event => onChange({ ...value, noticeMinutes: Number(event.target.value) })} /></Field></div>
    {!compact && <fieldset className="choice-field"><legend>Blocked dates and times</legend>
      <label className="check-line"><input type="checkbox" checked={fullDay} onChange={event => { setFullDay(event.target.checked); setStart(""); setEnd(""); }} /> Block a whole date</label>
      <div className="form-grid">
        <Field label={fullDay ? "Date to block" : "Block starts (IST)"}><input type={fullDay ? "date" : "datetime-local"} value={start} onChange={event => setStart(event.target.value)} /></Field>
        {!fullDay && <Field label="Block ends (IST)"><input type="datetime-local" value={end} onChange={event => setEnd(event.target.value)} /></Field>}
      </div>
      <Button variant="secondary" onClick={() => {
        setError("");
        if (!start || (!fullDay && (!end || start >= end))) { setError("Choose a blocked date or a period with an end after the start."); return; }
        const startsAt = fullDay ? atLocal(start) : atLocal(start.slice(0, 10), start.slice(11, 16));
        const endsAt = fullDay ? atLocal(dateOffset(start, 1)) : atLocal(end.slice(0, 10), end.slice(11, 16));
        onChange({ ...value, blocks: [...value.blocks, { id: crypto.randomUUID(), startsAt, endsAt }] }); setStart(""); setEnd("");
      }}><Plus size={15} /> Add block</Button>
      {error && <InlineMessage type="error">{error}</InlineMessage>}
      {value.blocks.map(block => <div className="blocked-row" key={block.id}><span>{formatDate(block.startsAt)} {formatTime(block.startsAt)} – {formatDate(block.endsAt)} {formatTime(block.endsAt)}</span>
        <IconButton label="Remove blocked period" onClick={() => onChange({ ...value, blocks: value.blocks.filter(item => item.id !== block.id) })}><Trash2 size={15} /></IconButton></div>)}
    </fieldset>}
  </div>;
}

export function ListingAvailability({ listing, data, run, busy }: { listing: Listing; data: Workspace; run: Run; busy: boolean }) {
  const [value, setValue] = useState(listing.availability);
  const [day, setDay] = useState(localDate());
  const start = atLocal(day);
  const end = atLocal(dateOffset(day, 1));
  const windows = availableWindows(day, value.week);
  const booked = data.bookings.filter(booking => booking.listingId === listing.id && reserved(booking) && overlaps(start, end, booking.startsAt, booking.endsAt));
  const blocks = value.blocks.filter(block => overlaps(start, end, block.startsAt, block.endsAt));
  const intervals = [
    ...(!value.vacation && listing.status === "live" ? windows.map(window => ({ label: window.label, start: window.start, end: window.end, tone: "green" as const })) : []),
    ...booked.map(booking => ({ label: "Booked · Bay " + booking.bay, start: booking.startsAt, end: booking.endsAt, tone: "blue" as const })),
    ...blocks.map(block => ({ label: "Blocked", start: block.startsAt, end: block.endsAt, tone: "amber" as const })),
  ].sort((a, b) => a.start.localeCompare(b.start));
  return <>
    <PageTitle title="Availability" subtitle={listing.title} back={{ href: "/host/parking/" + listing.id, label: "Listing details" }} />
    <div className="detail-grid">
      <form className="card form-card" onSubmit={event => { event.preventDefault(); void run(() => availabilityService.save(listing.id, value), "Availability saved. Existing bookings stay confirmed."); }}>
        <SectionTitle title="Edit availability" /><AvailabilityFields value={value} onChange={setValue} />
        <div><Button type="submit" disabled={busy || listing.status === "archived"}>Save availability</Button></div>
      </form>
      <section className="card detail-card action-card">
        <SectionTitle title="Daily calendar" subtitle="All times IST" />
        <Field label="Choose a date"><input type="date" value={day} onChange={event => { if (event.target.value) setDay(event.target.value); }} /></Field>
        <div className="booking-legend"><Badge tone="green" dot>Available</Badge><Badge tone="blue" dot>Booked</Badge><Badge tone="amber" dot>Blocked</Badge></div>
        {intervals.length ? intervals.map((item, index) => <div className="calendar-interval" key={index}><Badge tone={item.tone} dot>{item.label}</Badge>
          <strong>{formatTime(item.start < start ? start : item.start)} – {item.end >= end ? "Midnight" : formatTime(item.end)}</strong></div>) : <EmptyState title="No times on this date">Choose a different day or update the weekly schedule.</EmptyState>}
        <InlineMessage><ShieldCheck size={16} /> Changes apply to new bookings. Confirmed bookings remain in the schedule.</InlineMessage>
      </section>
    </div>
  </>;
}
