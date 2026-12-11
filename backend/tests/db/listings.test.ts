import { afterAll, describe, expect, it } from "vitest";
import { asUser, createUser, insertBooking, makeHostWithListing, pool } from "./helpers";

let n = 0;
const email = () => `lst${Date.now()}_${n++}@example.test`;
afterAll(() => pool.end());

const everyDay = (start: string, end: string) =>
  JSON.stringify([0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, start_time: start, end_time: end })));

async function makeAdmin() {
  const id = await createUser(email(), "Admin");
  await pool.query("insert into public.user_roles (user_id, role) values ($1, 'admin')", [id]);
  return id;
}

/** Fill in everything the readiness check needs. */
async function completeListing(hostId: string, propertyId: string) {
  await asUser(hostId, async (c) => {
    await c.query(
      `update public.properties set title = 'Covered driveway near Sindhoor', description = $2,
         declared_owner_or_permitted = true, declared_accurate = true, declared_not_public_land = true where id = $1`,
      [propertyId, "Gated independent house driveway, 2 minutes from the main road, lit at night."],
    );
    await c.query("update public.property_private set entry_instructions = 'Ring the bell, gate on the left' where property_id = $1", [propertyId]);
    await c.query(
      `insert into public.parking_images (property_id, storage_path, kind) values ($1, $2, 'space'), ($1, $3, 'entrance')`,
      [propertyId, `${hostId}/${propertyId}/a.jpg`, `${hostId}/${propertyId}/b.jpg`],
    );
    await c.query("insert into public.property_pricing (property_id, hourly_paise) values ($1, 4000)", [propertyId]);
    await c.query("select public.set_weekly_schedule($1, $2)", [propertyId, everyDay("08:00", "20:00")]);
  });
}

describe("listing readiness and submission", () => {
  it("lists what is missing and refuses to submit an incomplete listing", async () => {
    const l = await makeHostWithListing(email());
    const r = await asUser(l.hostId, (c) => c.query("select public.listing_missing_items($1) m", [l.propertyId]));
    expect(r.rows[0].m).toEqual(
      expect.arrayContaining(["description", "photo_space", "photo_entrance", "availability", "pricing", "access", "declarations"]),
    );
    expect(r.rows[0].m).not.toContain("spaces");
    await expect(asUser(l.hostId, (c) => c.query("select public.submit_listing($1)", [l.propertyId]))).rejects.toThrow(/incomplete/);
  });

  it("submits a complete listing, records the request and an audit entry", async () => {
    const l = await makeHostWithListing(email());
    await completeListing(l.hostId, l.propertyId);
    const missing = await asUser(l.hostId, (c) => c.query("select public.listing_missing_items($1) m", [l.propertyId]));
    expect(missing.rows[0].m).toEqual([]);
    await asUser(l.hostId, (c) => c.query("select public.submit_listing($1, $2)", [l.propertyId, [`${l.hostId}/deed.pdf`]]));
    const p = await pool.query("select status from public.properties where id = $1", [l.propertyId]);
    expect(p.rows[0].status).toBe("pending_verification");
    const v = await pool.query("select status, document_paths from public.verification_requests where property_id = $1", [l.propertyId]);
    expect(v.rows).toEqual([{ status: "pending", document_paths: [`${l.hostId}/deed.pdf`] }]);
    const a = await pool.query("select action from public.audit_logs where entity_id = $1", [l.propertyId]);
    expect(a.rows.map((x) => x.action)).toContain("listing.submitted");
  });

  it("rejects documents outside the host's own folder and other hosts' listings", async () => {
    const l = await makeHostWithListing(email());
    await completeListing(l.hostId, l.propertyId);
    await expect(
      asUser(l.hostId, (c) => c.query("select public.submit_listing($1, $2)", [l.propertyId, ["someone-else/doc.pdf"]])),
    ).rejects.toThrow(/own folder/);
    const other = await createUser(email());
    await expect(asUser(other, (c) => c.query("select public.submit_listing($1)", [l.propertyId]))).rejects.toThrow(/not your listing/);
  });
});

describe("admin verification", () => {
  it("only admins can review; approval publishes and notifies the host", async () => {
    const l = await makeHostWithListing(email());
    await completeListing(l.hostId, l.propertyId);
    await asUser(l.hostId, (c) => c.query("select public.submit_listing($1)", [l.propertyId]));
    await expect(asUser(l.hostId, (c) => c.query("select public.review_listing($1, true)", [l.propertyId]))).rejects.toThrow(/admin only/);

    const admin = await makeAdmin();
    await asUser(admin, (c) => c.query("select public.review_listing($1, true, 'Photos match')", [l.propertyId]));
    const p = await pool.query("select status, verified_by from public.properties where id = $1", [l.propertyId]);
    expect(p.rows[0]).toEqual({ status: "published", verified_by: admin });
    const notes = await asUser(l.hostId, (c) => c.query("select title from public.notifications"));
    expect(notes.rows[0].title).toBe("Your listing is live");
    const v = await pool.query("select status, reviewer_id from public.verification_requests where property_id = $1", [l.propertyId]);
    expect(v.rows[0]).toEqual({ status: "approved", reviewer_id: admin });
  });

  it("requires a reason to reject, and the host can resubmit after fixing", async () => {
    const l = await makeHostWithListing(email());
    await completeListing(l.hostId, l.propertyId);
    await asUser(l.hostId, (c) => c.query("select public.submit_listing($1)", [l.propertyId]));
    const admin = await makeAdmin();
    await expect(asUser(admin, (c) => c.query("select public.review_listing($1, false)", [l.propertyId]))).rejects.toThrow(/reason/);
    await asUser(admin, (c) => c.query("select public.review_listing($1, false, 'Entrance photo is too dark')", [l.propertyId]));
    const p = await pool.query("select status, rejection_reason from public.properties where id = $1", [l.propertyId]);
    expect(p.rows[0]).toEqual({ status: "rejected", rejection_reason: "Entrance photo is too dark" });
    await asUser(l.hostId, (c) => c.query("select public.submit_listing($1)", [l.propertyId]));
    const again = await pool.query("select status from public.properties where id = $1", [l.propertyId]);
    expect(again.rows[0].status).toBe("pending_verification");
  });
});

describe("availability", () => {
  it("handles overnight windows in Asia/Kolkata time", async () => {
    const l = await makeHostWithListing(email());
    await asUser(l.hostId, (c) => c.query("select public.set_weekly_schedule($1, $2)", [l.propertyId, everyDay("22:00", "06:00")]));
    const r = await pool.query(
      `select public.property_open_ranges($1, $2, $3) @> tstzrange($2, $3) as inside,
              public.property_open_ranges($1, $4, $5) @> tstzrange($4, $5) as outside`,
      [l.propertyId, "2027-01-10T23:00+05:30", "2027-01-11T05:00+05:30", "2027-01-11T05:00+05:30", "2027-01-11T07:00+05:30"],
    );
    expect(r.rows[0]).toEqual({ inside: true, outside: false });
  });

  it("does not let a host remove time a confirmed booking holds", async () => {
    const l = await makeHostWithListing(email());
    const driver = await createUser(email());
    await asUser(l.hostId, (c) => c.query("select public.set_weekly_schedule($1, $2)", [l.propertyId, everyDay("08:00", "20:00")]));
    await insertBooking(pool, {
      ...l, spaceId: l.spaceA, driverId: driver, status: "confirmed",
      start: "2027-01-10T14:00+05:30", end: "2027-01-10T16:00+05:30",
    });
    // Shrinking the schedule to mornings would strand the booking.
    await expect(
      asUser(l.hostId, (c) => c.query("select public.set_weekly_schedule($1, $2)", [l.propertyId, everyDay("08:00", "12:00")])),
    ).rejects.toThrow(/already booked/);
    // Blocking the booked afternoon is refused; blocking the evening is fine.
    await expect(
      asUser(l.hostId, (c) => c.query(
        "insert into public.availability_exceptions (property_id, kind, during) values ($1, 'blocked', tstzrange($2, $3))",
        [l.propertyId, "2027-01-10T15:00+05:30", "2027-01-10T18:00+05:30"],
      )),
    ).rejects.toThrow(/already booked/);
    await asUser(l.hostId, (c) => c.query(
      "insert into public.availability_exceptions (property_id, kind, during) values ($1, 'blocked', tstzrange($2, $3))",
      [l.propertyId, "2027-01-10T17:00+05:30", "2027-01-10T20:00+05:30"],
    ));
    // Widening is always fine.
    await asUser(l.hostId, (c) => c.query("select public.set_weekly_schedule($1, $2)", [l.propertyId, everyDay("06:00", "23:00")]));
  });

  it("refuses to archive a listing with upcoming bookings", async () => {
    const l = await makeHostWithListing(email());
    const driver = await createUser(email());
    await insertBooking(pool, {
      ...l, spaceId: l.spaceB, driverId: driver, status: "confirmed",
      start: "2027-02-01T10:00+05:30", end: "2027-02-01T11:00+05:30",
    });
    await expect(
      asUser(l.hostId, (c) => c.query("update public.properties set status = 'archived' where id = $1", [l.propertyId])),
    ).rejects.toThrow(/upcoming bookings/);
    await expect(
      asUser(l.hostId, (c) => c.query("delete from public.parking_spaces where id = $1", [l.spaceB])),
    ).rejects.toThrow(/upcoming bookings/);
  });
});

describe("all-day availability", () => {
  it("treats 00:00-24:00 every day as continuous across midnight", async () => {
    const l = await makeHostWithListing(email());
    await asUser(l.hostId, (c) => c.query("select public.set_weekly_schedule($1, $2)", [l.propertyId, everyDay("00:00", "24:00")]));
    const r = await pool.query(
      "select public.property_open_ranges($1, $2, $3) @> tstzrange($2, $3) as inside",
      [l.propertyId, "2027-01-10T20:00+05:30", "2027-01-13T09:00+05:30"],
    );
    expect(r.rows[0].inside).toBe(true);
    const p = await pool.query("select lat, lng from public.property_private where property_id = $1", [l.propertyId]);
    expect(p.rows[0]).toEqual({ lat: 12.9063, lng: 77.5855 });
  });
});
