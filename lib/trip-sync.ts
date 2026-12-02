import type { TripEvent } from "./types";
import { validEvent } from "./planner";

// Only upload records this server has not acknowledged; watching a trip is read-only.
export async function syncTrip(events: TripEvent[], acknowledged: Set<string>, token: string, fetcher: typeof fetch = fetch) {
  const pending = events.filter(event => !acknowledged.has(event.id));
  const response = await fetcher("/api/trip", {
    method: pending.length ? "POST" : "GET",
    headers: { ...(pending.length ? { "Content-Type": "application/json" } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    ...(pending.length ? { body: JSON.stringify({ events: pending }) } : {}),
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error ?? "เชื่อมต่อทริปไม่ได้ กรุณาลองอีกครั้ง");
  if (!Array.isArray(data.events) || !data.events.every(validEvent)) throw new Error("รูปแบบข้อมูลเซิร์ฟเวอร์ไม่ถูกต้อง");
  const remote = data.events as TripEvent[];
  if (pending.some(event => !remote.some(saved => saved.id === event.id))) throw new Error("เว็บยังรับข้อมูลไม่ครบ กำลังรอส่งใหม่");
  return { events: remote, acknowledged: new Set(remote.map(event => event.id)) };
}
