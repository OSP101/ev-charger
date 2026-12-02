import type { Point, Settings, TripEvent, Station } from "./types";

export const DEFAULT_SETTINGS: Settings = {
  date: "2026-12-02", consumption: 0.4, reserve: 20, margin: 20,
  mainId: "", backupId: "", afterId: "", afterBackupId: "", distanceKm: 120, backupExtraKm: 20,
  distanceConfirmed: false, entry: "kham", lowData: true,
  roadFactor: 1.3, chargeTarget: 90,
};
export const OPERATORS: Record<string, { name: string; short: string; color: string; url: string; app?: string }> = {
  pea: { name: "PEA VOLTA", short: "PEA", color: "#75469b", url: "https://peavoltaev.pea.co.th/", app: "https://play.google.com/store/apps/details?id=com.pea.peavolta" },
  elexa: { name: "EleX / EleXA", short: "EleX", color: "#b24918", url: "https://egatev.egat.co.th/our-services/elexa/" },
  pttor: { name: "EV Station PluZ", short: "PluZ", color: "#1764a1", url: "https://evstationpluz.pttor.com/", app: "https://play.google.com/store/apps/details?id=com.pttor.evstationpluz" },
  evolt: { name: "Evolt", short: "EV", color: "#277347", url: "https://evolt.co.th/", app: "https://play.google.com/store/apps/details?id=th.evolt.echarge" },
  ea: { name: "EA Anywhere", short: "EA", color: "#246798", url: "https://www.eaanywhere.com/" },
  sharge: { name: "SHARGE", short: "SH", color: "#8b4423", url: "https://www.sharge.co.th/" },
};
export function operatorName(key: string) { return OPERATORS[key]?.name ?? key.toUpperCase(); }
export function distance(a: Point, b: Point) {
  const r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
  const v = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(v), Math.sqrt(Math.max(0, 1 - v)));
}
export function chronological(events: TripEvent[]) {
  return [...events].sort((a, b) => a.at.localeCompare(b.at) || (a.sessionId===b.id?1:b.sessionId===a.id?-1:0));
}
export function latestBattery(events: TripEvent[]) {
  return chronological(events).filter(e => !e.historical && (e.kind === "battery" || e.kind === "charge")).at(-1);
}
export function batteryOf(event?: TripEvent) { return event?.kind === "charge" ? event.after : event?.battery; }
export function settingsOf(events: TripEvent[]): Settings {
  return { ...DEFAULT_SETTINGS, ...chronological(events).filter(e => e.kind === "settings").at(-1)?.settings };
}
export function activeChargingSession(events: TripEvent[]) {
  let active: TripEvent | null = null;
  for (const e of chronological(events).filter(e=>!e.historical)) {
    if (e.kind === "battery" && e.note === "เริ่มชาร์จ") active = e;
    if (active && e.kind === "charge" && (e.sessionId === active.id || (!e.sessionId && (!e.stationId || !active.stationId || e.stationId === active.stationId)))) active = null;
  }
  return active;
}
export function learnedConsumption(events: TripEvent[]) {
  const sorted = chronological(events).filter(e => e.kind !== "settings" && !e.historical);
  let used = 0, km = 0, samples = 0;
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1], cur = sorted[i];
    const departure = batteryOf(prev), arrival = cur.kind === "charge" ? cur.before : cur.battery;
    if (departure == null || arrival == null || prev.odometer == null || cur.odometer == null) continue;
    const delta = cur.odometer - prev.odometer, loss = departure - arrival;
    // Reject resets, tiny samples, net regeneration and likely missing charge sessions.
    if (delta >= 10 && loss > 0 && loss <= 100 && loss / delta >= 0.08 && loss / delta <= 1) {
      used += loss; km += delta; samples++;
    }
  }
  return samples ? { rate: used / km, km, samples } : null;
}
export function motorwayPlan(settings: Settings, currentBattery: number | undefined, rate = settings.consumption) {
  const adjusted = rate * (1 + settings.margin / 100);
  const required = Math.ceil((settings.distanceKm + settings.backupExtraKm) * adjusted + settings.reserve);
  const arrival = currentBattery == null ? null : currentBattery - settings.distanceKm * adjusted;
  const backupArrival = currentBattery == null ? null : currentBattery - (settings.distanceKm + settings.backupExtraKm) * adjusted;
  const selected = Boolean(settings.mainId && settings.backupId && settings.afterId && settings.afterBackupId && new Set([settings.mainId, settings.backupId, settings.afterId, settings.afterBackupId]).size === 4);
  return { required, arrival, backupArrival, impossible: required > 100, ready: selected && settings.distanceConfirmed && currentBattery != null && currentBattery >= required && required <= 100 };
}
export function mergeEvents(local: TripEvent[], remote: TripEvent[]) {
  const map = new Map(remote.map(e => [e.id, e]));
  for (const event of local) if (!map.has(event.id)) map.set(event.id, event);
  return chronological([...map.values()]);
}
export function m6Notice(date: string) {
  if (date < "2026-08-21" || date > "2026-12-24") return {
    short: date >= "2026-12-25" ? "ตรวจประกาศก่อนเดินทาง" : "ยังไม่มีข้อมูลวันเดินทางนี้",
    text: "มีแผนเปิด M6 ตลอดสาย 25 ธ.ค. 2569 แต่ต้องตรวจประกาศจริงอีกครั้ง ข้อมูลในเว็บตรวจเมื่อ 2 ธ.ค. 2569",
    exit: "ตรวจด่านและช่วงเปิดจริง", full: false,
  };
  const day = new Date(date + "T12:00:00+07:00").getUTCDay();
  const weekend = day === 0 || day === 5 || day === 6;
  return {
    short: weekend ? "ช่วงบางปะอินเปิดตามเวลา" : "วันนี้ใช้ได้ถึงปากช่อง",
    text: weekend ? "บางปะอิน–ปากช่อง: ศุกร์ 12:00 ถึงอาทิตย์ 24:00 • ขาเข้า ปากช่อง–มวกเหล็กยังมีเงื่อนไขตามเวลา ตรวจประกาศก่อนขึ้น" : "ปากช่อง–โคราช เปิด 24 ชม. • ช่วงต่อไปบางปะอินไม่เปิดตามตารางวันธรรมดา ให้วางแผนลงปากช่อง",
    exit: "ปากช่อง", full: weekend,
  };
}
function finite(n: unknown, min: number, max: number): n is number { return typeof n === "number" && Number.isFinite(n) && n >= min && n <= max; }
export function validSettings(value: unknown): value is Settings {
  if (!value || typeof value !== "object") return false;
  const s = value as Settings;
  return /^\d{4}-\d{2}-\d{2}$/.test(s.date) && !Number.isNaN(Date.parse(s.date)) && finite(s.consumption, 0.08, 1) && finite(s.reserve, 10, 50) && finite(s.margin, 0, 60)
    && finite(s.distanceKm, 1, 600) && finite(s.backupExtraKm, 1, 200) && ["kham", "sikhio"].includes(s.entry)
    && [s.mainId, s.backupId, s.afterId, s.afterBackupId].every(v => typeof v === "string" && v.length <= 150)
    && typeof s.distanceConfirmed === "boolean" && typeof s.lowData === "boolean"
    && (s.roadFactor === undefined || finite(s.roadFactor, 1, 2))
    && (s.chargeTarget === undefined || finite(s.chargeTarget, 50, 100));
}
export function validEvent(value: unknown): value is TripEvent {
  if (!value || typeof value !== "object") return false;
  const e = value as TripEvent;
  if (typeof e.id !== "string" || !/^[a-zA-Z0-9-]{8,80}$/.test(e.id) || typeof e.at !== "string" || e.at.length > 40 || !Number.isFinite(Date.parse(e.at))) return false;
  if (e.odometer !== undefined && !finite(e.odometer, 0, 2_000_000)) return false;
  if (e.lat !== undefined && !finite(e.lat, -90, 90)) return false;
  if (e.lng !== undefined && !finite(e.lng, -180, 180)) return false;
  if ((e.lat === undefined) !== (e.lng === undefined)) return false;
  if (e.sessionId !== undefined && (typeof e.sessionId !== "string" || !/^[a-zA-Z0-9-]{8,80}$/.test(e.sessionId))) return false;
  if ([e.stationId, e.stationName, e.note].some(v => v !== undefined && (typeof v !== "string" || v.length > 500))) return false;
  if (e.historical !== undefined && typeof e.historical !== "boolean") return false;
  if (e.kind === "settings") return validSettings(e.settings);
  if (e.kind === "battery") return finite(e.battery, 0, 100);
  if (e.kind !== "charge") return false;
  return finite(e.before, 0, 100) && finite(e.after, e.before, 100)
    && (e.energy === undefined || finite(e.energy, 0, 200)) && (e.cost === undefined || finite(e.cost, 0, 20_000));
}

// A downloaded corridor model, not a turn-by-turn road route. All computed travel
// distances below are explicitly estimates and include a configurable road factor.
export const ROUTE_POINTS: Point[] = [
  {lat:17.21117,lng:102.45436},{lat:16.473,lng:102.823},
  {lat:16.06,lng:102.73},{lat:15.81,lng:102.60},{lat:15.55,lng:102.56},
  {lat:15.18,lng:102.26},{lat:14.98,lng:102.00},{lat:14.90,lng:101.72},
  {lat:14.66,lng:101.42},{lat:14.65,lng:101.20},{lat:14.53,lng:100.91},
  {lat:14.22,lng:100.72},{lat:13.99,lng:100.62},{lat:13.755,lng:100.622},
];
export function routeProjection(point: Point) {
  const scale = 111.195, cos = Math.cos(15.5*Math.PI/180);
  const xy=(p:Point)=>[p.lng*scale*cos,p.lat*scale];
  const [px,py]=xy(point);let progress=0,best={progress:0,crossTrack:Infinity},total=0;
  for(let i=1;i<ROUTE_POINTS.length;i++) {
    const [ax,ay]=xy(ROUTE_POINTS[i-1]),[bx,by]=xy(ROUTE_POINTS[i]);
    const dx=bx-ax,dy=by-ay,len=Math.hypot(dx,dy);
    const t=Math.max(0,Math.min(1,((px-ax)*dx+(py-ay)*dy)/(len*len)));
    const crossTrack=Math.hypot(px-ax-t*dx,py-ay-t*dy);
    if(crossTrack<best.crossTrack)best={progress:progress+t*len,crossTrack};
    progress+=len;total+=len;
  }
  return {...best,total};
}
export type PlannedStop = {
  station: Station; backup: Station | null; distanceKm: number;
  arrivalPercent: number; backupArrivalPercent: number | null; chargeTo: number;
};
export function stationsAhead(stations: Station[], origin: Point, withinKm: number, roadFactor = 1.3) {
  const start = routeProjection(origin);
  if (start.crossTrack > 30 || !Number.isFinite(withinKm) || withinKm <= 0 || !Number.isFinite(roadFactor) || roadFactor < 1) return [];
  return stations.map(station => {
    const target = routeProjection(station);
    return { station, progress: target.progress, crossTrack: target.crossTrack,
      distanceKm: (target.progress - start.progress + start.crossTrack + target.crossTrack) * roadFactor };
  }).filter(stop => stop.progress > start.progress + 0.5 && stop.crossTrack <= 15 && stop.distanceKm <= withinKm)
    .sort((a, b) => a.progress - b.progress || a.distanceKm - b.distanceKm || a.station.id.localeCompare(b.station.id));
}
export function chargingItinerary(stations: Station[], origin: Point, battery: number, settings: Settings, rate = settings.consumption, unavailableIds: string[] = []) {
  const start=routeProjection(origin), roadFactor=settings.roadFactor??1.3;
  const adjusted=rate*(1+settings.margin/100), target=settings.chargeTarget??90;
  const excluded=new Set(unavailableIds);
  const pool=stations.filter(s=>!excluded.has(s.id)).map(station=>({station,...routeProjection(station)})).filter(s=>s.crossTrack<=15);
  const stops: PlannedStop[]=[];
  let current={...start},soc=battery,reason="",canFinish=false;
  if(start.crossTrack>30)return {stops,canFinish:false,reason:"off-route",estimatedRemainingKm:0};
  for(let step=0;step<6;step++) {
    const remaining=(start.total-current.progress+current.crossTrack)*roadFactor;
    if(soc-remaining*adjusted>=settings.reserve){canFinish=true;break;}
    const candidates=pool.filter(s=>s.progress>current.progress+0.5&&s.progress<start.total-0.5&&!stops.some(p=>p.station.id===s.station.id));
    const reachable=candidates.map(s=>({...s,km:(s.progress-current.progress+current.crossTrack+s.crossTrack)*roadFactor})).filter(s=>soc-s.km*adjusted>=0);
    const pairs=reachable.flatMap(main=>{
      const backups=candidates.filter(b=>b.station.id!==main.station.id&&b.progress>=main.progress&&b.progress<=main.progress+35&&distance(main.station,b.station)>=0.3)
        .map(b=>({...b,extra:(b.progress-main.progress+main.crossTrack+b.crossTrack)*roadFactor}))
        .filter(b=>soc-(main.km+b.extra)*adjusted>=settings.reserve)
        .sort((a,b)=>(a.station.operator===main.station.operator?1:0)-(b.station.operator===main.station.operator?1:0)||a.extra-b.extra);
      return backups[0]?[{main,backup:backups[0]}]:[];
    }).sort((a,b)=>b.main.progress-a.main.progress||a.main.crossTrack-b.main.crossTrack);
    if(!pairs.length) {
      // Low battery may require charging in the current town, including a station
      // at/behind the projected origin. Never falsely say no reachable charger
      // just because it is not strictly ahead on the corridor.
      if(step===0) {
        const local=pool.map(s=>({...s,km:distance(origin,s.station)*roadFactor})).filter(s=>s.km<=20&&soc-s.km*adjusted>=0).sort((a,b)=>a.km-b.km);
        if(local.length&&soc<target-1) {
          const main=local[0];
          const backup=local.filter(b=>b.station.id!==main.station.id&&distance(main.station,b.station)>=.3).map(b=>({...b,extra:distance(main.station,b.station)*roadFactor})).filter(b=>soc-(main.km+b.extra)*adjusted>=settings.reserve).sort((a,b)=>a.extra-b.extra)[0];
          stops.push({station:main.station,backup:backup?.station??null,distanceKm:main.km,arrivalPercent:soc-main.km*adjusted,backupArrivalPercent:backup?soc-(main.km+backup.extra)*adjusted:null,chargeTo:target});
          current={progress:main.progress,crossTrack:main.crossTrack,total:start.total};soc=target;continue;
        }
      }
      if(!reachable.length){reason="no-reachable-stop";break;}
      const emergency=reachable.sort((a,b)=>a.km-b.km)[0];
      stops.push({station:emergency.station,backup:null,distanceKm:emergency.km,arrivalPercent:soc-emergency.km*adjusted,backupArrivalPercent:null,chargeTo:target});
      reason="no-safe-backup";break;
    }
    const {main,backup}=pairs[0];
    stops.push({station:main.station,backup:backup.station,distanceKm:main.km,arrivalPercent:soc-main.km*adjusted,backupArrivalPercent:soc-(main.km+backup.extra)*adjusted,chargeTo:target});
    current={progress:main.progress,crossTrack:main.crossTrack,total:start.total};soc=target;
  }
  if(!canFinish&&!reason) {
    const remaining=(start.total-current.progress+current.crossTrack)*roadFactor;
    if(soc-remaining*adjusted>=settings.reserve)canFinish=true;
    else reason="more-stops-needed";
  }
  return {stops,canFinish,reason,estimatedRemainingKm:(start.total-start.progress+start.crossTrack)*roadFactor};
}
export function estimatedBatteryAt(events: TripEvent[], position: Point | null, settings: Settings, rate: number) {
  const event=latestBattery(events),reported=batteryOf(event);
  if(reported==null||!position||event?.lat==null||event.lng==null||activeChargingSession(events))return {reported,current:reported,estimated:false};
  const from=routeProjection({lat:event.lat,lng:event.lng}),to=routeProjection(position);
  if(from.crossTrack>30||to.crossTrack>30)return {reported,current:reported,estimated:false};
  const km=Math.max(0,to.progress-from.progress)*(settings.roadFactor??1.3);
  return {reported,current:Math.max(0,reported-km*rate*(1+settings.margin/100)),estimated:km>1};
}
