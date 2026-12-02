import { readFile } from "node:fs/promises";
import path from "node:path";
import { distance } from "@/lib/planner";
import type { Station } from "@/lib/types";

let catalog: Promise<{stations: Station[]; receivedAt: string}> | undefined;
export async function GET(request: Request) {
  const query = new URL(request.url).searchParams;
  if(!query.get("lat")?.trim()||!query.get("lng")?.trim())return Response.json({error:"ต้องระบุตำแหน่ง"},{status:400});
  const lat=Number(query.get("lat")),lng=Number(query.get("lng"));
  if(!Number.isFinite(lat)||!Number.isFinite(lng)||Math.abs(lat)>90||Math.abs(lng)>180)return Response.json({error:"ตำแหน่งไม่ถูกต้อง"},{status:400});
  try {
    catalog??=readFile(path.join(process.cwd(),"data/generated/national-stations.json"),"utf8").then(JSON.parse).catch(error=>{catalog=undefined;throw error;});
    const data=await catalog!;
    const stations=data.stations.map(station=>({station,km:distance({lat,lng},station)})).sort((a,b)=>a.km-b.km).slice(0,5).map(s=>s.station);
    return Response.json({stations,receivedAt:data.receivedAt,distanceBasis:"straight-line"},{headers:{"Cache-Control":"private, max-age=60"}});
  } catch {return Response.json({error:"โหลดสารบบใกล้ตัวไม่ได้ ใช้ข้อมูลในเครื่องก่อน"},{status:503});}
}
