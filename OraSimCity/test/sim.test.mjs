// Run with: npm test. Checks that each scenario shows its symptom and that its fix works.
import assert from 'node:assert/strict';
import { Sim } from '../js/sim.js';
import { SCENARIOS, PLACES, TRACES, TOUR } from '../js/content.js';
const run = (s, t) => { for (let i = 0; i < t * 40; i++) s.step(.025); };
const ev = (s, e) => (s.topEvents(20).find(x => x.e === e) || { pct: 0 }).pct;
const want = {
  literals: [s => s.softPct() < 30, s => s.softPct() > 85],
  noisy: [s => s.cpuDemand > s.k.cpus, s => ev(s, 'resmgr:cpu quantum') > 10],
  spill: [s => s.c.onepass > 10, s => s.servers.every(x => !x.spill)],
  cache: [s => ev(s, 'db file sequential read') > 25, s => s.hitPct() > 72],
  commit: [s => ev(s, 'log file sync') > 40, s => ev(s, 'log file sync') < 45],
  checkpoint: [s => ev(s, 'log file switch (checkpoint incomplete)') > 15, s => ev(s, 'log file switch (checkpoint incomplete)') < 5],
  archiver: [s => s.lgwr.stuck === 'archiving needed', s => !s.lgwr.stuck && s.rate.commits > 1],
  crash: [s => s.inst.state === 'DOWN' && s.inst.dirty > 0, s => s.inst.state === 'OPEN' && s.rate.commits > 1],
  clone: [s => s.con(6).state === 'MOUNTED', s => s.con(6).state === 'READ WRITE' && s.countCon(6) > 5],
};
for (const sc of SCENARIOS) {
  const s = new Sim(); run(s, 22); sc.apply(s); run(s, 30); const a = s.topEvents(4).map(e => e.e + ' ' + e.pct.toFixed(0)).join(', '); const w = want[sc.id];
  const ok1 = !w || w[0](s); if (sc.fix) { sc.fix(s); run(s, 35); } const ok2 = !w || w[1](s);
  console.log(sc.id.padEnd(11), ok1 ? 'symptom' : 'NO SYMPTOM', ok2 ? 'fixed' : 'NOT FIXED', '|', a, '=>', s.topEvents(4).map(e => e.e + ' ' + e.pct.toFixed(0)).join(', '), 'tps', s.rate.commits.toFixed(1)); if (!ok1 || !ok2) process.exitCode = 1;
}
// Invariants over a long mixed run.
const s = new Sim(); for (let i = 0; i < 12000; i++) { s.step(.025); assert(s.flushed <= s.head + 1e-9); for (const w of s.dbw) for (const f of w.list) if (s.bufWriting[f] && i % 50 === 0) assert(s.bufRba[f] <= s.flushed, 'write-ahead'); }
assert.equal(s.map.size, [...s.bufCon].filter(Boolean).length); const ids = new Set(PLACES.map(p => p.id).concat('home')); for (const t of TRACES) for (const x of t.steps) assert(ids.has(x.at)); for (const t of TOUR) assert(ids.has(t[0]));
console.log('invariants ok');
