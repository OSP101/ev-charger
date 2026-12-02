import type { ConnectorState, StatusResponse, Station } from "./types";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { atomicJson, dataDir } from "./server";
import { createHash } from "node:crypto";

type PeaConnector = { connectorID: number; connectorTypeCode: string; connectorStatusCodeOrg: string; soc: unknown; currentPower: unknown };
type PeaRow = { chargerID: string; connector: PeaConnector[] };
type EgatRow = { StationBrand: string; Name: string; Latitude: string; Longitude: string; Chargers: { ChargeHeads: { Status: string }[] }[] };
let memo: { at: number; data: StatusResponse } | undefined;
let running: Promise<StatusResponse> | undefined;
const stateMap: Record<string,string> = { Available:"available",Charging:"charging",Preparing:"preparing",Finishing:"finishing",Faulted:"faulted",Unavailable:"unavailable",Off:"offline", A:"available",C:"charging",R:"reserved",O:"closed",M:"maintenance" };
async function loadBaseline(): Promise<StatusResponse> {
  try { return JSON.parse(await readFile(path.join(dataDir, "provider-status.json"), "utf8")); }
  catch { return JSON.parse(await readFile(path.join(process.cwd(), "public/data/status-snapshot.json"), "utf8")); }
}
export async function statuses(): Promise<StatusResponse> {
  if (memo && Date.now() - memo.at < 60_000) return memo.data;
  if (running) return running;
  running = (async () => {
    const baseline = await loadBaseline();
    const data = new Map(baseline.connectors.map(c => [c.connectorId, c]));
    const pack = JSON.parse(await readFile(path.join(process.cwd(), "data/generated/national-stations.json"), "utf8")) as { stations: Station[] };
    const aliases = new Map(pack.stations.flatMap(s => s.aliases.map(a => [a,s.id] as const)));
    const knownConnectors = new Set(pack.stations.flatMap(s=>s.connectors.map(c=>c.id)));
    const errors: string[] = [];
    await Promise.allSettled([
      (async () => {
        try {
          const res = await fetch("https://peavoltaev.pea.co.th/wp-content/import-json/chargerStatus.json", { signal: AbortSignal.timeout(6000), cache: "no-store" });
          if (!res.ok) throw new Error();
          const body = await res.json() as {data: PeaRow[]};
          if (!Array.isArray(body.data) || !body.data.length) throw new Error();
          const receivedAt = new Date().toISOString();
          for (const row of body.data) {
            const alias = `pea:${row.chargerID}`, stationId = aliases.get(alias);
            if (!stationId) continue;
            for (const c of row.connector ?? []) {
              if (c.connectorTypeCode !== "CCS2") continue;
              const state = stateMap[c.connectorStatusCodeOrg] ?? "unknown", soc = Number(c.soc), power = Number(c.currentPower);
              const connectorId = `${alias}|${c.connectorID}`;
              const entry: ConnectorState = {stationId,connectorId,state,soc:state === "charging" && soc>0 && soc<=100 && power>0 ? soc : null,power:state === "charging" && Number.isFinite(power) ? power : null,receivedAt,source:"pea-status"};
              data.set(connectorId, entry);
            }
          }
        } catch { errors.push("PEA เชื่อมต่อไม่ได้ ใช้ข้อมูลที่บันทึกไว้"); }
      })(),
      (async () => {
        if (!process.env.EGAT_MAP_TOKEN) return;
        try {
          const res = await fetch("https://egatev.egat.co.th/api/station", { headers: {Authorization:`Bearer ${process.env.EGAT_MAP_TOKEN}`},signal:AbortSignal.timeout(6000),cache:"no-store" });
          if (!res.ok) throw new Error();
          const rows = await res.json() as EgatRow[];
          if (!Array.isArray(rows) || !rows.length) throw new Error();
          const receivedAt = new Date().toISOString();
          for (const row of rows) {
            const hash = createHash("sha256").update([row.StationBrand,row.Name,row.Latitude,row.Longitude].join("|")).digest("hex").slice(0,16);
            const alias = `egat:${hash}`, stationId = aliases.get(alias); if (!stationId) continue;
            row.Chargers.forEach((c,i) => c.ChargeHeads.forEach((h,j) => {
              const connectorId = `${alias}|${i}:${j}`;
              // Only return heads present in the CCS2 snapshot/catalog.
              if (!knownConnectors.has(connectorId)) return;
              data.set(connectorId,{stationId,connectorId,state:stateMap[h.Status]??"unknown",soc:null,power:null,receivedAt,source:"egat-station"});
            }));
          }
        } catch { errors.push("EleXA เชื่อมต่อไม่ได้ ใช้ข้อมูลที่บันทึกไว้"); }
      })(),
    ]);
    const result = {connectors:[...data.values()],errors};
    await atomicJson(path.join(dataDir,"provider-status.json"),result).catch(()=>{});
    memo = {at:Date.now(),data:result};
    return result;
  })().finally(()=>{running=undefined;});
  return running;
}
