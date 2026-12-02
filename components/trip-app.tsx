"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { OperatorLogo } from "./operator-logo";
import type { ConnectorState, Point, Settings, Station, StatusResponse, TripEvent } from "@/lib/types";
import { batteryOf, DEFAULT_SETTINGS, distance, latestBattery, learnedConsumption, m6Notice, mergeEvents, motorwayPlan, OPERATORS, operatorName, settingsOf, validEvent, activeChargingSession, chargingItinerary, estimatedBatteryAt, routeProjection, stationsAhead } from "@/lib/planner";
import Icon from "./icon";
import { syncTrip } from "@/lib/trip-sync";

type Tab = "route" | "nearby" | "battery" | "m6" | "stations" | "history" | "settings";
const STORAGE = "ev-trip-v1";
const REFERENCE: Point = { lat: 17.21117, lng: 102.45436 };
const format = (n: number, digits = 0) => n.toLocaleString("th-TH", { maximumFractionDigits: digits });
const time = (s: string) => new Date(s).toLocaleString("th-TH", { day:"numeric",month:"short",hour:"2-digit",minute:"2-digit" });
const nav = [{id:"nearby",icon:"pin",text:"ใกล้ฉัน"},{id:"route",icon:"route",text:"ตามเส้นทาง"},{id:"battery",icon:"battery",text:"แผนแบต"},{id:"m6",icon:"route",text:"ก่อนขึ้นด่าน"},{id:"history",icon:"history",text:"ประวัติ"},{id:"settings",icon:"settings",text:"ตั้งค่า"}] as const;
function roadLink(station: Station) { return `https://www.google.com/maps/dir/?api=1&destination=${station.lat},${station.lng}&travelmode=driving`; }
function providerLink(station: Station) {
  if (station.operator === "pea") return "https://peavoltaev.pea.co.th/find-charging-station/";
  return OPERATORS[station.operator]?.url ?? `https://www.google.com/search?q=${encodeURIComponent(operatorName(station.operator)+" แอปชาร์จ")}`;
}
function appLink(station: Station) {
  const ios = typeof navigator !== "undefined" && /iPad|iPhone|iPod/.test(navigator.userAgent);
  if (station.operator === "pea") return ios ? "https://apps.apple.com/us/app/pea-volta/id1503297093" : OPERATORS.pea.app!;
  if (station.operator === "pttor") return ios ? "https://apps.apple.com/th/app/ev-station-pluz/id1519738293" : OPERATORS.pttor.app!;
  if (station.operator === "evolt") return ios ? "https://apps.apple.com/th/app/evolt/id1471528625" : OPERATORS.evolt.app!;
  if (station.operator === "elexa" && ios) return "https://apps.apple.com/th/app/elexa/id1557651291";
  return providerLink(station);
}

export default function TripApp() {
  const [tab,setTab] = useState<Tab>("nearby");
  const [events,setEvents] = useState<TripEvent[]>([]);
  const [ready,setReady] = useState(false);
  const [stations,setStations] = useState<Station[]>([]);
  const [dataError,setDataError] = useState("");
  const [nearbyUpdating,setNearbyUpdating] = useState(false);
  const [nearbyBasis,setNearbyBasis] = useState("ข้อมูลในเครื่อง");
  const lastNearbyQuery=useRef<{point:Point;at:number}|null>(null);
  const [statuses,setStatuses] = useState<ConnectorState[]>([]);
  const [online,setOnline] = useState(true);
  const [clock,setClock] = useState(0);
  const [position,setPosition] = useState<Point | null>(null);
  const [locationBusy,setLocationBusy] = useState(false);
  const [positionLabel,setPositionLabel] = useState("ยังไม่รับตำแหน่ง");
  const [watchLocation,setWatchLocation] = useState(false);
  const [refreshKey,setRefreshKey] = useState(0);
  const requestedLocation = useRef(false);
  const [message,setMessage] = useState("");
  const [syncLabel,setSyncLabel] = useState("บันทึกในเครื่อง");
  const [syncBusy,setSyncBusy] = useState(false);
  const [offlineBusy,setOfflineBusy] = useState(false);
  const [offlineSaved,setOfflineSaved] = useState(false);
  const [token,setToken] = useState("");
  const [rememberToken,setRememberToken] = useState(false);
  const [lastSynced,setLastSynced] = useState("");
  const [syncRetry,setSyncRetry] = useState(0);
  const syncInFlight = useRef(false);
  const acknowledged = useRef(new Set<string>());
  const tokenRef = useRef(token);
  tokenRef.current = token;
  const [filter,setFilter] = useState("before");
  const [operator,setOperator] = useState("all");
  const [search,setSearch] = useState("");
  const [ahead,setAhead] = useState(100);
  const [routeAhead,setRouteAhead] = useState(100);
  const [pageLimit,setPageLimit] = useState(15);
  const [selected,setSelected] = useState<Station | null>(null);
  const [editBattery,setEditBattery] = useState(false);
  const [editCharge,setEditCharge] = useState<Station | "manual" | null>(null);
  const [formError,setFormError] = useState("");
  const [storageFailed,setStorageFailed] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const eventsRef = useRef(events);
  eventsRef.current = events;

  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE);
      if (saved) { const parsed = JSON.parse(saved); if (!Array.isArray(parsed.events) || !parsed.events.every(validEvent)) throw new Error(); setEvents(parsed.events); }
      const remembered = localStorage.getItem("ev-server-token");
      setToken(remembered ?? sessionStorage.getItem("ev-server-token") ?? "");
      setRememberToken(remembered !== null);
      const savedNearby=JSON.parse(localStorage.getItem("ev-nearby-v1")??"[]");
      if(Array.isArray(savedNearby))setStations(savedNearby.filter(s=>s&&typeof s.id==="string"&&typeof s.name==="string"&&Array.isArray(s.connectors)&&Number.isFinite(s.lat)&&Number.isFinite(s.lng)));
      const savedStatus = JSON.parse(localStorage.getItem("ev-status-v1") ?? "[]");
      if (Array.isArray(savedStatus)) setStatuses(savedStatus.filter(s => s && typeof s.connectorId === "string" && typeof s.stationId === "string" && typeof s.receivedAt === "string"));
      setOfflineSaved(localStorage.getItem("ev-offline-ready") === "yes");
    } catch { setMessage("อ่านข้อมูลในเครื่องไม่ได้ โปรดนำเข้าไฟล์สำรอง ระบบจะไม่เขียนทับจนกว่าคุณบันทึกรายการใหม่"); setStorageFailed(true); }
    try {const saved=JSON.parse(localStorage.getItem("ev-position-v1")??"null");if(saved&&Number.isFinite(saved.lat)&&Number.isFinite(saved.lng)&&Math.abs(saved.lat)<=90&&Math.abs(saved.lng)<=180){setPosition({lat:saved.lat,lng:saved.lng});setPositionLabel("ตำแหน่งที่บันทึกไว้");}}catch{}
    setReady(true); setOnline(navigator.onLine); setClock(Date.now());
    const on = () => setOnline(true), off = () => setOnline(false);
    window.addEventListener("online",on); window.addEventListener("offline",off);
    const timer = setInterval(()=>setClock(Date.now()),30_000);
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(()=>{});
    return () => { window.removeEventListener("online",on);window.removeEventListener("offline",off);clearInterval(timer); };
  },[]);
  useEffect(()=>{
    if (!ready || storageFailed) return;
    try { localStorage.setItem(STORAGE,JSON.stringify({schemaVersion:1,events})); }
    catch { setStorageFailed(true);setMessage("พื้นที่บันทึกในเครื่องไม่พอ โปรดส่งออก JSON สำรองทันที"); }
  },[events,ready,storageFailed]);
  useEffect(()=>{
    let active=true;
    const load = async()=>{
      try {
        const res = await fetch("/data/stations.json",{signal:AbortSignal.timeout(8000)});
        if (!res.ok) throw new Error();
        const data=await res.json(); if(active) {setStations(old=>[...new Map([...old,...data.stations].map((s:Station)=>[s.id,s])).values()]);setDataError("");}
      } catch { if(active) setDataError("โหลดรายการสถานีไม่ได้ เชื่อมต่อเน็ตแล้วกดโหลดใหม่ หรือใช้ชุดข้อมูลที่ดาวน์โหลดไว้"); }
      try { const res=await fetch("/data/status-snapshot.json",{signal:AbortSignal.timeout(4000)});if(res.ok&&active) { const snapshot = (await res.json()).connectors as ConnectorState[]; setStatuses(old=>{const map=new Map(snapshot.map(s=>[s.connectorId,s]));for(const s of old){const existing=map.get(s.connectorId);if(!existing||Date.parse(s.receivedAt)>Date.parse(existing.receivedAt))map.set(s.connectorId,s);}return [...map.values()];}); } } catch {}
    };
    void load(); return()=>{active=false;};
  },[]);

  const baseSettings = useMemo(()=>settingsOf(events),[events]);
  const before = useMemo(()=>stations.filter(s=>s.lat>14.83&&s.lat<15.14&&(baseSettings.entry==="kham" ? s.lng>101.79&&s.lng<102.16 : s.lng>101.60&&s.lng<101.89)).sort((a,b)=>{
    const priority=(s:Station)=>s.name.includes("Mama M6")?0:s.name.includes("บายพาสโคราช")?1:s.sources.includes("egat-station")?2:s.sources.includes("pea-description")?3:4;
    return priority(a)-priority(b)||a.name.localeCompare(b.name,"th");
  }),[stations,baseSettings.entry]);
  const after = useMemo(()=>stations.filter(s=>s.lat>14.51&&s.lat<14.83&&s.lng>101.20&&s.lng<101.65).sort((a,b)=>{
    const priority=(s:Station)=>s.name.includes("PT ปากช่อง 2")?0:s.name.includes("PT ปากช่อง 3")?1:s.sources.includes("pea-description")?2:3;
    return priority(a)-priority(b);
  }),[stations]);
  const settings: Settings = useMemo(()=>({ ...baseSettings,
    mainId:baseSettings.mainId||before[0]?.id||"",backupId:baseSettings.backupId||before.find(s=>s.id!==before[0]?.id&&s.operator!==before[0]?.operator)?.id||before[1]?.id||"",
    afterId:baseSettings.afterId||after[0]?.id||"",afterBackupId:baseSettings.afterBackupId||after.find(s=>s.id!==after[0]?.id&&s.operator!==after[0]?.operator)?.id||after[1]?.id||"",
  }),[baseSettings,before,after]);
  const batteryEvent=latestBattery(events), battery=batteryOf(batteryEvent);
  const learned=useMemo(()=>learnedConsumption(events),[events]);
  // A slow-road sample must not lower the motorway planning floor.
  const rate=Math.max(learned?.rate ?? 0, settings.consumption);
  const plan=motorwayPlan(settings,battery,rate);
  const chargingOpen=activeChargingSession(events);
  if (chargingOpen) plan.ready=false;
  const notice=m6Notice(settings.date);
  const planStopsValid = [settings.mainId,settings.backupId,settings.afterId,settings.afterBackupId].every(id=>stations.some(s=>s.id===id)) && new Set([settings.mainId,settings.backupId,settings.afterId,settings.afterBackupId]).size===4;
  const batteryOld=!!batteryEvent && (clock-Date.parse(batteryEvent.at)>30*60_000 || Date.parse(batteryEvent.at)-clock>120000);
  const main=stations.find(s=>s.id===settings.mainId), backup=stations.find(s=>s.id===settings.backupId), afterMain=stations.find(s=>s.id===settings.afterId), afterBackup=stations.find(s=>s.id===settings.afterBackupId);
  const reference=position??REFERENCE;
  const nearest=useMemo(()=>[...stations].sort((a,b)=>distance(reference,a)-distance(reference,b)).slice(0,5),[stations,reference]);
  const nearestLeg=useMemo(()=>[...stations].sort((a,b)=>distance(reference,a)-distance(reference,b))[0]?.leg??0,[stations,reference]);
  const listed=useMemo(()=>{
    let list=filter==="before"?before:filter==="near"?nearest:filter==="after"?after:stations.filter(s=>s.leg>=nearestLeg&&distance(reference,s)<=ahead);
    if(operator!=="all") list=list.filter(s=>s.operator===operator);
    if(search.trim()) list=list.filter(s=>(s.name+" "+s.address+" "+operatorName(s.operator)).toLowerCase().includes(search.toLowerCase().trim()));
    return list;
  },[filter,before,nearest,after,stations,nearestLeg,reference,ahead,operator,search]);
  const batteryEstimate=useMemo(()=>estimatedBatteryAt(events,position,settings,rate),[events,position,settings,rate]);
  const unavailableIds=useMemo(()=>stations.filter(station=>{const fresh=statuses.filter(s=>s.stationId===station.id&&online&&clock>=Date.parse(s.receivedAt)&&clock-Date.parse(s.receivedAt)<120000);return fresh.length>0&&fresh.every(s=>["faulted","offline","closed","maintenance","unavailable"].includes(s.state));}).map(s=>s.id),[stations,statuses,online,clock]);
  const itinerary=useMemo(()=>position&&batteryEstimate.current!=null?chargingItinerary(stations,position,batteryEstimate.current,settings,rate,unavailableIds):null,[stations,position,batteryEstimate.current,settings,rate,unavailableIds]);
  const routeStops=useMemo(()=>position?stationsAhead(stations,position,routeAhead,settings.roadFactor??1.3):[],[stations,position,settings.roadFactor,routeAhead]);
  const aheadStations=useMemo(()=>position?stationsAhead(stations,position,ahead,settings.roadFactor??1.3).map(stop=>stop.station):[],[stations,position,settings.roadFactor,ahead]);
  const routeOffTrack=position?routeProjection(position).crossTrack>30:false;
  const statusIds=useMemo(()=>[...new Set([...(["m6","stations"].includes(tab)?[settings.mainId,settings.backupId,settings.afterId,settings.afterBackupId]:[]),...(tab==="nearby"?nearest.map(s=>s.id):[]),...(chargingOpen?.stationId?[chargingOpen.stationId]:[]),...(tab==="battery"?(itinerary?.stops.flatMap(s=>[s.station.id,...(s.backup?[s.backup.id]:[])])??[]):[]),...(tab==="route"?routeStops.slice(0,pageLimit).map(s=>s.station.id):[]),...(tab==="stations"?listed.slice(0,15).map(s=>s.id):[]),...(selected?[selected.id]:[])].filter(Boolean))].slice(0,30).sort().join(","),[settings.mainId,settings.backupId,settings.afterId,settings.afterBackupId,nearest,tab,listed,selected,itinerary,chargingOpen?.stationId,routeStops,pageLimit]);

  const sync = useCallback(async()=>{
    if (syncInFlight.current) return;
    if (!navigator.onLine) {setSyncLabel("ออฟไลน์ · รอส่งเมื่อมีเน็ต");return;}
    syncInFlight.current=true;
    setSyncBusy(true);
    const credential=token;
    try {
      const data=await syncTrip(eventsRef.current,acknowledged.current,credential);
      if(tokenRef.current!==credential)return;
      acknowledged.current=data.acknowledged;
      const merged=mergeEvents(eventsRef.current,data.events);
      if(JSON.stringify(merged)!==JSON.stringify(eventsRef.current)){eventsRef.current=merged;setEvents(merged);}
      if(merged.some(event=>!data.acknowledged.has(event.id)))setSyncRetry(n=>n+1);
      setLastSynced(new Date().toISOString());
      setSyncLabel(merged.some(event=>!data.acknowledged.has(event.id))?"มีรายการใหม่ · รอส่งขึ้นเว็บ":"บันทึกบนเว็บแล้ว · ข้อมูลทริปตรงกัน");
    } catch(e) {if(tokenRef.current===credential)setSyncLabel(e instanceof Error?e.message:"เซิร์ฟเวอร์ไม่ตอบ · ข้อมูลยังอยู่ในเครื่อง");}
    finally {syncInFlight.current=false;setSyncBusy(false);}
  },[token]);
  useEffect(()=>{acknowledged.current=new Set();setLastSynced("");},[token]);
  useEffect(()=>{ if(!ready||!online)return;const timer=setTimeout(()=>void sync(),1500);return()=>clearTimeout(timer); },[ready,online,token,sync,events.length,syncRetry]);
  useEffect(()=>{
    if(!ready)return;
    if(!online){setSyncLabel("ออฟไลน์ · เก็บในเครื่อง รอส่งเมื่อมีเน็ต");return;}
    const refresh=()=>{if(!document.hidden)void sync();};
    const timer=setInterval(refresh,settings.lowData?120_000:60_000);
    window.addEventListener("focus",refresh);
    document.addEventListener("visibilitychange",refresh);
    return()=>{clearInterval(timer);window.removeEventListener("focus",refresh);document.removeEventListener("visibilitychange",refresh);};
  },[ready,online,settings.lowData,sync]);

  function saveToken(value: string, remember: boolean) {
    setToken(value);setRememberToken(remember);
    try {
      sessionStorage.setItem("ev-server-token",value);
      if(remember)localStorage.setItem("ev-server-token",value);
      else localStorage.removeItem("ev-server-token");
    } catch {setMessage("จำรหัสในเครื่องไม่ได้ กรอกใหม่เมื่อเปิดเว็บครั้งถัดไป");}
  }
  useEffect(()=>{
    if(!online||!statusIds)return;
    let active=true;
    const update=async()=>{
      if(document.hidden)return;
      try {
        const res=await fetch(`/api/status?ids=${encodeURIComponent(statusIds)}`,{signal:AbortSignal.timeout(9000)});if(!res.ok)return;
        const result=await res.json() as StatusResponse;
        if(active&&Array.isArray(result.connectors)) setStatuses(old=>{
          const map=new Map(old.map(s=>[s.connectorId,s]));for(const s of result.connectors)map.set(s.connectorId,s);return [...map.values()];
        });
      } catch {}
    };
    const first=setTimeout(()=>void update(),1000);const interval=setInterval(()=>void update(),settings.lowData?120_000:60_000);
    return()=>{active=false;clearTimeout(first);clearInterval(interval);};
  },[online,statusIds,settings.lowData,refreshKey]);

  useEffect(()=>{ if(ready&&statuses.length) {try {localStorage.setItem("ev-status-v1",JSON.stringify(statuses));}catch{}} },[statuses,ready]);

  function addEvent(event: TripEvent) {
    const next=mergeEvents([event],eventsRef.current);
    try {localStorage.setItem(STORAGE,JSON.stringify({schemaVersion:1,events:next}));setStorageFailed(false);}
    catch {setStorageFailed(true);setMessage("บันทึกในเครื่องไม่ได้ โปรดส่งออกสำรอง และลองซิงก์เซิร์ฟเวอร์");}
    setClock(Date.now());eventsRef.current=next;setEvents(next);setSyncLabel("บันทึกในเครื่อง · รอสำรอง");
    if(event.kind!=="settings")setRefreshKey(n=>n+1);
  }
  function updateSettings(patch: Partial<Settings>) {
    const invalidate=Object.keys(patch).some(k=>["mainId","backupId","afterId","afterBackupId","distanceKm","backupExtraKm","entry"].includes(k));
    addEvent({id:crypto.randomUUID(),at:new Date().toISOString(),kind:"settings",settings:{...settings,...(invalidate?{distanceConfirmed:false}:{}),...patch}});
  }
  function locate() {
    lastNearbyQuery.current=null;
    if(!navigator.geolocation){setMessage("เบราว์เซอร์ไม่รองรับตำแหน่ง เลือกจุดอ้างอิงในตั้งค่าได้");return;}
    setLocationBusy(true);
    navigator.geolocation.getCurrentPosition(p=>{setPosition({lat:p.coords.latitude,lng:p.coords.longitude});setPositionLabel("ตำแหน่ง GPS");setWatchLocation(true);setLocationBusy(false);},()=>{setLocationBusy(false);setMessage("รับตำแหน่งไม่ได้ ใช้ HTTPS และอนุญาตตำแหน่ง หรือเลือกจุดอ้างอิงในตั้งค่า");},{enableHighAccuracy:false,timeout:12000,maximumAge:60000});
  }
  useEffect(()=>{if(!requestedLocation.current){requestedLocation.current=true;locate();}},[]);
  useEffect(()=>{
    if(!watchLocation||!navigator.geolocation)return;
    const id=navigator.geolocation.watchPosition(p=>{
      const next={lat:p.coords.latitude,lng:p.coords.longitude};
      setPosition(old=>!old||distance(old,next)>.1?next:old);setPositionLabel("ตำแหน่ง GPS");
    },()=>{}, {enableHighAccuracy:false,maximumAge:30000,timeout:15000});
    return()=>navigator.geolocation.clearWatch(id);
  },[watchLocation]);
  useEffect(()=>{if(position){try{localStorage.setItem("ev-position-v1",JSON.stringify(position));}catch{}}},[position]);
  useEffect(()=>{
    if(!position||!online){if(!online)setNearbyBasis("ข้อมูลออฟไลน์");return;}
    const previous=lastNearbyQuery.current;
    if(previous&&(distance(previous.point,position)<.5||Date.now()-previous.at<(settings.lowData?120000:60000)))return;
    let active=true;const controller=new AbortController();
    setNearbyUpdating(true);
    const point={...position};
    fetch(`/api/nearby?lat=${point.lat.toFixed(5)}&lng=${point.lng.toFixed(5)}`,{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(7000)])})
      .then(async res=>{if(!res.ok)throw new Error();return res.json();})
      .then(data=>{
        if(!active||!Array.isArray(data.stations))return;
        setStations(old=>[...new Map([...old,...data.stations].map((s:Station)=>[s.id,s])).values()]);
        setNearbyBasis("สารบบทั่วประเทศ");lastNearbyQuery.current={point,at:Date.now()};
        try{const old=JSON.parse(localStorage.getItem("ev-nearby-v1")??"[]");const records=[...new Map([...data.stations,...(Array.isArray(old)?old:[])].map((s:Station)=>[s.id,s])).values()].slice(0,60);localStorage.setItem("ev-nearby-v1",JSON.stringify(records));}catch{}
      }).catch(()=>{if(active)setNearbyBasis("ข้อมูลในเครื่อง");}).finally(()=>{if(active)setNearbyUpdating(false);});
    return()=>{active=false;controller.abort();};
  },[position,online,clock,settings.lowData]);
  function choosePosition(key: string) {
    const points:Record<string,{point:Point;label:string}>={nongbua:{point:REFERENCE,label:"อ้างอิงเมืองหนองบัวลำภู"},kku:{point:{lat:16.473,lng:102.823},label:"อ้างอิง มข."},korat:{point:{lat:15.01,lng:102.06},label:"อ้างอิงโคราช"},pakchong:{point:{lat:14.66,lng:101.42},label:"อ้างอิงปากช่อง"}};
    if(points[key]){lastNearbyQuery.current=null;setWatchLocation(false);setPosition(points[key].point);setPositionLabel(points[key].label);}
  }
  function beginCharge(station: Station | "manual") {
    setSelected(null);setEditCharge(chargingOpen?(stations.find(s=>s.id===chargingOpen.stationId)??"manual"):station);
  }
  async function saveOffline() {
    setOfflineBusy(true);
    try {
      if(!("serviceWorker" in navigator))throw new Error("เบราว์เซอร์ไม่รองรับการเก็บหน้าออฟไลน์ โปรดส่งออก JSON ไว้ก่อน");
      const registration=await navigator.serviceWorker.ready;
      const worker=registration.active;if(!worker)throw new Error("ระบบออฟไลน์ยังไม่พร้อม ลองโหลดหน้าใหม่");
      const urls=performance.getEntriesByType("resource").map(r=>r.name).filter(u=>u.startsWith(location.origin+"/_next/static/"));
      await new Promise<void>((resolve,reject)=>{
        const channel=new MessageChannel();const timer=setTimeout(()=>reject(new Error("ดาวน์โหลดไม่ครบ โปรดลองอีกครั้งเมื่อสัญญาณดี")),25000);
        channel.port1.onmessage=e=>{clearTimeout(timer);e.data.ok?resolve():reject(new Error(e.data.error));};
        worker.postMessage({type:"SAVE_OFFLINE",urls},[channel.port2]);
      });
      localStorage.setItem("ev-offline-ready","yes");setOfflineSaved(true);setMessage("เก็บหน้าเว็บและรายการสถานีครบแล้ว เปิดซ้ำได้เมื่อเน็ตขาด สถานะตู้จะเป็นข้อมูลที่บันทึกไว้");
    } catch(e){setMessage(e instanceof Error?e.message:"ดาวน์โหลดไม่สำเร็จ");}
    finally {setOfflineBusy(false);}
  }
  function exportTrip() {
    const url=URL.createObjectURL(new Blob([JSON.stringify({schemaVersion:1,events},null,2)],{type:"application/json"}));
    const a=document.createElement("a");a.href=url;a.download=`ev-trip-${new Date().toISOString().slice(0,10)}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  async function importTrip(file?: File) {
    if(!file)return;
    try {
      if(file.size>1_000_000)throw new Error("ไฟล์ใหญ่เกิน 1 MB");
      const data=JSON.parse(await file.text());
      if(data.schemaVersion!==1||!Array.isArray(data.events)||data.events.length>2000||!data.events.every(validEvent))throw new Error("รูปแบบไฟล์ไม่ถูกต้อง ข้อมูลเดิมยังอยู่");
      const merged=mergeEvents(data.events,eventsRef.current);localStorage.setItem(STORAGE,JSON.stringify({schemaVersion:1,events:merged}));setStorageFailed(false);setEvents(merged);setMessage("นำเข้าและรวมรายการแล้ว ไม่ลบประวัติเดิม");
    } catch(e){setMessage(e instanceof Error?e.message:"นำเข้าไม่สำเร็จ");}
    if(fileInput.current)fileInput.current.value="";
  }
  useEffect(()=>{
    if(selected||editBattery||editCharge){setFormError("");dialog.current?.showModal();}else dialog.current?.close();
  },[selected,editBattery,editCharge]);
  function closeDialog(){setSelected(null);setEditBattery(false);setEditCharge(null);}
  function saveBattery(form: FormData) {
    const value=String(form.get("battery")??"");const odo=String(form.get("odometer")??"");
    const event:TripEvent={id:crypto.randomUUID(),at:new Date().toISOString(),kind:"battery",battery:Number(value),...(position?{lat:position.lat,lng:position.lng}:{}),...(odo?{odometer:Number(odo)}:{})};
    if(!value||!validEvent(event)){setFormError("กรอกแบต 0–100% และเลขไมล์ที่ถูกต้อง");return;}
    if(odo&&batteryEvent?.odometer!=null&&Number(odo)<batteryEvent.odometer){setFormError("เลขไมล์น้อยกว่ารายการล่าสุด กรุณาตรวจอีกครั้ง");return;}
    addEvent(event);closeDialog();setMessage("บันทึกแบตแล้ว แผนชาร์จคำนวณใหม่ให้แล้ว");
  }
  function saveCharge(form: FormData) {
    if (form.get("action")==="start") {
      const value=String(form.get("before")??""), odo=String(form.get("odometer")??"");
      const event:TripEvent={id:crypto.randomUUID(),at:new Date().toISOString(),kind:"battery",battery:Number(value),note:"เริ่มชาร์จ",...(editCharge&&editCharge!=="manual"?{lat:editCharge.lat,lng:editCharge.lng}:position?{lat:position.lat,lng:position.lng}:{}),stationId:editCharge&&editCharge!=="manual"?editCharge.id:undefined,stationName:editCharge&&editCharge!=="manual"?editCharge.name:String(form.get("stationName")??"จุดชาร์จที่บันทึกเอง"),...(odo?{odometer:Number(odo)}:{})};
      if(!value||!validEvent(event)){setFormError("กรอกแบตก่อนชาร์จ 0–100% และเลขไมล์ให้ถูกต้อง");return;}
      if(event.odometer!=null&&batteryEvent?.odometer!=null&&event.odometer<batteryEvent.odometer){setFormError("เลขไมล์น้อยกว่ารายการล่าสุด กรุณาตรวจอีกครั้ง");return;}
      addEvent(event);if(editCharge&&editCharge!=="manual"){setPosition({lat:editCharge.lat,lng:editCharge.lng});setPositionLabel("จุดที่เช็กอินล่าสุด");}closeDialog();setMessage("เช็กอินก่อนชาร์จแล้ว เมื่อเสร็จให้บันทึกแบตหลังชาร์จ");return;
    }
    if(!chargingOpen){setFormError("กรุณาเช็กอินก่อนเริ่มชาร์จ");return;}
    const beforeValue=String(chargingOpen.battery??""),afterValue=String(form.get("after")??"");
    const event:TripEvent={id:crypto.randomUUID(),at:new Date().toISOString(),kind:"charge",before:Number(beforeValue),after:Number(afterValue),sessionId:chargingOpen.id,stationId:chargingOpen.stationId,stationName:chargingOpen.stationName,...(chargingOpen.lat!=null&&chargingOpen.lng!=null?{lat:chargingOpen.lat,lng:chargingOpen.lng}:{})};
    for(const [field,key] of [["odometer","odometer"],["energy","energy"],["cost","cost"]] as const){const v=String(form.get(field)??"");if(v)event[key]=Number(v);}
    if(!beforeValue||!afterValue||!validEvent(event)){setFormError("ตรวจแบตก่อน/หลังชาร์จ (0–100%) แบตหลังต้องไม่น้อยกว่าก่อน และตัวเลขต้องไม่ติดลบ");return;}
    if(event.odometer!=null&&batteryEvent?.odometer!=null&&event.odometer<batteryEvent.odometer){setFormError("เลขไมล์น้อยกว่ารายการล่าสุด กรุณาตรวจอีกครั้ง");return;}
    addEvent(event);if(event.lat!=null&&event.lng!=null){setPosition({lat:event.lat,lng:event.lng});setPositionLabel("จุดที่ชาร์จล่าสุด");}closeDialog();setTab("battery");setMessage("อัปเดตแบตและจัดจุดแวะถัดไปใหม่แล้ว");
  }
  function stateFor(station: Station) {
    const items=statuses.filter(s=>s.stationId===station.id);
    const fresh=items.filter(s=>online&&clock-Date.parse(s.receivedAt)<120_000&&clock>=Date.parse(s.receivedAt));
    if(fresh.some(s=>s.state==="available"))return {text:`รายงานว่าง ${fresh.filter(s=>s.state==="available").length} หัว`,tone:"good"};
    if(fresh.some(s=>["charging","preparing","finishing","reserved"].includes(s.state)))return {text:"กำลังใช้ / ไม่พร้อม",tone:"warn"};
    if(fresh.length)return {text:"ไม่พร้อมใช้งาน",tone:"bad"};
    return {text:items.length?"สถานะเก่า · ตรวจอีกครั้ง":"ยังไม่มีสถานะสด",tone:"muted"};
  }
  function stationPrice(station: Station) {
    const prices=station.connectors.map(c=>c.price).filter((p):p is number=>p!==null&&p>0);
    if(prices.length)return `฿${format(Math.min(...prices),2)}/kWh`;
    if(station.operator==="pea")return "ดูเรท PEA ตามขนาดเครื่อง";
    return "ตรวจราคาในแอป";
  }
  function stationRow(station: Station, planned = false) {
    const state=stateFor(station);
    const powers=station.connectors.map(c=>c.powerKw).filter((p):p is number=>p!==null);
    return <article className="station-row" key={station.id}>
      <OperatorLogo operator={station.operator}/>
      <div className="station-info"><button className="station-name" onClick={()=>setSelected(station)}>{station.name}</button><div className="station-meta">CCS2{powers.length?` · สูงสุด ${format(Math.max(...powers))} kW`:" · ไม่ระบุกำลัง"}<span> · {stationPrice(station)}</span></div><div className="station-foot"><span className={`status-dot ${state.tone}`}>{state.text}</span>{position&&!planned&&<span>{format(distance(position,station),1)} กม. เส้นตรง</span>}</div>{!planned&&position&&battery!=null&&distance(position,station)*rate*(1+settings.margin/100)>battery-settings.reserve&&<p className="reach-warning">แบตอาจไม่พอถึงจุดนี้พร้อมสำรอง แม้คิดแค่ระยะเส้นตรง</p>}<div className="station-quick-actions"><a href={roadLink(station)} target="_blank" rel="noreferrer"><Icon name="route" size={15}/>นำทาง</a><button onClick={()=>beginCharge(station)}><Icon name="bolt" size={15}/>{chargingOpen?.stationId===station.id?"ชาร์จเสร็จ":"เช็กอิน"}</button></div></div>
      <button className="icon-button station-open" aria-label={`ดูรายละเอียด ${station.name}`} onClick={()=>setSelected(station)}><Icon name="arrow"/></button>
    </article>;
  }
  const chargingEvents=events.filter(e=>e.kind==="charge");
  const totalCost=chargingEvents.reduce((sum,e)=>sum+(e.cost??0),0);
  const viewStations=(next:string)=>{setFilter(next);setPageLimit(15);setTab(next==="near"?"nearby":next==="ahead"?"route":"stations");window.scrollTo({top:0,behavior:"instant"});};

  return <div className="app-shell">
    <aside className="sidebar"><a className="brand" href="/" aria-label="แวะชาร์จ หน้าหลัก"><span className="brand-symbol"><Icon name="bolt" size={24}/></span><span>แวะชาร์จ<small>ไปต่ออย่างมีแผน</small></span></a><nav aria-label="เมนูหลัก">{nav.map(n=><button key={n.id} className={tab===n.id?"nav-item active":"nav-item"} onClick={()=>{setTab(n.id);window.scrollTo({top:0,behavior:"instant"});}}><Icon name={n.icon}/>{n.text}{n.id==="history"&&chargingEvents.length>0&&<span className="nav-count">{chargingEvents.length}</span>}</button>)}</nav><div className="sidebar-trip"><span className="mini-label">ทริปของคุณ</span><p>หนองบัวลำภู<br/><span>ผ่าน มหาวิทยาลัยขอนแก่น</span><br/>ราชมังคลากีฬาสถาน</p><div className="vehicle"><Icon name="battery"/>NETA V · Gen 1</div></div><div className="sidebar-bottom"><Icon name={online?"wifi":"download"}/><span>{online?"เชื่อมต่ออินเทอร์เน็ต":"ใช้งานออฟไลน์"}<small>{settings.lowData?"โหมดประหยัดเน็ต":"อัปเดตสถานะทุก 1 นาที"}</small></span></div></aside>
    <div className="app-main"><header className="topbar"><a className="mobile-brand" href="/"><Icon name="bolt"/>แวะชาร์จ</a><span className="desktop-breadcrumb">ทริปส่วนตัว <span>/</span> หนองบัวลำภู → กรุงเทพฯ</span><div className="topbar-right"><span className={`connection ${online?"":"offline"}`}><span/>{online?(settings.lowData?"ประหยัดเน็ต":"ออนไลน์"):"ออฟไลน์"}</span><button className="icon-button" aria-label="เปิดตั้งค่า" onClick={()=>setTab("settings")}><Icon name="settings"/></button></div></header>
      <main id="main-content">
        {message&&<div className="toast" role="status"><span>{message}</span><button className="icon-button" aria-label="ปิดข้อความ" onClick={()=>setMessage("")}><Icon name="close" size={16}/></button></div>}
        {storageFailed&&<div className="error-banner" role="alert">พื้นที่บันทึกมีปัญหา กรุณาส่งออก JSON สำรอง <button onClick={exportTrip}>ส่งออกตอนนี้</button></div>}
        {chargingOpen&&<div className="charging-banner"><span><Icon name="bolt"/><strong>กำลังชาร์จ · {chargingOpen.stationName||"จุดที่เช็กอิน"}</strong></span><button className="button primary" onClick={()=>setEditCharge(stations.find(s=>s.id===chargingOpen.stationId)??"manual")}>ชาร์จเสร็จ</button></div>}
        {dataError&&<div className="error-banner" role="alert">{dataError}<button onClick={()=>location.reload()}>โหลดใหม่</button></div>}
                {["nearby","route","battery","m6","stations"].includes(tab)&&<>
          <div className="page-heading discovery-heading"><div><h1>{tab==="nearby"?"แวะชาร์จใกล้คุณ":tab==="route"?"จุดชาร์จข้างหน้าตามเส้นทาง":tab==="battery"?"แบตเท่านี้ แวะไหนต่อ?":"เตรียมตัวก่อนขึ้นด่าน"}</h1><p>หนองบัวลำภู → มข. → ราชมังฯ · NETA V Gen 1</p></div><button className="icon-button" onClick={()=>setTab("history")} aria-label="ดูประวัติการชาร์จ"><Icon name="history"/></button></div>
          <div className="journey-bar"><button className="journey-battery" onClick={()=>setEditBattery(true)}><Icon name="battery"/><span><strong>{battery==null?"กรอกแบตตอนนี้":`แบตล่าสุด ${format(battery)}%`}</strong><small>{batteryEvent?`${time(batteryEvent.at)}${batteryOld?" · ควรอัปเดต":""}`:"แตะเพื่อเริ่มแผนชาร์จ"}</small></span><span className="edit-pill">อัปเดต</span></button><button className="journey-location" onClick={locate} disabled={locationBusy}><Icon name="locate"/><span>{locationBusy?"กำลังหาตำแหน่ง…":position?positionLabel:"ใช้ตำแหน่งฉัน"}</span></button></div>
          <div className="journey-tabs" role="tablist" aria-label="เลือกวิธีหาสถานีชาร์จ">{[{id:"nearby",text:"ใกล้ฉัน 5 จุด",icon:"pin"},{id:"route",text:"ตามเส้นทาง",icon:"route"},{id:"battery",text:"วางแผนจากแบต",icon:"battery"},{id:"m6",text:"ก่อนขึ้นด่าน",icon:"route"}].map(item=><button key={item.id} id={`tab-${item.id}`} role="tab" aria-selected={tab===item.id||(tab==="stations"&&item.id==="m6")} aria-controls={`panel-${item.id}`} tabIndex={tab===item.id||(tab==="stations"&&item.id==="m6")?0:-1} className={tab===item.id||(tab==="stations"&&item.id==="m6")?"active":""} onClick={()=>setTab(item.id as Tab)} onKeyDown={e=>{if(e.key!=="ArrowRight"&&e.key!=="ArrowLeft")return;e.preventDefault();const ids:Tab[]=["nearby","route","battery","m6"];const i=ids.indexOf(item.id as Tab);const next=ids[(i+(e.key==="ArrowRight"?1:ids.length-1))%ids.length];setTab(next);document.getElementById(`tab-${next}`)?.focus();}}><Icon name={item.icon} size={18}/>{item.text}</button>)}</div>
        </>}
        {tab==="nearby"&&<section role="tabpanel" id="panel-nearby" aria-labelledby="tab-nearby">
          {!position?<div className="location-welcome"><span className="welcome-icon"><Icon name="locate" size={30}/></span><h2>{locationBusy?"กำลังหาสถานีใกล้คุณ":"ใช้ตำแหน่งเพื่อหาจุดชาร์จใกล้สุด"}</h2><p>{locationBusy?"อนุญาตตำแหน่งในเบราว์เซอร์ แล้วจะแสดง 5 จุดให้ทันที":"หากไม่สะดวกเปิด GPS เลือกพื้นที่อ้างอิงได้ด้านล่าง"}</p><button className="button primary" onClick={locate} disabled={locationBusy}>{locationBusy?"กำลังรับตำแหน่ง…":"อนุญาต / ลองรับตำแหน่งอีกครั้ง"}</button><label>หรือเลือกพื้นที่อ้างอิง<select aria-label="เลือกพื้นที่อ้างอิงหน้าแรก" defaultValue="" onChange={e=>choosePosition(e.target.value)}><option value="" disabled>เลือกพื้นที่</option><option value="nongbua">เมืองหนองบัวลำภู</option><option value="kku">มหาวิทยาลัยขอนแก่น</option><option value="korat">โคราช</option><option value="pakchong">ปากช่อง</option></select></label></div>:<>
            <div className="nearby-heading"><h2>5 จุดใกล้สุด</h2><span>{nearbyUpdating?"ตรวจจุดใกล้สุด…":nearbyBasis} · ระยะเส้นตรง</span></div>
            <div className="station-list nearby-list">{nearest.map(s=>stationRow(s))}{!stations.length&&<div className="empty-state">กำลังโหลดรายการสถานี…</div>}</div>
            <p className="fine-print">คัดจากสารบบสถานี CCS2 ที่เก็บไว้ ระยะเส้นตรงอาจต่างจากทางขับ กดนำทางตรวจทางเข้าและฝั่งถนน</p>
            <button className="next-plan-link" onClick={()=>setTab("battery")}><Icon name="battery"/><span><strong>อยากรู้ว่าต้องแวะที่ไหนต่อ?</strong><small>ใช้แบตล่าสุดจัดจุดแวะและจุดสำรองตลอดทริป</small></span><Icon name="arrow"/></button>
          </>}
          <div className="small-backup-row"><span><Icon name={online?"wifi":"download"} size={16}/>{online?"รายการอยู่ในเครื่อง · โหลดสถานะเท่าที่จำเป็น":"ออฟไลน์ · ใช้ข้อมูลที่เก็บไว้"}</span><button className="text-button" onClick={()=>void saveOffline()} disabled={offlineBusy||!online}>{offlineBusy?"กำลังเก็บ…":offlineSaved?"อัปเดตสำเนาออฟไลน์":"เก็บไว้ออฟไลน์"}</button></div>
        </section>}
        {tab==="route"&&<section role="tabpanel" id="panel-route" aria-labelledby="tab-route">
          <div className="route-distance"><h2>ดูจุดชาร์จข้างหน้า ภายใน</h2><div role="group" aria-label="ระยะข้างหน้าตามเส้นทาง">{[100,150,200].map(km=><button key={km} aria-pressed={routeAhead===km} className={routeAhead===km?"active":""} onClick={()=>{setRouteAhead(km);setPageLimit(15);}}>{km} กม.</button>)}</div><p>นับจากตำแหน่งที่เลือก ไปทาง มข. → โคราช → ราชมังฯ</p></div>
          {!position?<div className="empty-state"><Icon name="locate" size={32}/><h2>เลือกจุดเริ่มต้นเพื่อดูสถานีข้างหน้า</h2><p>ใช้ตำแหน่งฉัน หรือเลือกพื้นที่อ้างอิงในแท็บใกล้ฉัน ไม่ต้องกรอกแบตก็ดูได้</p><button className="button primary" onClick={locate} disabled={locationBusy}>{locationBusy?"กำลังรับตำแหน่ง…":"ใช้ตำแหน่งฉัน"}</button><button className="text-button" onClick={()=>setTab("nearby")}>เลือกพื้นที่อ้างอิงเอง</button></div>:routeOffTrack?<div className="empty-state"><h2>ตำแหน่งอยู่นอกแนวทริปที่เตรียมไว้</h2><p>ยังแสดงสถานีข้างหน้าของเส้นทางนี้ไม่ได้ ลองใช้จุดชาร์จใกล้ฉันก่อน</p><button className="button primary" onClick={()=>setTab("nearby")}>ดูจุดใกล้ฉัน</button></div>:<>
            <p className="fine-print route-estimate"><Icon name="alert" size={16}/>ใช้แนวทริปโดยประมาณ เผื่อระยะถนน {Math.round(((settings.roadFactor??1.3)-1)*100)}% ยังไม่ใช่ระยะขับจริง ต้องตรวจฝั่งถนน ทางอ้อม และทางเข้าในแผนที่</p>
            <div className="nearby-heading"><h2>{routeStops.length} จุด ภายในประมาณ {format(routeAhead)} กม.</h2><span>{positionLabel} · เรียงตามแนวทริป</span></div>
            <div className="route-station-list">{routeStops.slice(0,pageLimit).map((stop,index)=>{
              const arrival=batteryEstimate.current==null?null:batteryEstimate.current-stop.distanceKm*rate*(1+settings.margin/100);
              return <div className="route-station" key={stop.station.id}><div className="route-stop-distance"><span>{index+1}. อีกประมาณ <strong>{format(stop.distanceKm,1)} กม.</strong></span>{arrival!=null?<span className={arrival<settings.reserve?"negative":""}>{arrival<0?"แบตประเมินไม่พอถึง":`ถึงเหลือ ~${format(arrival)}%${arrival<settings.reserve?" · ต่ำกว่าแบตเผื่อ":""}`}</span>:<button className="text-button" onClick={()=>setEditBattery(true)}>กรอกแบตเพื่อประเมิน</button>}</div>{stationRow(stop.station,true)}</div>;
            })}</div>
            {!routeStops.length&&<div className="empty-state"><Icon name="pin" size={32}/><h2>ไม่พบจุดชาร์จข้างหน้าในระยะนี้</h2><p>{routeAhead<200?"ลองเลือก 150 หรือ 200 กม. หรือดู 5 จุดใกล้ฉัน":"อาจใกล้ปลายทาง หรือข้อมูลแนวทริปยังไม่ครอบคลุม ลองดู 5 จุดใกล้ฉัน"}</p><button className="button light" onClick={()=>setTab("nearby")}>ดูจุดใกล้ฉัน</button></div>}
            {routeStops.length>pageLimit&&<button className="button light full load-more" onClick={()=>setPageLimit(n=>n+15)}>แสดงเพิ่มอีก 15 แห่ง</button>}
            {batteryOld&&<p className="plan-warning">แบตที่บันทึกเกิน 30 นาทีแล้ว อัปเดตจากหน้าปัดก่อนใช้ค่าประเมิน</p>}
            <p className="fine-print">{online?"สถานะว่างเป็นข้อมูลขณะตรวจ ไม่รับประกันเมื่อไปถึง":"ออฟไลน์ · ใช้รายการที่เก็บไว้ สถานะสดยังตรวจไม่ได้"} · รายการนี้ยังไม่ได้คัดตามแบต ดูแผนแบตเพื่อจัดจุดแวะและจุดสำรอง</p>
            <button className="next-plan-link" onClick={()=>setTab("battery")}><Icon name="battery"/><span><strong>จัดจุดแวะจากแบตที่เหลือ</strong><small>ดูจุดแนะนำและจุดสำรองก่อนเดินทางต่อ</small></span><Icon name="arrow"/></button>
          </>}
        </section>}
        {tab==="battery"&&<section role="tabpanel" id="panel-battery" aria-labelledby="tab-battery">
          {battery==null?<div className="empty-state plan-empty"><Icon name="battery" size={34}/><h2>เริ่มจากแบตบนหน้าปัด</h2><p>กรอกครั้งเดียว แล้วดูจุดแวะต่อไปได้ ทุกครั้งที่ชาร์จเสร็จ แผนจะคำนวณใหม่ให้</p><button className="button primary" onClick={()=>setEditBattery(true)}>กรอกแบตตอนนี้</button></div>:!position?<div className="empty-state"><Icon name="locate" size={32}/><h2>มีแบตแล้ว ขอจุดเริ่มต้นอีกนิด</h2><p>ใช้ตำแหน่งปัจจุบัน หรือเลือกพื้นที่ในแท็บใกล้ฉัน เพื่อวางแผนข้างหน้า</p><button className="button primary" onClick={locate}>รับตำแหน่งฉัน</button><button className="text-button" onClick={()=>setTab("nearby")}>เลือกพื้นที่อ้างอิงเอง</button></div>:<>
            <div className="battery-plan-summary"><div><span>{batteryEstimate.estimated?"แบตประเมินระหว่างทาง":"แบตล่าสุดที่ใช้วางแผน"}</span><strong>{format(batteryEstimate.current??battery)}<small>%</small></strong><p>{batteryEstimate.estimated?`หักระยะประเมินจากแบตที่บันทึก ${format(battery)}% แล้ว`:`${positionLabel} · ${time(batteryEvent!.at)}`}</p></div><div className="plan-summary-meta"><span>ปลายทาง <strong>ราชมังฯ</strong></span><span>แบตเผื่อ <strong>{settings.reserve}%</strong></span><span>ชาร์จแต่ละจุดถึง <strong>{settings.chargeTarget??90}%</strong></span></div></div>
            {batteryOld&&<div className="plan-warning"><Icon name="alert"/><span>แบตที่บันทึกเกิน 30 นาทีแล้ว ควรอัปเดตจากหน้าปัดก่อนใช้แผน</span><button onClick={()=>setEditBattery(true)}>อัปเดต</button></div>}
            {chargingOpen&&<p className="plan-warning">กำลังชาร์จอยู่ แผนนี้เป็นข้อมูลก่อนชาร์จ กด “ชาร์จเสร็จ” เพื่อคำนวณจากแบตหลังชาร์จ</p>}
            <details className="plan-customize"><summary><Icon name="settings" size={17}/>ปรับแผนแบตและระยะที่ต้องการดู</summary><div className="plan-inputs"><label>ชาร์จเป้าหมายแต่ละจุด (%)<input aria-label="แบตเป้าหมายต่อจุด" type="number" min="50" max="100" value={settings.chargeTarget??90} onChange={e=>{const n=Number(e.target.value);if(n>=50&&n<=100)updateSettings({chargeTarget:n});}}/></label><label>แบตสำรอง (%)<input aria-label="แบตสำรองในแผน" type="number" min="10" max="50" value={settings.reserve} onChange={e=>{const n=Number(e.target.value);if(n>=10&&n<=50)updateSettings({reserve:n});}}/></label><label>ดูจุดในระยะประเมิน (กม.)<input aria-label="ระยะดูจุดชาร์จข้างหน้า" type="number" min="20" max="800" step="10" value={ahead} onChange={e=>setAhead(Math.max(20,Math.min(800,Number(e.target.value)||100)))}/></label><label>เผื่อระยะถนนจากแนวทริป (%)<input aria-label="เผื่อระยะถนน" type="number" min="0" max="100" value={Math.round(((settings.roadFactor??1.3)-1)*100)} onChange={e=>{const n=Number(e.target.value);if(n>=0&&n<=100)updateSettings({roadFactor:1+n/100});}}/></label></div><p>ระยะคำนวณจากแนวทริปโดยประมาณ เพิ่มเผื่อถนน {Math.round(((settings.roadFactor??1.3)-1)*100)}% และเผื่อกินแบต {settings.margin}% ใช้อัตรา {format(rate*100,1)} จุดเปอร์เซ็นต์/100 กม. ควรตรวจทางขับจริงก่อนออก</p></details>
            <div className="section-heading plan-stops-heading"><h2>{itinerary?.stops.length?"จุดแวะถัดไปตามแบตนี้":"ผลแผนจากแบตล่าสุด"}</h2><span className="estimate-label">ระยะและแบตเป็นค่าประเมิน</span></div>
            {itinerary?.reason==="off-route"?<div className="empty-state"><h2>ตำแหน่งอยู่นอกแนวทริปที่เตรียมไว้</h2><p>ยังประเมินจุดแวะตลอดทางนี้ไม่ได้ ใช้ 5 จุดใกล้ฉันก่อน</p><button className="button primary" onClick={()=>setTab("nearby")}>ดูจุดใกล้ฉัน</button></div>:itinerary?.reason==="no-reachable-stop"&&!itinerary.stops.length?<div className="plan-warning"><Icon name="alert"/><span>ยังไม่พบจุดข้างหน้าที่ไปถึงได้ตามแบตนี้ อย่าข้ามจุดใกล้ตัว ตรวจ 5 จุดใกล้ฉันหรือขอความช่วยเหลือ</span><button onClick={()=>setTab("nearby")}>ดูใกล้ฉัน</button></div>:<>
              {itinerary?.stops.map((stop,index)=><article className="planned-stop" key={stop.station.id}><div className="planned-stop-top"><span className="stop-number">{index+1}</span><div><h3>{index===0?"จุดถัดไปที่แนะนำ":"จากนั้นแวะจุดนี้"}</h3><p>{index===0?`จากตำแหน่งนี้ ประเมิน ${format(stop.distanceKm)} กม.`:`หลังชาร์จจุดก่อนหน้าถึง ${settings.chargeTarget??90}% · อีกประมาณ ${format(stop.distanceKm)} กม.`}</p></div><strong className={stop.arrivalPercent<settings.reserve?"negative":""}>ถึงเหลือ ~{format(stop.arrivalPercent)}%</strong></div>{stationRow(stop.station,true)}{stop.backup?<div className="planned-backup"><span><Icon name="route" size={16}/>ถ้าจุดนี้ใช้ไม่ได้</span><button onClick={()=>setSelected(stop.backup)}>{stop.backup.name}<Icon name="arrow" size={16}/></button><small>ไปต่อโดยไม่ชาร์จที่จุดหลัก คาดว่าเหลือ ~{format(stop.backupArrivalPercent??0)}%</small></div>:<div className="plan-warning"><Icon name="alert"/><span>ยังไม่มีจุดสำรองที่ถึงได้พร้อมแบตเผื่อ แนะนำหยุดตรวจจุดใกล้ตัวก่อนข้ามไปทางยาว</span></div>}</article>)}
              {itinerary?.canFinish&&<div className="plan-finish"><Icon name="check"/><div><strong>{itinerary.stops.length?"หลังแวะตามแผน คาดว่าไปต่อถึงปลายทางได้":"ตามระยะประเมิน แบตอาจพอถึงปลายทางโดยไม่แวะชาร์จ"}</strong><p>ยังต้องตรวจเส้นทางจริงและแบตจากหน้าปัด เผื่อรถติด ทางอ้อม และสถานีใช้ไม่ได้</p></div></div>}
              {itinerary?.reason==="no-reachable-stop"&&itinerary.stops.length>0&&<p className="plan-warning">หลังจุดสุดท้ายที่แสดง ยังไม่พบช่วงถัดไปที่แบตไปถึงตามข้อมูลนี้ โปรดเพิ่มจุดแวะหรือปรับแผนจากระยะขับจริง</p>}{itinerary?.reason==="more-stops-needed"&&<p className="fine-print">แสดงแผน 6 จุดแรก เมื่อเช็กอินและชาร์จเสร็จ ระบบจะวางช่วงถัดไปใหม่</p>}
            </>}
            <p className="fine-print">แผนใช้แนวทริปที่ดาวน์โหลดไว้ ไม่ใช่ระบบนำทางถนนจริง ไม่ยืนยันด่านเปิดหรือฝั่งทางเข้า และไม่รับประกันสถานีว่างเมื่อไปถึง</p>
            <details className="ahead-results"><summary>ดูสถานีอื่นข้างหน้า ภายในประมาณ {ahead} กม.</summary><div className="station-list">{aheadStations.slice(0,12).map(s=>stationRow(s))}{!aheadStations.length&&<p className="empty-inline">ไม่มีรายการในระยะที่เลือก ลองเพิ่มระยะในปรับแผน</p>}</div></details>
          </>}
        </section>}

        {tab==="m6"&&<div role="tabpanel" id="panel-m6" aria-labelledby="tab-m6">

          <div className="dashboard-grid"><div className="primary-column">
            <section className="motorway-panel" aria-labelledby="m6-title"><div className="panel-top"><span className="motorway-shield">M6</span><span className="panel-route">โคราช → ปากช่อง</span><span className="panel-number">ช่วงก่อนขึ้นทางยาว</span></div><h2 id="m6-title">จุดชาร์จนี้ ต้องแวะก่อนขึ้น</h2><p className="panel-description">เตรียมจุดหลักและสำรองก่อนเข้าด่าน<br/>อย่านับว่าจะมีตู้ชาร์จระหว่างทาง</p><p className="panel-scope">แผนนี้เริ่มเมื่อออกจากจุดชาร์จก่อนขึ้น M6</p><div className="charge-target"><div><span>แบตขาออกที่แนะนำ</span><strong>{plan.required>100?">100":plan.required}<small>%</small></strong></div><div className="target-context"><span>รวมแบตเผื่อ {settings.reserve}%</span><span>เผื่อการกินแบตเพิ่ม {settings.margin}%</span><span>คิดถึงจุดสำรองหลังลงด่าน</span></div></div><div className={`readiness ${plan.impossible?"danger":plan.ready&&planStopsValid&&!batteryOld?"ok":""}`}><Icon name={plan.ready&&planStopsValid&&!batteryOld?"check":"alert"}/><div><strong>{plan.impossible?"ระยะนี้เกินแผนแบตเต็ม ต้องเพิ่มจุดชาร์จ":battery==null?"บันทึกแบตล่าสุดก่อนวางแผน":chargingOpen?"กำลังชาร์จ · บันทึกแบตหลังชาร์จก่อนออก":batteryOld?"แบตล่าสุดเกิน 30 นาที โปรดอัปเดต":!planStopsValid?"เลือกจุดหลักและสำรองให้เป็นคนละสถานี":!settings.distanceConfirmed?"ยังต้องยืนยันระยะขับจริง":plan.ready?"แบตตามแผนเพียงพอโดยประมาณ":`ควรชาร์จเพิ่มก่อนออกจากจุดนี้`}</strong><span>{!settings.distanceConfirmed?"ระยะที่ยังไม่ยืนยันเป็นสมมติฐาน แก้ไขจากแผนที่ก่อนใช้งาน":`คำนวณจากจุดชาร์จก่อนขึ้น ถึงจุดหลังลง ${settings.distanceKm} กม. + จุดสำรองอีก ${settings.backupExtraKm} กม.`}</span></div></div><button className="button panel-button" onClick={()=>viewStations("before")}>เลือกจุดชาร์จก่อนขึ้น M6<Icon name="arrow"/></button></section>
            <section className="section-block"><div className="section-heading"><h2>แผนแวะก่อนเข้าด่าน</h2><button className="text-button" onClick={()=>viewStations("before")}>ดูทั้งหมด<Icon name="arrow" size={16}/></button></div><p className="section-description">จุดแนะนำให้ตรวจทางเข้าออก · โคราช / สีคิ้ว</p><div className="stop-plan"><div className="stop-label"><span className="stop-symbol">A</span><strong>จุดหลัก</strong><span>ชาร์จก่อนเข้าด่าน</span></div>{main?stationRow(main):<p className="empty-inline">กำลังโหลดรายการสถานี…</p>}<div className="stop-label secondary"><span className="stop-symbol">B</span><strong>จุดสำรองก่อนขึ้น</strong><span>ตู้เต็มหรือเสีย ให้เปลี่ยนจุด</span></div>{backup?stationRow(backup):null}</div><p className="fine-print"><Icon name="alert" size={15}/>เป็นจุดในพื้นที่เตรียมชาร์จ ยังไม่ยืนยันฝั่งถนนและทางเข้าด่าน กดนำทางตรวจเส้นทางก่อนเลือก</p></section>
            <section className="section-block"><div className="section-heading"><h2>หลังลงด่าน ก็มีแผนต่อ</h2><button className="text-button" onClick={()=>viewStations("after")}>เปลี่ยนจุด<Icon name="arrow" size={16}/></button></div>{afterMain&&stationRow(afterMain)}{afterBackup&&<div className="after-backup"><span>ถ้าจุดแรกใช้ไม่ได้</span><button onClick={()=>setSelected(afterBackup)}>{afterBackup.name}<Icon name="arrow" size={16}/></button></div>}<div className="arrival-summary"><div><span>ถึงจุดแรก คาดว่าเหลือ</span><strong>{plan.arrival==null?"—":`${format(Math.max(0,plan.arrival))}%`}</strong></div><div><span>ถึงจุดสำรอง คาดว่าเหลือ</span><strong className={plan.backupArrival!=null&&plan.backupArrival<settings.reserve?"negative":""}>{plan.backupArrival==null?"—":`${format(Math.max(0,plan.backupArrival))}%`}</strong></div></div><p className="fine-print">เป็นการคาดการณ์จากแบตล่าสุดเสมือนเป็นแบตขาออกจากจุดชาร์จก่อนขึ้น ไม่ใช่ระยะวิ่งที่รับประกัน</p></section>
          </div><aside className="secondary-column">
            <section className="battery-panel"><div className="section-heading"><h2>แบตล่าสุดของคุณ</h2><Icon name="battery"/></div><div className="battery-value">{battery??"—"}<span>%</span></div><div className="battery-track"><span style={{width:`${battery??0}%`}}/></div><p>{batteryEvent?`${time(batteryEvent.at)}${batteryOld?" · ข้อมูลเก่า":""}`:"ยังไม่ได้กรอกแบตจากหน้าปัด"}</p><div className="battery-details"><span>NETA V Gen 1</span><strong>{learned?"ใช้ค่าสูงกว่า: ทริปจริง / ค่าตั้งต้น":"ใช้ค่าตั้งต้นแบบเผื่อเหลือ"}</strong></div><button className="button light full" onClick={()=>setEditBattery(true)}>บันทึกแบต / เลขไมล์<Icon name="arrow" size={17}/></button></section>
            <section className="road-notice"><div className="notice-heading"><span className="motorway-shield small">M6</span><h2>{notice.short}</h2></div><p>{notice.text}</p><a href="https://www.doh.go.th/index.php/content/1987" target="_blank" rel="noreferrer">ประกาศกรมทางหลวง<Icon name="external" size={14}/></a><small>ข้อมูลตรวจ 2 ธ.ค. 2569 · วันเดินทาง {settings.date}</small></section>
            <section className="trip-line-panel"><h2>ทางไปของเรา</h2><ol className="trip-line"><li><span/><div>หนองบัวลำภู<small>เริ่มต้นทริป</small></div></li><li><span/><div>มหาวิทยาลัยขอนแก่น<small>จุดแวะ มข.</small></div></li><li className="focus"><span/><div>โคราช / สีคิ้ว<small>ชาร์จเตรียมขึ้น M6</small></div></li><li><span/><div>ปากช่อง<small>ลงด่านและตรวจแผนต่อ</small></div></li><li><span/><div>ราชมังคลากีฬาสถาน<small>ปลายทาง รามคำแหง</small></div></li></ol></section>
            <button className="offline-tile" onClick={()=>void saveOffline()} disabled={offlineBusy||!online}><Icon name={offlineSaved?"check":"download"} size={24}/><span><strong>{offlineBusy?"กำลังเก็บข้อมูล…":offlineSaved?"ดาวน์โหลดทริปใหม่":"เก็บทริปไว้ใช้เมื่อเน็ตขาด"}</strong><small>{offlineSaved?"มีสำเนาในเครื่องแล้ว · อัปเดตได้":"รายการสถานี + หน้าเว็บ ไม่โหลดแผนที่"}</small></span><Icon name="arrow" size={18}/></button>
          </aside></div>
        </div>}

        {tab==="stations"&&<div role="tabpanel" id="panel-m6" aria-labelledby="tab-m6"><div className="page-heading"><div><h1>เลือกจุดแวะชาร์จ</h1><p>เลือกจุดที่ไปถึง และมีทางไปต่อ</p></div><button className="button light" onClick={locate} disabled={locationBusy}><Icon name="locate"/>{locationBusy?"กำลังหา…":"ตำแหน่งฉัน"}</button></div><div className="filter-tabs" role="group" aria-label="พื้นที่ค้นหาสถานี">{[["before","ก่อนขึ้น M6"],["after","หลังลงด่าน"]].map(([value,label])=><button key={value} className={filter===value?"active":""} onClick={()=>{setFilter(value);setPageLimit(15);}}>{label}</button>)}</div><div className="station-toolbar"><label className="search-field"><Icon name="pin"/><input aria-label="ค้นหาสถานี" placeholder="ค้นหาชื่อสถานี หรือพื้นที่" value={search} onChange={e=>{setSearch(e.target.value);setPageLimit(15);}}/></label><select aria-label="เลือกเครือข่าย" value={operator} onChange={e=>{setOperator(e.target.value);setPageLimit(15);}}><option value="all">ทุกเครือข่าย</option>{[...new Set(stations.map(s=>s.operator))].sort().map(o=><option key={o} value={o}>{operatorName(o)}</option>)}</select></div>{filter==="ahead"&&<div className="ahead-control"><label htmlFor="ahead-distance">ดูสถานีข้างหน้าภายใน</label><input id="ahead-distance" type="number" min="10" max="500" step="10" value={ahead} onChange={e=>setAhead(Math.max(10,Math.min(500,Number(e.target.value)||100)))}/><span>กม.</span><p>คัดตามลำดับพื้นที่ในทริปและระยะเส้นตรง ไม่ใช่ระยะขับจริง</p></div>}<div className="list-context"><span>{listed.length} รายการ · CCS2</span><span>{filter==="near"?(position?"อ้างอิง GPS · ระยะเส้นตรง":"ยังไม่ใช้ GPS · อ้างอิงเมืองหนองบัวลำภู"):filter==="before"?"พื้นที่เตรียมชาร์จ โคราช / สีคิ้ว":"สารบบตามแนวทริป"}</span></div><div className="station-list">{listed.slice(0,pageLimit).map(s=>stationRow(s))}{!listed.length&&<div className="empty-state"><Icon name="pin" size={32}/><h2>{stations.length?"ไม่พบสถานีตามตัวกรอง":"กำลังเตรียมรายการสถานี"}</h2><p>ลองเปลี่ยนพื้นที่ เครือข่าย หรือคำค้น</p></div>}</div>{listed.length>pageLimit&&<button className="button light full load-more" onClick={()=>setPageLimit(n=>n+15)}>แสดงเพิ่มอีก 15 แห่ง</button>}<p className="fine-print">ระยะและการจัดกลุ่มสถานีเป็นข้อมูลเบื้องต้น บางจุดอาจต้องกลับรถ/ลงด่าน ตู้ที่รายงานว่างตอนนี้อาจไม่ว่างเมื่อไปถึง</p></div>}

        {tab==="history"&&<><div className="page-heading"><div><h1>บันทึกระหว่างทาง</h1><p>ดูแบต เลขไมล์ และการชาร์จที่บันทึกจากทั้งสองเครื่อง เพื่อวางแผนทริปต่อไป</p></div><button className="button primary" onClick={()=>beginCharge("manual")}><Icon name="bolt"/>บันทึกชาร์จ</button></div><section className="settings-section"><h2>ข้อมูลทริปร่วมกัน</h2><p>เปิดเว็บเดียวกันและใส่รหัสทริปเดียวกันในตั้งค่าทั้งสองเครื่อง รายการใหม่จะส่งขึ้นเว็บอัตโนมัติเมื่อมีเน็ต</p><p className="fine-print" role="status">{syncLabel}{lastSynced?` · ตรวจล่าสุด ${time(lastSynced)}`:""}</p><div className="backup-actions"><button className="button light" disabled={syncBusy||!online} onClick={()=>void sync()}><Icon name="cloud"/>{syncBusy?"กำลังอัปเดต…":"ดึงข้อมูลล่าสุด"}</button><button className="text-button" onClick={()=>setTab("settings")}>ตั้งค่ารหัสทริปร่วมกัน</button></div></section><div className="history-summary"><div><span>ชาร์จแล้ว</span><strong>{chargingEvents.length}<small>ครั้ง</small></strong></div><div><span>ค่าใช้จ่ายที่บันทึก</span><strong>฿{format(totalCost,2)}</strong></div><div><span>ใช้แบต / 100 กม.</span><strong>{learned?format(learned.rate*100,1):"—"}<small>{learned?"จุดเปอร์เซ็นต์":"ต้องมีแบตและเลขไมล์สองจุด"}</small></strong></div></div>{learned&&<p className="fine-print">คำนวณจาก {learned.samples} ช่วง รวม {format(learned.km,1)} กม. ใช้ค่าจริงแทนค่าตั้งต้น และเผื่อเพิ่ม {settings.margin}%</p>}<div className="history-list">{[...events].filter(e=>e.kind!=="settings").sort((a,b)=>b.at.localeCompare(a.at)).map(e=><article className="history-row" key={e.id}><span className="history-icon"><Icon name={e.kind==="charge"?"bolt":"battery"}/></span><div><h3>{e.kind==="charge"?e.stationName||"บันทึกการชาร์จ":e.note==="เริ่มชาร์จ"?`เช็กอิน · ${e.stationName||"จุดชาร์จ"}`:"อัปเดตแบตระหว่างทาง"}</h3><p>{time(e.at)}{e.odometer!=null?` · เลขไมล์ ${format(e.odometer,1)} กม.`:" · ไม่ระบุเลขไมล์"}</p>{e.kind==="charge"&&<span>{e.energy!=null?`${format(e.energy,3)} kWh · `:""}{e.cost!=null?`฿${format(e.cost,3)}`:"ไม่ระบุค่าใช้จ่าย"}</span>}</div><strong>{e.kind==="charge"?`${e.before} → ${e.after}%`:`${e.battery}%`}</strong></article>)}{!events.some(e=>e.kind!=="settings")&&<div className="empty-state"><Icon name="history" size={34}/><h2>เริ่มบันทึกจากแบตตอนนี้</h2><p>กรอกเลขไมล์ด้วย เพื่อเรียนรู้ว่าใช้แบตเท่าไหร่ต่อระยะทาง</p><button className="button primary" onClick={()=>setEditBattery(true)}>บันทึกแบตครั้งแรก</button></div>}</div><div className="backup-actions"><button className="button light" onClick={exportTrip}><Icon name="download"/>ส่งออก JSON</button><button className="button light" onClick={()=>fileInput.current?.click()}>นำเข้าไฟล์สำรอง</button></div></>}

        {tab==="settings"&&<><div className="page-heading"><div><h1>ตั้งค่าแผนเดินทาง</h1><p>ปรับระยะจริง แบตสำรอง และการเก็บข้อมูล</p></div></div><div className="settings-grid"><section className="settings-section"><h2>ระยะก่อนขึ้น M6</h2><p>ตรวจในแผนที่จากจุดชาร์จก่อนขึ้น ผ่านด่านที่เปิด ถึงจุดชาร์จหลังลง รวมทางอ้อมและจุดกลับรถ</p><label>วันเดินทาง<input type="date" value={settings.date} onChange={e=>{if(e.target.value)updateSettings({date:e.target.value,distanceConfirmed:false});}}/></label><label>พื้นที่เตรียมชาร์จก่อนขึ้น<select value={settings.entry} onChange={e=>updateSettings({entry:e.target.value as Settings["entry"],mainId:"",backupId:""})}><option value="kham">โคราช / ขามทะเลสอ</option><option value="sikhio">สีคิ้ว</option></select></label><label>ระยะจากจุดชาร์จก่อนขึ้นถึงจุดหลังลง (กม.)<input type="number" min="1" max="600" value={settings.distanceKm} onChange={e=>{const n=Number(e.target.value);if(n>=1&&n<=600)updateSettings({distanceKm:n});}}/></label><label>ระยะจากจุดหลังลงถึงจุดสำรอง (กม.)<input type="number" min="1" max="200" value={settings.backupExtraKm} onChange={e=>{const n=Number(e.target.value);if(n>=1&&n<=200)updateSettings({backupExtraKm:n});}}/></label><label className="checkbox-label"><input type="checkbox" checked={settings.distanceConfirmed} onChange={e=>updateSettings({distanceConfirmed:e.target.checked})}/><span>ฉันตรวจระยะขับจริงทั้งสองช่วง รวมทางเข้าด่านและจุดกลับรถแล้ว</span></label><p className="fine-print">120 + 20 กม. เป็นตัวเลขเริ่มต้นสำหรับลองวางแผน ไม่ใช่ระยะที่ตรวจจากถนน</p></section>
          <section className="settings-section"><h2>เผื่อแบตให้มีทางไปต่อ</h2><label>แบตขั้นต่ำที่จุดสำรอง (%)<input type="number" min="10" max="50" value={settings.reserve} onChange={e=>{const n=Number(e.target.value);if(n>=10&&n<=50)updateSettings({reserve:n});}}/></label><label>เผื่อกินแบตเพิ่ม (%)<input type="number" min="0" max="60" value={settings.margin} onChange={e=>{const n=Number(e.target.value);if(n>=0&&n<=60)updateSettings({margin:n});}}/></label><label>ค่าตั้งต้นใช้แบตต่อ 100 กม. (จุดเปอร์เซ็นต์)<input type="number" min="8" max="100" step="1" value={Math.round(settings.consumption*100)} onChange={e=>{const n=Number(e.target.value);if(n>=8&&n<=100)updateSettings({consumption:n/100});}}/></label><p className="fine-print">เริ่มที่ 40 จุดเปอร์เซ็นต์ / 100 กม. เป็นสมมติฐานที่ปรับได้ เมื่อมีแบตและเลขไมล์ที่ใช้ได้ แผน M6 จะใช้ค่าสูงกว่าระหว่างค่าจริงกับค่าตั้งต้น เพื่อไม่ใช้การขับช้าไปประเมินทางยาวต่ำเกินไป</p><label>จุดอ้างอิงเมื่อไม่ได้ใช้ GPS<select defaultValue="nongbua" onChange={e=>{choosePosition(e.target.value);}}><option value="nongbua">เมืองหนองบัวลำภู</option><option value="kku">มหาวิทยาลัยขอนแก่น</option><option value="korat">โคราช</option><option value="pakchong">ปากช่อง</option></select></label></section>
          <section className="settings-section"><h2>เน็ตน้อย ก็ไปต่อได้</h2><label className="checkbox-label"><input type="checkbox" checked={settings.lowData} onChange={e=>updateSettings({lowData:e.target.checked})}/><span>โหมดประหยัดเน็ต อัปเดตสถานะทุก 2 นาทีเฉพาะตอนเปิดหน้า</span></label><button className="button primary full" onClick={()=>void saveOffline()} disabled={offlineBusy||!online}><Icon name="download"/>{offlineBusy?"กำลังดาวน์โหลด…":"ดาวน์โหลดไว้ใช้เมื่อเน็ตขาด"}</button><p className="fine-print">ต้องดาวน์โหลดขณะมีเน็ตก่อน รายการและการบันทึกใช้ได้ออฟไลน์ ส่วนแอปชาร์จและแผนที่ภายนอกอาจต้องใช้เน็ต</p><div className="backup-actions"><button className="button light" onClick={exportTrip}>ส่งออก JSON</button><button className="button light" onClick={()=>fileInput.current?.click()}>นำเข้า JSON</button></div></section>
          <section className="settings-section"><h2>เก็บข้อมูลทริปร่วมกันบนเว็บ</h2><p>ใส่รหัสทริปเดียวกันทั้งสองเครื่อง แล้วเปิดประวัติเพื่อดูข้อมูลที่อีกคนกรอก เว็บดึงข้อมูลใหม่ทุก {settings.lowData?"2 นาที":"1 นาที"} และเมื่อกลับมาเปิดหน้านี้</p><label>รหัสทริปร่วมกัน<input type="password" autoComplete="off" value={token} onChange={e=>saveToken(e.target.value,rememberToken)} placeholder="รหัสที่ตั้งไว้บนเซิร์ฟเวอร์"/></label><label className="checkbox-label"><input type="checkbox" checked={rememberToken} onChange={e=>saveToken(token,e.target.checked)}/><span>จำรหัสบนเครื่องส่วนตัวนี้ เพื่อเชื่อมต่อเมื่อเปิดเว็บครั้งถัดไป</span></label><p className="fine-print">หากออฟไลน์ ข้อมูลจะรอในเครื่องและส่งขึ้นเว็บเมื่อมีเน็ต ต้องเห็นข้อความบันทึกบนเว็บแล้วก่อนเปิดดูจากอีกเครื่อง</p><button className="button light full" disabled={syncBusy||!online} onClick={()=>void sync()}><Icon name="cloud"/>{syncBusy?"กำลังอัปเดต…":"บันทึกและดึงข้อมูลล่าสุด"}</button><p className="fine-print" role="status">{syncLabel}</p></section></div>
          <section className="data-notes"><h2>รู้ที่มาของข้อมูล</h2><p>สารบบ PEA, EGAT และ EVAT ตรวจ 2 ธ.ค. 2569 · รวมรายการใกล้แนวทริปและจัดกลุ่มจุดใกล้กันโดยประมาณ · สถานะตู้ไม่มีเวลาวัดจากต้นทาง แสดงเวลาได้รับข้อมูลแทน</p><p>PEA ตรวจออนไลน์ผ่านไฟล์สาธารณะเมื่อเชื่อมต่อได้ · EleXA ใช้ข้อมูลที่บันทึกไว้จนกว่าเซิร์ฟเวอร์มี EGAT_MAP_TOKEN · PluZ และเอกชนจาก EVAT ยังไม่มีสถานะสดในเว็บนี้</p><a href="https://evsemap.evat.or.th/" target="_blank" rel="noreferrer">สารบบ EVAT</a><a href="https://peavoltaev.pea.co.th/find-charging-station/" target="_blank" rel="noreferrer">PEA VOLTA</a><a href="https://egatev.egat.co.th/ev-maps/" target="_blank" rel="noreferrer">EGAT</a></section>
        </>}
        <footer className="app-footer"><span><Icon name="check" size={14}/>บันทึกในเครื่องก่อนเสมอ</span><span>{syncLabel}</span></footer>
      </main>
    </div>
    <nav className="mobile-nav" aria-label="เมนูมือถือ">{nav.map(n=><button key={n.id} className={tab===n.id?"active":""} onClick={()=>{setTab(n.id);window.scrollTo({top:0,behavior:"instant"});}}><Icon name={n.icon}/><span>{n.text}</span></button>)}</nav>
    <input ref={fileInput} type="file" accept=".json,application/json" hidden onChange={e=>void importTrip(e.target.files?.[0])}/>
    <dialog ref={dialog} onCancel={closeDialog} onClick={e=>{if(e.target===e.currentTarget)closeDialog();}}><div className="dialog-content"><button className="dialog-close icon-button" aria-label="ปิดหน้าต่าง" onClick={closeDialog}><Icon name="close"/></button>
      {selected&&<><span className="detail-operator">{operatorName(selected.operator)} · CCS2</span><h2>{selected.name}</h2><p>{selected.address||"ไม่ระบุที่อยู่ ตรวจพิกัดในแผนที่ก่อนเดินทาง"}</p><div className="detail-status"><span className={`status-dot ${stateFor(selected).tone}`}>{stateFor(selected).text}</span><span>{stationPrice(selected)}</span></div><p className="fine-print">{selected.opening||"ตรวจเวลาเปิดกับผู้ให้บริการ"} · กำลังตู้ไม่ใช่กำลังที่รถจะรับได้ตลอดช่วงชาร์จ</p><div className="tariff-reference">{selected.operator==="pea"&&<><h3>เรทอ้างอิง PEA · รวม VAT</h3><table><thead><tr><th>ประเภทเครื่อง</th><th>Peak</th><th>Off-peak</th></tr></thead><tbody><tr><td>ต่ำกว่า 50 kW</td><td>5.90</td><td>4.90</td></tr><tr><td>50–299 kW</td><td>6.90</td><td>5.90</td></tr><tr><td>ตั้งแต่ 300 kW</td><td>7.90</td><td>6.90</td></tr></tbody></table><p>บาท/kWh · มีผล 1 พ.ค. 2569 · ใช้ขนาดเครื่อง ไม่ใช่กำลังที่รถรับ ตรวจราคาเฉพาะตู้และวันหยุด TOU ในแอปอีกครั้ง</p></>}</div><div className="connector-list">{selected.connectors.map(c=>{const st=statuses.find(s=>s.connectorId===c.id);const fresh=st&&online&&clock-Date.parse(st.receivedAt)<120000;return <div key={c.id}><span>CCS2 · {c.powerKw?`${c.powerKw} kW`:"ไม่ระบุกำลัง"}</span><strong>{st?({available:"รายงานว่าง",charging:"กำลังชาร์จ",faulted:"ตู้ขัดข้อง",closed:"ปิด",offline:"ออฟไลน์",maintenance:"บำรุงรักษา",preparing:"เตรียมชาร์จ",finishing:"กำลังสิ้นสุด",reserved:"จองแล้ว"} as Record<string,string>)[st.state]??"ไม่พร้อม":"ไม่ทราบ"}{!fresh&&st?" (ข้อมูลเก่า)":""}</strong>{st?.soc!=null&&<span>แบตที่ต้นทางรายงาน {st.soc}%{st.power!=null?` · ${format(st.power,1)} kW`:""}</span>}{st&&<small>รับข้อมูล {time(st.receivedAt)} · ไม่ระบุเวลาวัด</small>}</div>;})}</div><div className="detail-actions"><a className="button primary" href={roadLink(selected)} target="_blank" rel="noreferrer"><Icon name="route"/>นำทางไปจุดนี้</a><a className="button light" href={appLink(selected)} target="_blank" rel="noreferrer">เปิดแอป / ติดตั้ง<Icon name="external" size={16}/></a></div><p className="fine-print">ลิงก์แอปเปิดหน้าร้านแอปหรือเว็บไซต์ทางการตามเครื่อง ไม่รับประกันว่าจะเปิดหน้าตู้โดยตรง</p><button className="button light full" onClick={()=>beginCharge(selected)}>เช็กอินและบันทึกการชาร์จ<Icon name="bolt" size={17}/></button><div className="assign-buttons"><span>ใช้จุดนี้ในแผน M6</span>{[["mainId","หลักก่อนขึ้น"],["backupId","สำรองก่อนขึ้น"],["afterId","หลักหลังลง"],["afterBackupId","สำรองหลังลง"]].map(([key,label])=><button key={key} onClick={()=>{updateSettings({[key]:selected.id});closeDialog();setMessage(`เลือกเป็นจุด${label}แล้ว โปรดตรวจระยะขับจริงใหม่`);}}>{label}</button>)}</div><button className="text-button" onClick={async()=>{try{await navigator.clipboard.writeText(selected.name);setMessage("คัดลอกชื่อสถานีแล้ว");}catch{setMessage(selected.name);}}}>คัดลอกชื่อสถานี</button><p className="fine-print">ราคาและสถานะอาจเปลี่ยน ตรวจในแอปก่อนเดินทาง ตู้เต็มหรือเสียให้เลือกจุดสำรองที่ยังไปถึงได้</p></>}
      {editBattery&&<><h2>แบตตอนนี้เท่าไหร่?</h2><p>อ่านจากหน้าปัด แล้วกรอกเลขไมล์เพื่อช่วยเรียนรู้การกินแบต</p><form action={saveBattery}><label>แบตล่าสุด (%)<input name="battery" type="number" min="0" max="100" step="1" required autoFocus defaultValue={battery}/></label><label>เลขไมล์ปัจจุบัน (กม.) · ไม่บังคับ<input name="odometer" type="number" min="0" max="2000000" step="0.1" inputMode="decimal" placeholder="เช่น 18240"/></label>{formError&&<p className="form-error" role="alert">{formError}</p>}<button className="button primary full" type="submit">บันทึกแบต<Icon name="check"/></button></form></>}
      {editCharge&&<><div className="charge-steps"><span className={!chargingOpen?"active":"done"}>1 · เช็กอิน</span><span className={chargingOpen?"active":""}>2 · ชาร์จเสร็จ</span></div><h2>{chargingOpen?"ชาร์จเสร็จแล้ว?":"เช็กอินจุดชาร์จ"}</h2><p>{chargingOpen?chargingOpen.stationName||"จุดที่เช็กอิน":editCharge==="manual"?"บันทึกทุกจุดที่แวะ เพื่อให้แผนต่อไปถูกต้อง":editCharge.name}</p><form action={saveCharge}>
        {!chargingOpen&&<>{editCharge==="manual"&&<label>ชื่อสถานี<input name="stationName" maxLength={200} required placeholder="จุดที่กำลังชาร์จ"/></label>}<label>แบตก่อนชาร์จ (%)<input name="before" type="number" min="0" max="100" step="1" required autoFocus placeholder="กรอกค่าจากหน้าปัดตอนถึงจุดชาร์จ"/></label></>}
        {chargingOpen&&<><div className="charge-before-reading"><span>เช็กอินไว้ที่</span><strong>{chargingOpen.battery}%</strong><small>{time(chargingOpen.at)}</small></div><label>แบตหลังชาร์จ (%)<input name="after" type="number" min={chargingOpen.battery??0} max="100" step="1" required autoFocus placeholder="อ่านจากหน้าปัด"/></label></>}
        <label>เลขไมล์ (กม.) · ไม่บังคับ<input name="odometer" type="number" min="0" max="2000000" step="0.1" defaultValue={chargingOpen?.odometer} placeholder={batteryEvent?.odometer!=null?`ล่าสุด ${format(batteryEvent.odometer,1)} กม.`:"ช่วยเรียนรู้การกินแบตให้ตรงรถคุณ"}/></label>
        {chargingOpen&&<details className="charge-extras"><summary>เพิ่มไฟจากตู้และค่าใช้จ่าย (ไม่บังคับ)</summary><div className="form-pair"><label>ไฟจากตู้ (kWh)<input name="energy" type="number" min="0" max="200" step="0.001"/></label><label>จ่ายจริง (บาท)<input name="cost" type="number" min="0" max="20000" step="0.001"/></label></div></details>}
        {formError&&<p className="form-error" role="alert">{formError}</p>}
        <button className="button primary full" type="submit" name="action" value={chargingOpen?"finish":"start"}>{chargingOpen?"บันทึกและแนะนำจุดต่อไป":"เช็กอินและเริ่มชาร์จ"}<Icon name={chargingOpen?"check":"bolt"}/></button>
        <p className="fine-print">{chargingOpen?"ใช้แบตหลังชาร์จและตำแหน่งจุดนี้คำนวณแผนใหม่ทันที":"บันทึกลงเครื่องทันที แม้ไม่มีเน็ต พอชาร์จเสร็จกดปุ่มด้านบนเพื่อกรอกแบตหลังชาร์จ"}</p>
      </form></>}
    </div></dialog>
  </div>;
}
