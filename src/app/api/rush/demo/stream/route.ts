import { rushRuntime } from "@/lib/rush/server";
import { err, eventStream, isShared } from "@/lib/rush/http";

/** MOCK ONLY: the simulator's report as Server-Sent Events, pushed on every change (at most 3 a second). */
export async function GET(req: Request) {
  if (isShared) return err(404, "The rush demo runs in mock mode only");
  const { sim, engine } = rushRuntime();
  return eventStream(req, () => sim.report(), {
    subscribe: (notify) => engine.onChange((k) => { if (sim.config && k === `${sim.config.parking_id}:${sim.config.date}`) notify(); }),
    everyMs: 1000,
    throttleMs: 330,
  });
}
