import { statuses } from "@/lib/providers";
export async function GET(request: Request) {
  const ids = new URL(request.url).searchParams.get("ids")?.split(",").filter(Boolean) ?? [];
  if (!ids.length || ids.length > 30 || ids.some(id=>id.length>150)) return Response.json({error:"เลือกได้ครั้งละไม่เกิน 30 สถานี"},{status:400});
  try {
    const data = await statuses();
    return Response.json({...data,connectors:data.connectors.filter(c=>ids.includes(c.stationId))},{headers:{"Cache-Control":"private, no-store"}});
  } catch { return Response.json({error:"ดึงสถานะไม่ได้ โปรดดูข้อมูลที่บันทึกหรือเปิดแอปผู้ให้บริการ"},{status:503}); }
}
