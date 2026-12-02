import fs from 'node:fs';
import path from 'node:path';
const root = process.cwd();
const read = name => JSON.parse(fs.readFileSync(path.join(root, 'data/research', name), 'utf8'));
const source = read('route-candidates.json');
const rawStatus = read('route-status.snapshot.json');
const stations = [];
const aliasMap = new Map();
function km(a, b) { return Math.hypot((a.lat-b.lat)*111.2, (a.lng-b.lng)*107.3); }
for (const record of source.records.filter(x => x.sourceId !== 'evat-stations')) {
  const base = record.name.replace(/\s*#\d+$/, '').trim();
  let station = stations.find(s => s.operator === record.operator && s.name === base && km(s, record) < .15);
  if (!station) {
    station = { id: record.id, name: base, operator: record.operator, lat: record.lat, lng: record.lng, address: record.address ?? '', leg: record.screening.legIndex, sources: [record.sourceId], aliases: [], connectors: [], opening: record.opening?.nameTH ?? '' };
    stations.push(station);
  }
  station.aliases.push(record.id); aliasMap.set(record.id, station.id);
  for (const c of record.connectors.filter(c => c.type === 'CCS2')) station.connectors.push({ id: `${record.id}|${c.id}`, powerKw: c.powerKw, price: c.pricePerKwh ?? null });
}
for (const record of source.records.filter(x => x.sourceId === 'evat-stations')) {
  const possible = (record.possiblePrimaryMatches ?? []).map(id => aliasMap.get(id)).find(Boolean);
  const match = possible && stations.find(s => s.id === possible);
  if (match) { match.aliases.push(record.id); match.sources.push('evat-stations'); aliasMap.set(record.id, match.id); continue; }
  stations.push({ id: record.id, name: record.name, operator: record.operator, lat: record.lat, lng: record.lng, address: record.address ?? '', leg: record.screening.legIndex, sources: ['evat-stations'], aliases: [record.id], connectors: record.connectors.filter(c=>c.type==='CCS2').map((c,i)=>({id:`${record.id}|${i}`,powerKw:c.powerKw,price:null})), opening:'' });
  aliasMap.set(record.id, record.id);
}
const connectors = rawStatus.connectors.flatMap(c => {
  const stationId = aliasMap.get(c.recordId);
  const station = stations.find(s=>s.id===stationId);
  const connectorId = `${c.recordId}|${c.connectorId}`;
  if (!station?.connectors.some(h=>h.id===connectorId)) return [];
  return [{ stationId, connectorId, state:c.state, soc:c.socPercent, power:c.powerKw, source:c.sourceId, receivedAt:rawStatus.sourceRetrievedAt[c.sourceId] }];
});
const out = path.join(root, 'public/data'); fs.mkdirSync(out, {recursive:true});
fs.writeFileSync(path.join(out, 'stations.json'),JSON.stringify({version:1,receivedAt:source.generatedAt,screeningOnly:true,stations}));
fs.writeFileSync(path.join(out, 'status-snapshot.json'),JSON.stringify({connectors,errors:[]}));
fs.writeFileSync(path.join(out, 'tariffs.json'),JSON.stringify(read('tariffs.json')));
console.log(`Prepared ${stations.length} grouped directory entries; ${connectors.length} CCS2 status snapshots. Location grouping is approximate.`);

// Keep the nationwide directory on the server. A mobile query returns only five
// entries, so off-corridor chargers are not lost without a nationwide download.
const national = JSON.parse(JSON.stringify(stations));
const known = new Set(national.flatMap(s=>s.aliases));
const all = read('catalog-all.json').records.filter(r=>r.connectors.some(c=>c.type==='CCS2'));
for (const record of all.filter(r=>r.sourceId!=='evat-stations')) {
  if(known.has(record.id))continue;
  const base=record.name.replace(/\s*#\d+$/,'').trim();
  let station=national.find(s=>s.operator===record.operator&&s.name===base&&km(s,record)<.15);
  if(!station){station={id:record.id,name:base,operator:record.operator,lat:record.lat,lng:record.lng,address:record.address??'',leg:-1,sources:[record.sourceId],aliases:[],connectors:[],opening:record.opening?.nameTH??''};national.push(station);}
  station.aliases.push(record.id);known.add(record.id);
  for(const c of record.connectors.filter(c=>c.type==='CCS2'))station.connectors.push({id:`${record.id}|${c.id}`,powerKw:c.powerKw,price:c.pricePerKwh??null});
}
for (const record of all.filter(r=>r.sourceId==='evat-stations')) {
  if(known.has(record.id))continue;
  const match=national.find(s=>s.operator===record.operator&&s.sources.some(source=>source!=='evat-stations')&&km(s,record)<.15);
  if(match){match.aliases.push(record.id);if(!match.sources.includes('evat-stations'))match.sources.push('evat-stations');known.add(record.id);continue;}
  national.push({id:record.id,name:record.name,operator:record.operator,lat:record.lat,lng:record.lng,address:record.address??'',leg:-1,sources:['evat-stations'],aliases:[record.id],connectors:record.connectors.filter(c=>c.type==='CCS2').map((c,i)=>({id:`${record.id}|${i}`,powerKw:c.powerKw,price:null})),opening:''});known.add(record.id);
}
const serverDir=path.join(root,'data/generated');fs.mkdirSync(serverDir,{recursive:true});
fs.writeFileSync(path.join(serverDir,'national-stations.json'),JSON.stringify({receivedAt:source.generatedAt,stations:national}));
console.log(`Prepared ${national.length} national directory entries for the five-nearest server endpoint; not downloaded in full by the phone.`);
