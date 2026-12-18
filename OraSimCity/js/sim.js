// OraSimCity model: a small, deterministic simulation of one CDB instance.
// No DOM and no 3D in here, so it can be tested with plain Node.
// Quantities are scaled so the mechanisms are visible; see README "How far to trust it".

export const WAIT_CLASS = {
  'CPU': 'CPU', 'db file sequential read': 'User I/O', 'direct path read': 'User I/O',
  'direct path write temp': 'User I/O', 'direct path read temp': 'User I/O',
  'log file sync': 'Commit', 'latch: shared pool': 'Concurrency',
  'log buffer space': 'Configuration', 'free buffer waits': 'Configuration',
  'log file switch (archiving needed)': 'Configuration',
  'log file switch (checkpoint incomplete)': 'Configuration',
  'resmgr:cpu quantum': 'Scheduler',
};
export const CLASSES = ['CPU', 'Scheduler', 'User I/O', 'Commit', 'Concurrency', 'Configuration'];
export const CLASS_COLOR = { 'CPU': '#3fae57', 'Scheduler': '#b6dd8b', 'User I/O': '#2f6fe0', 'Commit': '#f08a24', 'Concurrency': '#a3243b', 'Configuration': '#7a5233' };

export const MAXBUF = 1024, NSERV = 24, GROUPS = 3;
const UNDO = 500000, DICT = 900000;

export const DEFAULTS = {
  cacheFrames: 1024, sharedPool: 72, binds: true, pga: 256, logBuffer: 96, redoSize: 420,
  ioLatency: 1, commitEvery: 1, resmgr: false, inmemory: false, rman: true, mttr: 25, cpus: 8, writers: 2,
};

const CONS = () => [
  { id: 1, name: 'CDB$ROOT', short: 'ROOT', state: 'READ WRITE', load: 0, shares: 1, cap: 1, limit: 100, blocks: 40, mix: [1, 0, 0, 0] },
  { id: 2, name: 'PDB$SEED', short: 'SEED', state: 'READ ONLY', load: 0, shares: 1, cap: 1, limit: 100, blocks: 20, mix: [1, 0, 0, 0] },
  { id: 3, name: 'HRPDB', short: 'HR', state: 'READ WRITE', load: 1, shares: 2, cap: 1, limit: 100, blocks: 420, mix: [.68, .26, .06, 0] },
  { id: 4, name: 'SALESPDB', short: 'SALES', state: 'READ WRITE', load: 2, shares: 3, cap: 1, limit: 100, blocks: 900, mix: [.62, .18, .2, 0] },
  { id: 5, name: 'ORDERSPDB', short: 'ORDERS', state: 'READ WRITE', load: 2, shares: 3, cap: 1, limit: 100, blocks: 760, mix: [.46, .52, .02, 0] },
  { id: 6, name: 'DEVPDB', short: 'DEV', state: 'ABSENT', load: 1, shares: 1, cap: 1, limit: 100, blocks: 160, mix: [.7, .25, .05, 0] },
];
const SESSIONS = [0, 4, 7, 12], THINK = [9, 2.2, 1.0, .2];

export class Sim {
  constructor(seed = 19) { this.seed = seed; this.listeners = []; this.reset(); }
  on(f) { this.listeners.push(f); }
  emit(type, d = {}) { for (const f of this.listeners) f(type, d); }
  rnd() { let t = this.r += 0x6D2B79F5; t = Math.imul(t ^ t >>> 15, t | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296; }

  reset() {
    this.r = this.seed; this.now = 0;
    this.k = { ...DEFAULTS };
    this.cons = CONS();
    this.inst = { state: 'OPEN', t: 0, note: '' };
    this.bufCon = new Uint8Array(MAXBUF); this.bufBlk = new Int32Array(MAXBUF);
    this.bufDirty = new Uint8Array(MAXBUF); this.bufTouch = new Float32Array(MAXBUF);
    this.bufLast = new Float32Array(MAXBUF); this.bufRba = new Float64Array(MAXBUF); this.bufHrba = new Float64Array(MAXBUF);
    this.bufWriting = new Uint8Array(MAXBUF);
    this.map = new Map();
    this.lib = new Map(); this.hardNow = 0; this.litNo = 0;
    this.head = 0; this.flushed = 0; this.scn = 8412300;
    this.groups = [];
    for (let i = 0; i < GROUPS; i++) this.groups.push({ n: i + 1, seq: i ? 0 : 117, used: 0, size: this.k.redoSize, status: i ? 'INACTIVE' : 'CURRENT', archived: true, end: 0 });
    this.cur = 0; this.seq = 117;
    this.lgwr = { busy: false, t: 0, to: 0, idle: 0, stuck: null, want: false, writes: 0 };
    this.dbw = [0, 1, 2, 3].map(i => ({ i, busy: false, t: 0, list: [] })); this.freeNeed = 0;
    this.arc = { busy: null, t: 0, total: 1, stuck: false }; this.archived = []; this.fra = 22; this.rmanT = 0;
    this.servers = []; for (let i = 0; i < NSERV; i++) this.servers.push({ i, con: 0, gen: null, cur: null, idle: 0, pga: 0, kind: '', ev: '', undo: false, spill: 0 });
    this.c = { gets: 0, reads: 0, soft: 0, hard: 0, commits: 0, execs: 0, redo: 0, optimal: 0, onepass: 0, multipass: 0, evict: 0, dbwr: 0, wal: 0 };
    this.rate = {}; this._last = { ...this.c }; this._rt = 0;
    this.ash = []; this._bucket = this.newBucket(); this.ev = {}; this.conTime = {};
    this.mman = 0; this.wal = 0; this.cleanup = 0; this.alert = []; this.lastCkptScn = this.scn; this.minRba = 0;
    // Warm start: a few root and dictionary blocks are always there.
    for (let i = 0; i < 26; i++) this.place(i, 1, DICT + i);
    for (let i = 26; i < 930; i++) { const c = [3, 4, 4, 5, 5][this.rnd() * 5 | 0], b = this.con(c).blocks * this.rnd() | 0; if (!this.map.has(this.key(c, b))) { this.place(i, c, b); this.bufLast[i] = -20 * this.rnd(); } }
    this.c.evict = 0;
    this.log('Instance ORACITY up. CDB opened with 3 user PDBs.');
  }
  newBucket() { const o = { cls: {}, con: {} }; for (const c of CLASSES) o.cls[c] = 0; return o; }
  log(text, level = '') { this.alert.unshift({ t: this.now, text, level }); if (this.alert.length > 60) this.alert.pop(); this.emit('alert', { text, level }); }
  con(id) { return this.cons[id - 1]; }
  open(id) { return this.con(id).state === 'READ WRITE'; }

  // ---------- buffer cache ----------
  key(con, blk) { return con * 1e6 + blk; }
  place(f, con, blk) {
    if (this.bufCon[f]) { this.map.delete(this.key(this.bufCon[f], this.bufBlk[f])); this.c.evict++; }
    this.bufCon[f] = con; this.bufBlk[f] = blk; this.bufDirty[f] = 0; this.bufTouch[f] = 1; this.bufLast[f] = this.now;
    this.map.set(this.key(con, blk), f);
  }
  clearBuf(f) { if (this.bufCon[f]) this.map.delete(this.key(this.bufCon[f], this.bufBlk[f])); this.bufCon[f] = 0; this.bufDirty[f] = 0; this.bufTouch[f] = 0; this.bufWriting[f] = 0; }
  countCon(con) { let n = 0; for (let i = 0; i < this.k.cacheFrames; i++) if (this.bufCon[i] === con) n++; return n; }
  victim(con) {
    const n = this.k.cacheFrames, cap = this.con(con).cap, own = cap < 1 && this.countCon(con) >= cap * n;
    let best = -1, score = 1e9, start = this.rnd() * n | 0, seen = 0;
    for (let j = 0; j < n && seen < 40; j++) {
      const f = (start + j * 37) % n;
      if (!own && !this.bufCon[f]) return f;
      if (own && this.bufCon[f] !== con) continue;
      seen++;
      if (this.bufDirty[f] || this.bufCon[f] === 1) continue;
      // Simplified LRU with touch count: cold and rarely touched goes first.
      const s = Math.min(this.bufTouch[f], 8) * 2 - (this.now - this.bufLast[f]);
      if (s < score) { score = s; best = f; }
    }
    return best;
  }
  *get(s, con, blk) {
    this.c.gets++;
    let f = this.map.get(this.key(con, blk));
    if (f === undefined) {
      f = this.victim(con);
      if (f < 0) {
        this.freeNeed = 3;
        yield { ev: 'free buffer waits', until: () => (f = this.victim(con)) >= 0 };
      }
      this.c.reads++;
      this.place(f, con, blk); this.emit('read', { s, con, f, blk });
      yield { ev: 'db file sequential read', t: .07 * this.k.ioLatency };
      if (this.bufCon[f] !== con || this.bufBlk[f] !== blk) return f;
    } else { this.bufTouch[f]++; this.bufLast[f] = this.now; if (this.rnd() < .3) this.emit('get', { s, f }); }
    yield { ev: 'CPU', t: .008 };
    return f;
  }
  dirty(f, rba) { if (!this.bufDirty[f]) { this.bufDirty[f] = 1; this.bufRba[f] = rba; } this.bufHrba[f] = this.head; }

  // ---------- redo ----------
  *redo(s, kb) {
    if (this.head - this.flushed + kb > this.k.logBuffer) {
      this.lgwr.want = true;
      yield { ev: () => this.lgwr.stuck ? `log file switch (${this.lgwr.stuck})` : 'log buffer space', until: () => this.head - this.flushed + kb <= this.k.logBuffer };
    }
    const rba = this.head; this.head += kb; this.c.redo += kb; this.scn += 1 + (this.rnd() * 3 | 0);
    this.emit('redo', { s, kb }); return rba;
  }
  *commit(s) {
    yield* this.redo(s, .5);
    const at = this.head; this.lgwr.want = true; s.undo = false;
    yield { ev: () => this.lgwr.stuck ? `log file switch (${this.lgwr.stuck})` : 'log file sync', until: () => this.flushed >= at };
    this.c.commits++; this.emit('ack', { s });
  }
  switchLog() {
    const g = this.groups[this.cur], nx = this.groups[(this.cur + 1) % GROUPS];
    if (!nx.archived) return 'archiving needed';
    if (nx.status !== 'INACTIVE') return 'checkpoint incomplete';
    g.status = 'ACTIVE'; g.archived = false; g.end = this.flushed;
    this.cur = (this.cur + 1) % GROUPS; nx.seq = ++this.seq; nx.used = 0; nx.size = this.k.redoSize; nx.status = 'CURRENT';
    this.log(`Thread 1 advanced to log sequence ${this.seq} (LGWR switch), current log# ${nx.n}`);
    this.emit('switch', { g: nx }); return null;
  }
  stepLgwr(dt) {
    const L = this.lgwr, used = this.head - this.flushed; L.idle += dt;
    if (L.busy) {
      L.t -= dt;
      if (L.t <= 0) { this.groups[this.cur].used += L.to - this.flushed; this.flushed = L.to; L.busy = false; L.idle = 0; L.writes++; }
      return;
    }
    if (used <= 0) { L.want = false; return; }
    if (!(L.want || used > this.k.logBuffer / 3 || L.idle > 3)) return;
    const g = this.groups[this.cur];
    // L.force: a little reserve in the current log lets LGWR cover redo DBWn needs, so a checkpoint can always finish.
    if (g.used + used > g.size && !L.force) {
      const why = this.switchLog();
      if (why) {
        if (L.stuck !== why) this.log(why === 'archiving needed' ? 'All online logs need archiving. LGWR cannot reuse the next group.' : `Thread 1 cannot allocate new log, sequence ${this.seq + 1}. Checkpoint not complete`, 'bad');
        L.stuck = why; return;
      }
    }
    if (L.stuck) { L.stuck = null; this.log('Log switch completed. Commits are moving again.', 'good'); }
    L.busy = true; L.want = L.force = false; L.to = this.head; L.t = (.06 + used / 2600) * this.k.ioLatency;
    this.emit('lgwr', { g: this.groups[this.cur], kb: used });
  }

  // ---------- DBWn + CKPT ----------
  stepDbwr(dt) {
    const n = MAXBUF; let min = Infinity, dirty = 0;
    for (let i = 0; i < n; i++) if (this.bufDirty[i]) { dirty++; if (this.bufRba[i] < min) min = this.bufRba[i]; }
    this.dirtyCount = dirty; this.minRba = min === Infinity ? this.flushed : min;
    let target = -1; for (const g of this.groups) if (g.status === 'ACTIVE') target = Math.max(target, g.end);
    for (const g of this.groups) if (g.status === 'ACTIVE' && this.minRba >= g.end) { g.status = 'INACTIVE'; this.lastCkptScn = this.scn; this.emit('ckpt', { g }); }
    this.ckptActive = target > this.minRba;
    if (this.freeNeed > 0) this.freeNeed -= dt;
    for (const w of this.dbw) {
      if (w.busy) {
        w.t -= dt; if (w.t > 0) continue;
        for (const f of w.list) { if (this.bufWriting[f]) { this.bufDirty[f] = 0; this.bufWriting[f] = 0; this.c.dbwr++; } }
        w.busy = false; w.list = []; continue;
      }
      if (w.i >= this.k.writers) continue;
      const pressure = dirty > this.k.cacheFrames * this.k.mttr / 100;
      if (!(this.ckptActive || pressure || this.freeNeed > 0) || !dirty) continue;
      const cand = []; for (let i = 0; i < n; i++) if (this.bufDirty[i] && !this.bufWriting[i]) cand.push(i);
      cand.sort((a, b) => this.bufRba[a] - this.bufRba[b]);
      // Write-ahead rule: redo for a block must be on disk before the block is.
      const list = []; for (const f of cand) { if (this.bufHrba[f] <= this.flushed) list.push(f); else { this.lgwr.want = true; if (this.now > this.wal) { this.c.wal++; this.emit('wal'); } this.wal = this.now + .7; } if (list.length >= 8) break; }
      if (!list.length) { if (this.lgwr.stuck === 'checkpoint incomplete') this.lgwr.force = true; continue; }
      w.list = list; w.busy = true; w.t = .16 * this.k.ioLatency;
      for (const f of list) { this.bufWriting[f] = 1; }
      this.emit('dbwr', { w: w.i, list });
    }
  }

  // ---------- ARCn, FRA, RMAN ----------
  stepArch(dt) {
    const A = this.arc;
    if (A.busy) {
      A.t -= dt;
      if (A.t <= 0) { const g = A.busy; g.archived = true; this.fra = Math.min(100, this.fra + A.kb / 70); this.archived.push(g.seq); if (this.archived.length > 16) this.archived.shift(); A.busy = null; }
    } else {
      const g = this.groups.filter(g => g.status !== 'CURRENT' && !g.archived).sort((a, b) => a.seq - b.seq)[0];
      if (g) {
        const need = g.used / 70;
        if (this.fra + need > 100) { if (!A.stuck) { A.stuck = true; this.log('ARC0: Error 19809 creating archive log file. ORA-19809: limit exceeded for recovery files', 'bad'); } }
        else { if (A.stuck) { A.stuck = false; this.log('Archiver continuing. Space is available in the recovery area.', 'good'); } A.busy = g; A.kb = g.used; A.total = A.t = .5 + g.used / 420; this.emit('arch', { g }); }
      } else A.stuck = false;
    }
    if (this.k.rman) { this.rmanT += dt; if (this.rmanT > 14 && this.fra > 45) { this.rmanT = 0; this.rmanBackup(true); } }
  }
  rmanBackup(auto) { this.fra = Math.min(this.fra, 24); this.archived = this.archived.slice(-3); this.log('RMAN: archived logs backed up and deleted (BACKUP ARCHIVELOG ALL DELETE INPUT)', auto ? '' : 'good'); this.emit('rman'); }

  // ---------- shared pool ----------
  *parse(s, con) {
    const id = this.k.binds ? `${con}:${this.rnd() * this.rnd() * 14 | 0}` : `${con}:L${++this.litNo}`;
    const hit = this.lib.get(id);
    if (hit) { hit.last = this.now; hit.n++; this.c.soft++; this.emit('parse', { s, hard: false }); yield { ev: 'CPU', t: .012 }; return; }
    if (this.hardNow >= 2) yield { ev: 'latch: shared pool', until: () => this.hardNow < 2 };
    this.hardNow++; this.c.hard++; s.hard = true; this.emit('parse', { s, hard: true });
    yield* this.get(s, con, DICT + (this.rnd() * 14 | 0));
    yield { ev: 'CPU', t: .16 };
    this.hardNow = Math.max(0, this.hardNow - 1); s.hard = false;
    this.lib.set(id, { con, last: this.now, n: 1, born: this.now });
    while (this.lib.size > this.k.sharedPool) { let o = null, ok; for (const [k, v] of this.lib) if (!o || v.last < o.last) { o = v; ok = k; } this.lib.delete(ok); this.c.aged = (this.c.aged || 0) + 1; }
  }

  // ---------- statements, written as generators that yield what they wait on ----------
  // 95% of reads hit a small hot set; the rest wander through the table.
  blk(con) { const n = this.con(con).blocks; return this.rnd() < .95 ? this.rnd() * n * .1 | 0 : n * this.rnd() | 0; }
  *select(s) { const n = 4 + this.rnd() * 9 | 0; yield* this.parse(s, s.con); for (let i = 0; i < n; i++) yield* this.get(s, s.con, this.blk(s.con)); }
  *update(s) {
    yield* this.parse(s, s.con);
    s.undo = true;
    for (let i = 0; i < this.k.commitEvery; i++) {
      const f = yield* this.get(s, s.con, this.blk(s.con));
      const u = yield* this.get(s, s.con, UNDO + (this.now % 40 | 0));
      const rba = yield* this.redo(s, i ? .5 + this.rnd() * .7 : 2.5 + this.rnd() * 3);
      if (this.bufCon[f] === s.con) this.dirty(f, rba); if (this.bufCon[u] === s.con) this.dirty(u, rba);
    }
    yield* this.commit(s);
  }
  *report(s) {
    yield* this.parse(s, s.con);
    if (this.k.inmemory) { this.emit('im', { s }); yield { ev: 'CPU', t: .35 }; }
    else for (let i = 0; i < 7; i++) { this.emit('direct', { s }); yield { ev: 'direct path read', t: .12 * this.k.ioLatency }; yield { ev: 'CPU', t: .06 }; }
    const active = 1 + this.servers.filter(x => x.work).length, need = 48, grant = Math.min(this.k.pga * .2, this.k.pga / active);
    s.work = grant; s.pga = 5 + Math.min(need, grant); s.area = this.scn % 2 ? 'sort' : 'hash';
    const passes = grant >= need ? 0 : grant >= need / 6 ? 1 : 3;
    if (!passes) this.c.optimal++; else if (passes === 1) this.c.onepass++; else this.c.multipass++;
    yield { ev: 'CPU', t: .4 };
    for (let p = 0; p < passes * 3; p++) {
      s.spill = passes; this.emit('temp', { s, w: true }); yield { ev: 'direct path write temp', t: .16 * this.k.ioLatency };
      this.emit('temp', { s, w: false }); yield { ev: 'direct path read temp', t: .16 * this.k.ioLatency };
    }
    s.spill = 0; s.work = 0; s.pga = 5; s.area = ''; yield { ev: 'CPU', t: .1 };
  }
  *burn(s) { yield* this.parse(s, s.con); for (let i = 0; i < 4; i++) { yield* this.get(s, s.con, this.blk(s.con)); yield { ev: 'CPU', t: .7 }; } }
  begin(s) {
    const m = this.con(s.con).mix, u = this.rnd(); let a = 0, k = 0; for (; k < 3; k++) if (u < (a += m[k])) break;
    s.kind = ['SELECT', 'UPDATE', 'REPORT', 'CPU-HEAVY'][k];
    s.gen = [this.select, this.update, this.report, this.burn][k].call(this, s); s.cur = null; this.c.execs++; this.emit('sql', { s });
  }
  kill(s) { if (s.hard) { this.hardNow = Math.max(0, this.hardNow - 1); s.hard = false; } Object.assign(s, { con: 0, gen: null, cur: null, pga: 0, work: 0, area: '', spill: 0, ev: '', undo: false, kind: '' }); }

  cpuRates() {
    const dem = {}; let tot = 0;
    for (const s of this.servers) if (s.gen && s.cur && s.ev === 'CPU') { dem[s.con] = (dem[s.con] || 0) + 1; tot++; }
    this.cpuDemand = tot; const r = {}, C = this.k.cpus;
    if (!this.k.resmgr) { for (const c in dem) r[c] = Math.min(1, C / tot); return r; }
    // Resource Manager: share out CPU by shares, hand back what a PDB cannot use.
    let left = C; const open = new Set(Object.keys(dem)), got = {};
    while (open.size && left > 1e-6) {
      let sh = 0; for (const c of open) sh += this.con(+c).shares; let used = 0, done = [];
      for (const c of open) { const max = Math.min(dem[c], C * this.con(+c).limit / 100) - (got[c] || 0), g = Math.min(max, left * this.con(+c).shares / sh); got[c] = (got[c] || 0) + g; used += g; if (g >= max - 1e-6) done.push(c); }
      left -= used; if (!done.length) break; for (const c of done) open.delete(c);
    }
    for (const c in dem) r[c] = Math.min(1, got[c] / dem[c]); return r;
  }
  charge(s, ev, dt) {
    const cls = WAIT_CLASS[ev] || 'Configuration'; this._bucket.cls[cls] += dt; this._bucket.con[s.con] = (this._bucket.con[s.con] || 0) + dt;
    this.ev[ev] = (this.ev[ev] || 0) + dt;
  }
  stepServers(dt) {
    // Connect and disconnect sessions to match each PDB's workload.
    const have = {}; for (const s of this.servers) if (s.con) have[s.con] = (have[s.con] || 0) + 1;
    for (const c of this.cons) {
      const want = c.state === 'READ WRITE' && c.id > 2 ? SESSIONS[c.load] : 0; let h = have[c.id] || 0;
      if (h < want) { const s = this.servers.find(s => !s.con); if (s) { s.con = c.id; s.idle = this.rnd() * 1.5; s.pga = 4; this.emit('connect', { s }); } }
      else if (h > want) { const s = this.servers.find(s => s.con === c.id && !s.gen); if (s) this.kill(s); }
    }
    const rate = this.cpuRates();
    for (const s of this.servers) {
      if (!s.con) continue;
      if (!s.gen) { s.idle -= dt; s.ev = ''; if (s.idle <= 0) this.begin(s); else continue; }
      let guard = 0, left = dt;
      while (s.gen && guard++ < 20) {
        if (!s.cur) { const n = s.gen.next(s.ret); if (n.done) { s.gen = null; s.ev = ''; const c = this.con(s.con), m = THINK[c.load]; s.idle = -Math.log(1 - this.rnd() * .98) * m; break; } s.cur = n.value; }
        const y = s.cur; s.ev = typeof y.ev === 'function' ? y.ev() : y.ev;
        if (y.until) { if (y.until()) { s.cur = null; continue; } this.charge(s, s.ev, left); break; }
        const r = s.ev === 'CPU' ? Math.max(.02, rate[s.con] ?? 1) : 1, use = Math.min(left, y.t / r);
        if (s.ev === 'CPU' && this.k.resmgr && r < 1) { this.charge(s, 'CPU', use * r); this.charge(s, 'resmgr:cpu quantum', use * (1 - r)); s.throttled = true; } else { this.charge(s, s.ev, use); s.throttled = false; }
        y.t -= use * r; left -= use; if (y.t > 1e-6) break; s.cur = null; if (left <= 1e-6) break;
      }
    }
  }

  // ---------- PDB lifecycle ----------
  openPdb(id) { const c = this.con(id); if (c.state !== 'MOUNTED' || this.inst.state !== 'OPEN') return; c.state = 'READ WRITE'; this.log(`Pluggable database ${c.name} opened read write`, 'good'); this.emit('pdb', { id }); }
  closePdb(id) {
    const c = this.con(id); if (c.state !== 'READ WRITE' || id < 3) return;
    for (const s of this.servers) if (s.con === id) this.kill(s);
    this.cleanup = this.now + 3;
    const l = []; for (let i = 0; i < MAXBUF; i++) if (this.bufCon[i] === id) { if (this.bufDirty[i]) l.push(i); }
    if (l.length) this.emit('dbwr', { w: 0, list: l.slice(0, 24) });
    for (let i = 0; i < MAXBUF; i++) if (this.bufCon[i] === id) this.clearBuf(i);
    for (const [k, v] of this.lib) if (v.con === id) this.lib.delete(k);
    c.state = 'MOUNTED'; this.log(`Pluggable database ${c.name} closed. Its dirty buffers were written; the other PDBs kept running.`); this.emit('pdb', { id });
  }
  clonePdb() { const c = this.con(6); if (c.state !== 'ABSENT' || this.inst.state !== 'OPEN') return false; c.state = 'CREATING'; c.t = 5; this.log('CREATE PLUGGABLE DATABASE DEVPDB: copying PDB$SEED data files'); this.emit('clone'); return true; }
  unplugPdb(id) { const c = this.con(id); if (c.state !== 'MOUNTED' || id < 3) return; c.state = 'UNPLUGGED'; this.log(`${c.name} unplugged into ${c.name.toLowerCase()}.xml. Data files kept.`); this.emit('pdb', { id }); }
  plugPdb(id) { const c = this.con(id); if (c.state !== 'UNPLUGGED') return; c.state = 'MOUNTED'; this.log(`${c.name} plugged in from its XML manifest. State: MOUNTED`); this.emit('pdb', { id }); }

  // ---------- instance failure and recovery ----------
  crash() {
    if (this.inst.state !== 'OPEN') return;
    const inflight = this.servers.filter(s => s.undo).length;
    this.inst = { state: 'DOWN', t: 0, dirty: this.dirtyCount || 0, redo: Math.max(0, this.flushed - this.minRba), lost: this.head - this.flushed, inflight, reopen: this.cons.filter(c => c.id > 2 && c.state === 'READ WRITE').map(c => c.id), replay: [] };
    for (let i = 0; i < MAXBUF; i++) if (this.bufDirty[i]) this.inst.replay.push([this.bufCon[i], this.bufBlk[i], this.bufRba[i]]);
    for (const s of this.servers) this.kill(s);
    for (let i = 0; i < MAXBUF; i++) this.clearBuf(i); this.map.clear(); this.lib.clear(); this.hardNow = 0;
    this.head = this.flushed; this.lgwr.busy = false; this.lgwr.stuck = null; for (const w of this.dbw) { w.busy = false; w.list = []; } this.arc.busy = null;
    for (const c of this.cons) if (c.state === 'READ WRITE' || c.state === 'READ ONLY') c.state = 'MOUNTED';
    this.log('SHUTDOWN ABORT. The SGA is gone. Data files are fuzzy; committed redo is safe on disk.', 'bad'); this.emit('crash');
  }
  startup() { if (this.inst.state !== 'DOWN') return; this.inst.state = 'NOMOUNT'; this.inst.t = 1.6; this.log('STARTUP NOMOUNT: parameters read, SGA allocated, background processes started'); this.emit('startup'); }
  stepInst(dt) {
    const I = this.inst; if (I.state === 'OPEN' || I.state === 'DOWN') return;
    I.t -= dt;
    if (I.state === 'ROLLFORWARD') {
      const n = Math.ceil(dt * 60);
      for (let i = 0; i < n && I.replay.length; i++) { const [c, b, r] = I.replay.pop(); const f = this.victim(c); if (f >= 0) { this.place(f, c, b); this.bufDirty[f] = 1; this.bufRba[f] = r; this.bufHrba[f] = this.flushed; this.emit('replay', { f }); } }
      if (!I.replay.length && I.t <= 0) { this.con(1).state = 'READ WRITE'; this.con(2).state = 'READ ONLY'; I.state = 'ROLLBACK'; I.t = 1.5; this.log('Roll forward complete. Database opened; PDB$SEED read only'); }
      return;
    }
    if (I.t > 0) return;
    if (I.state === 'NOMOUNT') { I.state = 'MOUNT'; I.t = 1.4; this.log('ALTER DATABASE MOUNT: control file opened, data files and redo located'); }
    else if (I.state === 'MOUNT') { I.state = 'ROLLFORWARD'; I.t = 1.5; this.log(`Crash recovery: replaying ${I.redo.toFixed(0)} redo units over ${I.dirty} blocks`); }
    else if (I.state === 'ROLLBACK') {
      I.state = 'OPEN'; for (const id of I.reopen) { this.con(id).state = 'MOUNTED'; this.openPdb(id); }
      this.log(`SMON: ${I.inflight} uncommitted transaction(s) rolled back from undo. Recovery finished.`, 'good'); this.emit('recovered');
    }
  }

  step(dt) {
    dt = Math.min(dt, .05); this.now += dt;
    this.stepInst(dt);
    for (const c of this.cons) if (c.state === 'CREATING' && (c.t -= dt) <= 0) { c.state = 'MOUNTED'; this.log('DEVPDB created from PDB$SEED. State: MOUNTED', 'good'); this.emit('pdb', { id: 6 }); }
    if (this.inst.state === 'OPEN') { this.stepServers(dt); this.stepLgwr(dt); this.stepDbwr(dt); this.stepArch(dt); }
    this._bt = (this._bt || 0) + dt;
    if (this._bt >= .5) { const b = this._bucket; for (const c in b.cls) b.cls[c] /= this._bt; for (const c in b.con) b.con[c] /= this._bt; this.ash.push(b); if (this.ash.length > 120) this.ash.shift(); this._bucket = this.newBucket(); this._bt = 0; }
    const d = Math.exp(-dt / 8); for (const e in this.ev) this.ev[e] *= d;
    this._rt += dt;
    if (this._rt >= 1) { for (const m in this.c) { const v = (this.c[m] - (this._last[m] || 0)) / this._rt; this.rate[m] = this.rate[m] === undefined ? v : this.rate[m] * .6 + v * .4; } this._last = { ...this.c }; this._rt = 0; }
  }

  set(k, v) {
    if ((k === 'cacheFrames' || k === 'sharedPool' || k === 'inmemory') && this.k[k] !== v) this.mman = this.now + 4;
    this.k[k] = v;
    if (k === 'cacheFrames') for (let i = v; i < MAXBUF; i++) this.clearBuf(i); // the real pool writes dirty buffers first
    if (k === 'sharedPool') while (this.lib.size > v) this.lib.delete(this.lib.keys().next().value);
  }
  hitPct() { const g = this.rate.gets || 0; return g ? 100 * (1 - (this.rate.reads || 0) / g) : 0; }
  softPct() { const s = this.rate.soft || 0, h = this.rate.hard || 0; return s + h ? 100 * s / (s + h) : 0; }
  aas() { const b = this.ash.slice(-6); let t = 0; for (const x of b) for (const c in x.cls) t += x.cls[c]; return b.length ? t / b.length : 0; }
  /** Is this background process doing something right now? */
  bgBusy(id) {
    const t = this.now, open = this.inst.state === 'OPEN', rec = !open && this.inst.state !== 'DOWN';
    switch (id) {
      case 'lgwr': return this.lgwr.busy; case 'dbwn': return this.dbw.some(w => w.busy); case 'ckpt': return !!this.ckptActive; case 'arcn': return !!this.arc.busy;
      case 'smon': return rec; case 'pmon': return t < this.cleanup; case 'mman': return t < this.mman; case 'mmon': return open && t % 1 < .35; case 'vktm': return this.inst.state !== 'DOWN';
      case 'dbrm': return open && this.k.resmgr && this.servers.some(s => s.throttled); case 'lreg': return open && t % 6 < .8; case 'diag': return this.lgwr.stuck !== null; default: return false;
    }
  }
  topEvents(n = 5) { const t = Object.values(this.ev).reduce((a, b) => a + b, 0) || 1; return Object.entries(this.ev).sort((a, b) => b[1] - a[1]).slice(0, n).map(([e, v]) => ({ e, pct: 100 * v / t, cls: WAIT_CLASS[e] })); }
  /** The session with the most going on in its PGA; the walk-in PGA shows this one. */
  pgaStar() { let b = null, n = -1; for (const s of this.servers) if (s.con) { const v = s.pga + (s.spill ? 9 : 0) + (s.gen ? 1 : 0); if (v > n) { n = v; b = s; } } return b; }
  pgaUsed() { let t = 0; for (const s of this.servers) t += s.pga; return t; }
}
