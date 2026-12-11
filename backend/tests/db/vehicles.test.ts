import { afterAll, describe, expect, it } from "vitest";
import { asUser, createUser, pool } from "./helpers";

afterAll(() => pool.end());

describe("vehicle details", () => {
  it("stores make, model, fuel and colour, and checks the plate format", async () => {
    const id = await createUser(`veh${Date.now()}@example.test`);
    const insert = (plate: string) => asUser(id, (c) => c.query(
      `insert into public.vehicles (owner_id, vehicle_class, registration_number, make_model, make, model, fuel_type, colour)
       values ($1, 'suv', $2, 'Tata Nexon EV', 'Tata', 'Nexon EV', 'electric', 'Blue') returning fuel_type, colour`, [id, plate]));
    const r = await insert("KA05MN1234");
    expect(r.rows[0]).toEqual({ fuel_type: "electric", colour: "Blue" });
    await insert("22BH1234AB");
    await expect(insert("KA-05-MN-1234")).rejects.toThrow(/vehicles_registration_format|check constraint/);
    await expect(asUser(id, (c) => c.query(
      "update public.vehicles set fuel_type = 'steam' where owner_id = $1", [id]))).rejects.toThrow(/check constraint/);
  });
});
