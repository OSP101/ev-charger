import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import ts from 'typescript';

function compiledUrl(file, replacements = {}) {
  let code = ts.transpileModule(readFileSync(new URL(file, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  for (const [from, to] of Object.entries(replacements)) code = code.replaceAll(from, to);
  return 'data:text/javascript;base64,' + Buffer.from(code).toString('base64');
}
const planner = compiledUrl('../lib/planner.ts');
const { syncTrip } = await import(compiledUrl('../lib/trip-sync.ts', { '"./planner"': JSON.stringify(planner) }));
const event = (id, battery) => ({ id, kind: 'battery', at: '2026-12-03T10:00:00Z', battery });
const a = event('event-phone-a', 80), b = event('event-phone-b', 50);

test('a second device reads saved records without writing, then uploads only new records', async () => {
  let saved = [a];
  const calls = [];
  const fetcher = async (url, options) => {
    assert.equal(url, '/api/trip');
    assert.equal(options.headers.Authorization, 'Bearer shared-code');
    assert.equal(options.cache, 'no-store');
    calls.push(options);
    if (options.method === 'POST') saved.push(...JSON.parse(options.body).events);
    return Response.json({ events: saved });
  };
  const first = await syncTrip([], new Set(), 'shared-code', fetcher);
  assert.deepEqual(first.events, [a]);
  const second = await syncTrip([a, b], first.acknowledged, 'shared-code', fetcher);
  assert.deepEqual(JSON.parse(calls[1].body).events, [b]);
  await syncTrip(second.events, second.acknowledged, 'shared-code', fetcher);
  assert.deepEqual(calls.map(c => c.method), ['GET', 'POST', 'GET']);
});

test('failed requests leave offline records available for a complete retry', async () => {
  const acknowledged = new Set();
  await assert.rejects(syncTrip([a], acknowledged, '', async () => { throw new Error('offline'); }), /offline/);
  assert.equal(acknowledged.size, 0);
  await syncTrip([a], acknowledged, '', async (_, options) => {
    assert.deepEqual(JSON.parse(options.body).events, [a]);
    return Response.json({ events: [a] });
  });
});

test('wrong code, malformed data and incomplete saves cannot report success', async () => {
  await assert.rejects(syncTrip([], new Set(), 'wrong', async () => Response.json({error:'รหัสไม่ถูกต้อง'}, {status:401})), /รหัสไม่ถูกต้อง/);
  await assert.rejects(syncTrip([], new Set(), '', async () => Response.json({events:[{kind:'battery'}]})), /รูปแบบ/);
  await assert.rejects(syncTrip([a], new Set(), '', async () => Response.json({events:[]})), /ยังรับข้อมูลไม่ครบ/);
});

test('shared server persists concurrent device submissions and rejects conflicting UUIDs', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'ev-shared-trip-'));
  const previous = process.env.EV_DATA_DIR;
  process.env.EV_DATA_DIR = dir;
  try {
    const url = compiledUrl('../lib/server.ts', { '"./planner"': JSON.stringify(planner) });
    const server = await import(url);
    await Promise.all([server.appendEvents([a]), server.appendEvents([b]), server.appendEvents([a])]);
    assert.equal((await server.readTrip()).events.length, 2);
    // A fresh module instance reads the same durable file.
    const restarted = await import(url + '#restart');
    assert.deepEqual(new Set((await restarted.readTrip()).events.map(e => e.id)), new Set([a.id,b.id]));
    await assert.rejects(server.appendEvents([{...a,battery:10}]), /EVENT_CONFLICT/);
    await server.appendEvents([event('event-phone-c', 40)]);
    assert.equal((await server.readTrip()).events.length, 3);
  } finally {
    if (previous === undefined) delete process.env.EV_DATA_DIR;
    else process.env.EV_DATA_DIR = previous;
    await rm(dir, {recursive:true,force:true});
  }
});
