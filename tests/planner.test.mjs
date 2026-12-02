import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
const source = readFileSync(new URL('../lib/planner.ts',import.meta.url),'utf8');
const compiled = ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
const p = await import('data:text/javascript;base64,'+Buffer.from(compiled).toString('base64'));
const settings = {...p.DEFAULT_SETTINGS,mainId:'a',backupId:'b',afterId:'c',afterBackupId:'d',distanceConfirmed:true};
test('M6 target includes reaching backup without receiving charge at first destination',()=>{
  const result=p.motorwayPlan(settings,80);
  assert.equal(result.required,88);
  assert.ok(Math.abs(result.backupArrival-12.8)<.00001);
  assert.equal(result.ready,false);
});
test('enough battery and confirmed distinct stops can satisfy the planning estimate',()=>assert.equal(p.motorwayPlan(settings,95).ready,true));
test('unverified road distance never marks plan ready',()=>assert.equal(p.motorwayPlan({...settings,distanceConfirmed:false},100).ready,false));
test('missing battery never marks plan ready',()=>assert.equal(p.motorwayPlan(settings,undefined).ready,false));
test('same primary and backup is not a fallback',()=>assert.equal(p.motorwayPlan({...settings,afterBackupId:'c'},100).ready,false));
test('impossible segment requires an earlier additional charging stop',()=>{
  const result=p.motorwayPlan({...settings,distanceKm:250},100);assert.equal(result.impossible,true);assert.equal(result.ready,false);
});
test('learning compares previous departure to next arrival, never charging gain',()=>{
  const events=[{id:'event-aa',kind:'charge',at:'2026-12-02T10:00:00Z',before:20,after:80,odometer:1000},{id:'event-bb',kind:'charge',at:'2026-12-02T12:00:00Z',before:45,after:90,odometer:1100}];
  assert.equal(p.learnedConsumption(events).rate,.35);
});
test('historical receipt and impossible odometer samples do not change live battery/learning',()=>{
  const events=[{id:'event-aa',kind:'battery',at:'2026-12-02T10:00:00Z',battery:55,odometer:1000},{id:'event-bb',kind:'charge',historical:true,at:'2026-12-02T12:00:00Z',before:27,after:100,odometer:1100}];
  assert.equal(p.batteryOf(p.latestBattery(events)),55);assert.equal(p.learnedConsumption(events),null);
});
test('negative road-use sample after missing charge is excluded',()=>{
  assert.equal(p.learnedConsumption([{id:'event-aa',kind:'battery',at:'2026-12-02T10:00:00Z',battery:20,odometer:100},{id:'event-bb',kind:'battery',at:'2026-12-02T12:00:00Z',battery:80,odometer:200}]),null);
});
test('offline retries merge by immutable UUID without double counting',()=>{
  const event={id:'event-aa',kind:'battery',at:'2026-12-02T10:00:00Z',battery:55};assert.equal(p.mergeEvents([event],[event]).length,1);
});
test('invalid battery, reversed charge, NaN settings and malformed import are rejected',()=>{
  const base={id:'event-aa',at:'2026-12-02T10:00:00Z'};
  assert.equal(p.validEvent({...base,kind:'battery',battery:101}),false);
  assert.equal(p.validEvent({...base,kind:'charge',before:80,after:20}),false);
  assert.equal(p.validEvent({...base,kind:'settings',settings:{...settings,distanceKm:NaN}}),false);
  assert.equal(p.validEvent({kind:'battery',battery:55}),false);
  assert.equal(p.validEvent({...base,kind:'charge',before:27,after:100,energy:26.562,cost:183.278}),true);
});
test('Wednesday route notice does not promise M6 through to Bang Pa In',()=>{
  assert.equal(p.m6Notice('2026-12-02').full,false);assert.equal(p.m6Notice('2026-12-02').exit,'ปากช่อง');
  assert.match(p.m6Notice('2026-12-26').text,/ตรวจประกาศ/);
});

const directory=JSON.parse(readFileSync(new URL('../public/data/stations.json',import.meta.url),'utf8')).stations;
test('low battery recommends charging locally instead of falsely rejecting stations at the origin',()=>{
  const result=p.chargingItinerary(directory,p.ROUTE_POINTS[0],10,p.DEFAULT_SETTINGS);
  assert.ok(result.stops.length>0);assert.ok(result.stops[0].distanceKm<2);assert.ok(result.stops[0].arrivalPercent>=0);
});
test('different battery amounts change the next charging stop',()=>{
  const low=p.chargingItinerary(directory,p.ROUTE_POINTS[0],40,p.DEFAULT_SETTINGS);
  const high=p.chargingItinerary(directory,p.ROUTE_POINTS[0],100,p.DEFAULT_SETTINGS);
  assert.notEqual(low.stops[0].station.id,high.stops[0].station.id);
  assert.ok(high.stops[0].distanceKm>low.stops[0].distanceKm);
});
test('every named backup in the itinerary remains above reserve without charging at its main stop',()=>{
  const result=p.chargingItinerary(directory,p.ROUTE_POINTS[0],100,p.DEFAULT_SETTINGS);
  assert.ok(result.stops.length>2);
  for(const stop of result.stops){if(stop.backup){assert.ok(stop.backupArrivalPercent>=p.DEFAULT_SETTINGS.reserve);assert.notEqual(stop.station.id,stop.backup.id);}}
});
test('unavailable stations are excluded from the primary and backup plan',()=>{
  const first=p.chargingItinerary(directory,p.ROUTE_POINTS[0],100,p.DEFAULT_SETTINGS).stops[0];
  const excluded=[first.station.id,first.backup.id];
  const rerouted=p.chargingItinerary(directory,p.ROUTE_POINTS[0],100,p.DEFAULT_SETTINGS,.4,excluded);
  assert.ok(rerouted.stops.every(s=>!excluded.includes(s.station.id)&&!excluded.includes(s.backup?.id)));
});
test('off-corridor GPS never generates a false trip plan',()=>assert.equal(p.chargingItinerary(directory,{lat:18.8,lng:98.9},80,p.DEFAULT_SETTINGS).reason,'off-route'));
test('sufficient battery near the destination does not add unnecessary stops',()=>{
  const result=p.chargingItinerary(directory,p.ROUTE_POINTS.at(-1),80,p.DEFAULT_SETTINGS);assert.equal(result.canFinish,true);assert.equal(result.stops.length,0);
});
test('editing battery while charging does not lose the active check-in',()=>{
  const start={id:'session-start-1',kind:'battery',at:'2026-12-02T10:00:00Z',battery:20,note:'เริ่มชาร์จ',stationId:'station-a'};
  const update={id:'event-update-1',kind:'battery',at:'2026-12-02T10:02:00Z',battery:25};
  assert.equal(p.activeChargingSession([start,update]).id,start.id);
  const finish={id:'session-end-1',kind:'charge',at:'2026-12-02T10:10:00Z',before:20,after:90,sessionId:start.id,stationId:'station-a'};
  assert.equal(p.activeChargingSession([start,update,finish]),null);assert.equal(p.batteryOf(p.latestBattery([start,update,finish])),90);
});
test('finish and check-in at the same timestamp are ordered by their session link',()=>{
  const start={id:'zz-session-start',kind:'battery',at:'2026-12-02T10:00:00Z',battery:20,note:'เริ่มชาร์จ',stationId:'a'};
  const finish={id:'aa-session-end',kind:'charge',at:start.at,before:20,after:90,sessionId:start.id,stationId:'a'};
  assert.equal(p.activeChargingSession([finish,start]),null);assert.equal(p.batteryOf(p.latestBattery([finish,start])),90);
});
test('recorded check-in coordinates support a lower moving battery estimate and replan after charging',()=>{
  const a=p.ROUTE_POINTS[0],b=p.ROUTE_POINTS[1];
  const start={id:'location-event-1',kind:'battery',at:'2026-12-02T10:00:00Z',battery:100,...a};
  const estimate=p.estimatedBatteryAt([start],b,p.DEFAULT_SETTINGS,.4);assert.equal(estimate.estimated,true);assert.ok(estimate.current<100);
  const finish={id:'location-event-2',kind:'charge',at:'2026-12-02T12:00:00Z',before:30,after:90,...b};
  assert.equal(p.estimatedBatteryAt([start,finish],b,p.DEFAULT_SETTINGS,.4).current,90);
  const plan=p.chargingItinerary(directory,b,90,p.DEFAULT_SETTINGS);assert.ok(plan.stops.every(s=>p.routeProjection(s.station).progress>=p.routeProjection(b).progress-1));
});
test('new fields validate and existing JSON backups still load with default planning preferences',()=>{
  const event={id:'event-check-1',at:'2026-12-02T10:00:00Z',kind:'battery',battery:50,lat:16,lng:102};
  assert.equal(p.validEvent(event),true);assert.equal(p.validEvent({...event,lat:200}),false);
  const old={...settings};delete old.roadFactor;delete old.chargeTarget;
  assert.equal(p.validSettings(old),true);assert.equal(p.settingsOf([{id:'settings-v1',kind:'settings',at:event.at,settings:old}]).roadFactor,1.3);
});

test('ahead discovery excludes stations behind and outside the prepared corridor',()=>{
  const origin=p.ROUTE_POINTS[1];
  const station=(id,point)=>({id,...point});
  const far={lat:p.ROUTE_POINTS[2].lat,lng:p.ROUTE_POINTS[2].lng+0.3};
  const stops=p.stationsAhead([station('behind',p.ROUTE_POINTS[0]),station('next',p.ROUTE_POINTS[2]),station('far-side',far)],origin,200);
  assert.deepEqual(stops.map(s=>s.station.id),['next']);
  assert.ok(stops[0].distanceKm>0);
  assert.deepEqual(p.stationsAhead([station('next',p.ROUTE_POINTS[2])],{lat:18,lng:99},200),[]);
});
test('100, 150 and 200 km windows are inclusive and follow forward trip order',()=>{
  const origin=p.ROUTE_POINTS[0];
  const halfway={lat:(p.ROUTE_POINTS[0].lat+p.ROUTE_POINTS[1].lat)/2,lng:(p.ROUTE_POINTS[0].lng+p.ROUTE_POINTS[1].lng)/2};
  const pool=[halfway,p.ROUTE_POINTS[1],p.ROUTE_POINTS[2]].map((point,index)=>({id:String(index+1),...point})).reverse();
  const all=p.stationsAhead(pool,origin,300);
  assert.deepEqual(all.map(s=>s.station.id),['1','2','3']);
  const exact=all[0].distanceKm;
  assert.equal(p.stationsAhead(pool,origin,exact).length,1);
  assert.equal(p.stationsAhead(pool,origin,exact-0.01).length,0);
  const windows=[100,150,200].map(km=>p.stationsAhead(pool,origin,km));
  assert.ok(windows[0].length>0);
  assert.ok(windows[1].length>windows[0].length);
  assert.ok(windows[2].length>windows[1].length);
  for(let i=0;i<windows.length;i++)assert.ok(windows[i].every(s=>s.distanceKm<=[100,150,200][i]));
});
test('ahead discovery includes road allowance and handles the destination and invalid ranges',()=>{
  const pool=[{id:'next',...p.ROUTE_POINTS[2]}];
  const plain=p.stationsAhead(pool,p.ROUTE_POINTS[1],200,1)[0];
  const allowed=p.stationsAhead(pool,p.ROUTE_POINTS[1],200,1.5)[0];
  assert.equal(allowed.distanceKm,plain.distanceKm*1.5);
  assert.deepEqual(p.stationsAhead(pool,p.ROUTE_POINTS.at(-1),200),[]);
  for(const km of [0,-1,NaN,Infinity])assert.deepEqual(p.stationsAhead(pool,p.ROUTE_POINTS[1],km),[]);
});
