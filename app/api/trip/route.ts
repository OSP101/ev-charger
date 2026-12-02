import { authorized, authError, readTrip, appendEvents } from "@/lib/server";
import { validEvent } from "@/lib/planner";

export async function GET(request: Request) {
  if (!authorized(request)) return authError();
  try { return Response.json(await readTrip(), { headers: { "Cache-Control": "private, no-store" } }); }
  catch { return Response.json({ error: "อ่านไฟล์ทริปไม่ได้ โปรดตรวจไฟล์บนเซิร์ฟเวอร์" }, { status: 500 }); }
}
export async function POST(request: Request) {
  if (!authorized(request)) return authError();
  const origin = request.headers.get("origin");
  if (origin && new URL(origin).host !== request.headers.get("host")) return Response.json({ error: "ไม่อนุญาตคำขอจากเว็บอื่น" }, { status: 403 });
  try {
    const body = await request.text();
    if (body.length > 1_000_000) return Response.json({ error: "ไฟล์ใหญ่เกินไป" }, { status: 413 });
    const data = JSON.parse(body);
    if (!Array.isArray(data.events) || data.events.length > 2000 || !data.events.every(validEvent)) return Response.json({ error: "ข้อมูลทริปไม่ถูกต้อง" }, { status: 400 });
    return Response.json(await appendEvents(data.events), { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (error instanceof Error && error.message === "EVENT_CONFLICT") return Response.json({ error: "พบรหัสรายการซ้ำแต่ข้อมูลต่างกัน โปรดส่งออกสำรองก่อนตรวจสอบ" }, { status: 409 });
    return Response.json({ error: "บันทึกไฟล์ไม่ได้ ข้อมูลในมือถือยังอยู่ กรุณาลองอีกครั้ง" }, { status: 500 });
  }
}
