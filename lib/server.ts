import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID, timingSafeEqual } from "node:crypto";
import type { TripData, TripEvent } from "./types";
import { mergeEvents } from "./planner";

export const dataDir = process.env.EV_DATA_DIR || path.join(process.cwd(), "data/private");
export function authorized(request: Request) {
  const token = process.env.APP_ACCESS_TOKEN;
  if (!token) return process.env.NODE_ENV !== "production";
  const supplied = request.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
  const a = Buffer.from(supplied), b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}
export function authError() {
  return Response.json({ error: process.env.APP_ACCESS_TOKEN ? "ใส่รหัสเซิร์ฟเวอร์ในหน้าตั้งค่าก่อนซิงก์" : "ตั้งค่า APP_ACCESS_TOKEN บนเซิร์ฟเวอร์เพื่อเปิดการซิงก์ส่วนตัว" }, { status: process.env.APP_ACCESS_TOKEN ? 401 : 503 });
}
export async function atomicJson(file: string, value: unknown) {
  await mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  const temp = `${file}.${randomUUID()}.tmp`;
  await writeFile(temp, JSON.stringify(value), { mode: 0o600 });
  await rename(temp, file);
}
export async function readTrip(): Promise<TripData> {
  try { return JSON.parse(await readFile(path.join(dataDir, "trip.json"), "utf8")); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { schemaVersion: 1, events: [] };
    throw error;
  }
}
// A single writer queue for the explicitly supported one-process JSON server.
let writeQueue = Promise.resolve();
export async function appendEvents(incoming: TripEvent[]) {
  let result: TripData = { schemaVersion: 1, events: [] };
  const work = writeQueue.then(async () => {
    const current = await readTrip();
    for (const event of incoming) {
      const existing = current.events.find(e => e.id === event.id);
      if (existing && JSON.stringify(existing) !== JSON.stringify(event)) throw new Error("EVENT_CONFLICT");
    }
    result = { schemaVersion: 1, events: mergeEvents(incoming, current.events) };
    await atomicJson(path.join(dataDir, "trip.json"), result);
  });
  writeQueue = work.catch(() => {});
  await work;
  return result;
}
