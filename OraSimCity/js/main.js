import { Sim, CLASSES, CLASS_COLOR, DEFAULTS } from './sim.js';
import { PLACES, PLACE, DISTRICTS, SCENARIOS, TRACES, TOUR } from './content.js';

const $ = s => document.querySelector(s), root = document.documentElement;
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const store = { get(k) { try { return localStorage.getItem('orasimcity.' + k); } catch { return null; } }, set(k, v) { try { localStorage.setItem('orasimcity.' + k, v); } catch { } } };
const PDBC = [0, '#8f939e', '#d5d8de', '#1d9a8f', '#7c5ac7', '#e2a52b', '#3c7fdc'];
const sim = new Sim(); let world = null, speed = 1, paused = false, sel = null, coach = null, started = false;
const warm = s => { for (let i = 0; i < s * 40; i++) sim.step(.025); };
warm(45);

let night = store.get('night'); night = night === null ? matchMedia('(prefers-color-scheme:dark)').matches : night === '1';
root.toggleAttribute('data-night', night);

// ---------- 3D, with a text-only fallback ----------
const stub = new Proxy({}, { get: (t, k) => k in t ? t[k] : () => { }, set: (t, k, v) => (t[k] = v, true) });
try { const { World } = await import('./world.js'); world = new World($('#stage'), $('#labels'), sim, { night }); }
catch (e) { console.warn('3D unavailable:', e); world = stub; document.body.classList.add('no3d'); $('#stage').innerHTML = '<p>This browser could not start 3D graphics (WebGL 2). The simulation is still running: use Places, Break it and Trace SQL above, and watch the figures below.</p>'; }

const small = () => innerWidth <= 860;
function inset() {
  const L = !$('#left').hidden, R = !$('#right').hidden, co = !$('#coach').hidden;
  document.body.classList.toggle('docked', L && !small());
  world.resize(); if (small()) { const p = L ? $('#left') : R ? $('#right') : co ? $('#coach') : null; world.inset(0, 0, 0, p ? p.offsetHeight : 0); }
  else world.inset(L ? 354 : 0, R ? 354 : 0, 0, co ? $('#coach').offsetHeight * .8 : 0);
}
const show = (id, on) => { $(id).hidden = !on; inset(); };

// ---------- left panel ----------
let leftKey = null;
function openLeft(k) {
  if (leftKey === k || !k) { leftKey = null; show('#left', false); } else {
    leftKey = k; if (small()) closeRight(); const [t, f] = LEFT[k]; $('#lt').textContent = t; $('#lb').innerHTML = f(); $('#lb').scrollTop = 0; LEFT[k][2]?.(); show('#left', true);
  }
  if (coach && small()) { $('#coach').hidden = !!leftKey; inset(); }
  document.querySelectorAll('[data-open]').forEach(b => b.setAttribute('aria-expanded', b.dataset.open === leftKey));
}
const range = (k, label, min, max, step, unit, note) => `<div class="ctl"><label for="k-${k}"><span>${label}</span><output id="o-${k}"></output></label><input type="range" id="k-${k}" data-k="${k}" data-u="${unit}" min="${min}" max="${max}" step="${step}" value="${sim.k[k]}"><small>${note}</small></div>`;
const sw = (k, label, note) => `<div class="ctl sw"><label for="k-${k}">${label}</label><input type="checkbox" role="switch" id="k-${k}" data-k="${k}" ${sim.k[k] ? 'checked' : ''}><small>${note}</small></div>`;
const fmtK = (k, v, u) => k === 'cacheFrames' ? `${v} blocks` : k === 'ioLatency' ? `${v}× normal` : k === 'commitEvery' ? (v == 1 ? 'every row' : `every ${v} rows`) : `${v}${u}`;
const LEFT = {
  scenarios: ['Break it, then fix it', () => `<p>Each one restarts the city, sets up a problem, and offers a fix. Watch the activity chart below.</p>` + SCENARIOS.map(s => `<button class="item ${coach?.id === s.id ? 'on' : ''}" data-scn="${s.id}"><b>${s.name}</b><span>${s.text.slice(0, s.text.indexOf('.', 34) + 1)}</span></button>`).join('')],
  trace: ['Trace SQL', () => `<p>Follow the work through the city, one step at a time.</p>` + TRACES.map((t, i) => `${t.group ? `<h4>${t.group}</h4>` : TRACES[i - 1]?.group ? '<h4>SQL statements</h4>' : ''}<button class="item" data-trace="${t.id}"><b>${t.name}</b><span>${sim.con(t.con).name}, ${t.steps.length} steps</span></button>`).join('')],
  controls: ['Controls', () => `<p>Change the instance while it runs. To change one PDB, click it in the city.</p>
    <div class="row"><button class="btn" id="reset">Reset everything</button><button class="btn" id="seed">Create DEVPDB from seed</button></div>
    <h4>Memory</h4>` + range('cacheFrames', 'Buffer cache', 128, 1024, 32, '', 'DB_CACHE_SIZE. Each tile is one block.') + range('sharedPool', 'Shared pool', 16, 120, 4, ' cursors', 'SHARED_POOL_SIZE. How many cursors fit.') + range('pga', 'PGA target', 48, 1024, 16, ' MB', 'PGA_AGGREGATE_TARGET. Reports want about 48 MB each.') + sw('inmemory', 'In-Memory column store', 'INMEMORY_SIZE. Reports scan columns in memory.') +
    `<h4>SQL habits</h4>` + sw('binds', 'Use bind variables', 'Off means literals, so every statement hard parses.') + range('commitEvery', 'Commit', 1, 20, 1, '', 'Fewer commits, fewer waits on LGWR.') +
    `<h4>Redo and recovery</h4>` + range('logBuffer', 'Redo log buffer', 16, 256, 8, ' units', 'LOG_BUFFER.') + range('redoSize', 'Online redo log size', 50, 900, 10, ' units', 'Applies from the next log switch.') + range('mttr', 'Dirty blocks allowed', 5, 80, 5, '%', 'Stands in for FAST_START_MTTR_TARGET. Higher means slower crash recovery.') + range('writers', 'Database writers', 1, 4, 1, '', 'DB_WRITER_PROCESSES.') + sw('rman', 'RMAN archivelog backups', 'Backs up and deletes archived logs so the recovery area does not fill.') +
    `<h4>Host</h4>` + range('cpus', 'CPUs', 2, 24, 1, '', 'CPU_COUNT.') + range('ioLatency', 'Storage latency', .5, 6, .5, '', 'Affects reads, DBWn and LGWR.') + sw('resmgr', 'CDB resource plan', 'RESOURCE_MANAGER_PLAN. Uses each PDB’s shares and limit.') +
    `<h4>Failure</h4><div class="row"><button class="btn" id="crash">SHUTDOWN ABORT</button><button class="btn" id="startup">STARTUP</button></div>`, syncK],
  places: ['Places', () => `<input id="find" type="search" placeholder="Find LGWR, undo, vector…" aria-label="Find a place" autocomplete="off"><div id="pls"></div>`, () => { places(''); if (!small()) $('#find').focus(); }],
};
function places(q) {
  q = q.trim().toLowerCase(); let h = '';
  for (const d in DISTRICTS) { const l = PLACES.filter(p => p.d === d && (!q || (p.name + ' ' + p.what + ' ' + (p.params || []).join(' ')).toLowerCase().includes(q))); if (l.length) h += `<h4>${DISTRICTS[d].name}</h4>` + l.map(p => `<button class="pl" data-go="${p.id}"><i style="--c:${DISTRICTS[d].color}"></i>${p.name}</button>`).join(''); }
  $('#pls').innerHTML = h || '<p>No match. Try a process, a pool or a parameter name.</p>';
}
function syncK() { document.querySelectorAll('[data-k]').forEach(i => { const k = i.dataset.k; if (i.type === 'checkbox') i.checked = sim.k[k]; else { if (document.activeElement !== i) i.value = sim.k[k]; $('#o-' + k).textContent = fmtK(k, sim.k[k], i.dataset.u); } }); const c = $('#crash'); if (c) { c.disabled = sim.inst.state !== 'OPEN'; $('#startup').disabled = sim.inst.state !== 'DOWN'; $('#seed').disabled = sim.con(6).state !== 'ABSENT' || sim.inst.state !== 'OPEN'; } }

// ---------- right panel: one place ----------
const n0 = v => Math.round(v || 0).toLocaleString('en-US'), n1 = v => (v || 0).toFixed(1), pc = v => (v || 0).toFixed(0) + '%';
const conCount = id => { let n = 0, d = 0; for (let i = 0; i < sim.k.cacheFrames; i++) if (sim.bufCon[i] === id) { n++; d += sim.bufDirty[i]; } return [n, d]; };
const sess = id => sim.servers.filter(s => s.con && (!id || s.con === id)), act = id => sess(id).filter(s => s.gen).length;
function live(id, con) {
  const r = sim.rate, L = sim.lgwr, g = sim.groups[sim.cur], pend = sim.head - sim.flushed, cid = +(id.match(/^pdb(\d)/)?.[1] || 0);
  if (cid) { const c = sim.con(cid), [b, d] = conCount(cid); const o = [['State', c.state], ['Cached blocks', n0(b)]]; if (cid > 2) o.push(['Sessions', `${act(cid)} active of ${sess(cid).length}`], ['Dirty blocks', d]); return o; }
  const m = {
    clients: () => [['Sessions', sess().length], ['Executions /s', n1(r.execs)]], listener: () => [['Services', sim.cons.filter(c => c.state === 'READ WRITE').length], ['Sessions', sess().length]],
    servers: () => [['Active sessions', act()], ['PGA in use', n0(sim.pgaUsed()) + ' MB']], workarea: () => [['Optimal', n0(sim.c.optimal)], ['One-pass', n0(sim.c.onepass)], ['Multipass', n0(sim.c.multipass)], ['PGA target', sim.k.pga + ' MB']],
    buffer: () => [['Hit ratio', pc(sim.hitPct())], ['Dirty', n0(sim.dirtyCount)], ['Logical reads /s', n0(r.gets)], ['Physical reads /s', n1(r.reads)]],
    library: () => [['Soft parse', pc(sim.softPct())], ['Hard parses /s', n1(r.hard)], ['Cursors', `${sim.lib.size} of ${sim.k.sharedPool}`], ['Aged out', n0(sim.c.aged)]],
    logbuffer: () => [['Waiting for LGWR', pc(100 * pend / sim.k.logBuffer)], ['Redo units /s', n1(r.redo)]], lgwr: () => [['Status', L.stuck ? 'Stuck' : L.busy ? 'Writing' : 'Idle'], ['Commits /s', n1(r.commits)], ['Current SCN', n0(sim.scn)], ['Writes', n0(L.writes)]],
    dbwn: () => [['Blocks written /s', n1(r.dbwr)], ['Dirty', n0(sim.dirtyCount)]], ckpt: () => [['Blocks to recover', n0(sim.dirtyCount)], ['Redo to replay', n0(sim.flushed - sim.minRba)], ['Checkpoint', sim.ckptActive ? 'Running' : 'Complete'], ['Last SCN', n0(sim.lastCkptScn)]],
    smon: () => [['Instance', sim.inst.state]], mmon: () => [['Avg active sessions', n1(sim.aas())], ['Top event', sim.topEvents(1)[0]?.e || 'None']], dbrm: () => [['Plan', sim.k.resmgr ? 'Active' : 'Off'], ['CPU demand', `${sim.cpuDemand || 0} of ${sim.k.cpus}`]], lreg: () => [['Services registered', sim.cons.filter(c => c.state === 'READ WRITE').length]],
    redologs: () => [['Sequence', sim.seq], ['Current log', pc(Math.min(100, 100 * g.used / g.size))], ...sim.groups.map(g => ['Group ' + g.n, g.status + (g.archived || g.status === 'CURRENT' ? '' : ', not archived')])], arcn: () => [['Status', sim.arc.stuck ? 'Stuck' : sim.arc.busy ? 'Copying seq ' + sim.arc.busy.seq : 'Idle']], fra: () => [['Space used', pc(sim.fra)], ['Archived logs', sim.archived.length]],
    redofirst: () => [['Gate', sim.now < sim.wal ? 'DBWn waiting' : 'Open'], ['Times DBWn waited', n0(sim.c.wal)], ['Redo writes', n0(L.writes)], ['Blocks written', n0(sim.c.dbwr)]],
    sgaall: () => [['Cache hit', pc(sim.hitPct())], ['Soft parse', pc(sim.softPct())], ['Redo waiting', pc(100 * pend / sim.k.logBuffer)], ['Dirty blocks', n0(sim.dirtyCount)]], pgaall: () => [['In use', n0(sim.pgaUsed()) + ' MB'], ['Target', sim.k.pga + ' MB'], ['Optimal', n0(sim.c.optimal)], ['Spilled', n0(sim.c.onepass + sim.c.multipass)]],
    bgall: () => [['Busy now', Object.keys(BGS).filter(k => sim.bgBusy(k)).length + ' of ' + Object.keys(BGS).length], ['Instance', sim.inst.state]], uga: star, privsql: star, sortarea: () => areaLive('sort'), hasharea: () => areaLive('hash'), mman: () => [['Status', sim.bgBusy('mman') ? 'Resizing' : 'Waiting']], pmon: () => [['Status', sim.bgBusy('pmon') ? 'Cleaning up' : 'Watching']],
    inmemory: () => [['Column store', sim.k.inmemory ? 'Populated' : 'Off']], undo: () => con ? [['Container', sim.con(con).name]] : [['Transactions open', sim.servers.filter(s => s.undo).length]], temp: () => [['Sessions spilling', sim.servers.filter(s => s.spill && (!con || s.con === con)).length]],
  }[id]; return m ? m() : [];
}
// Overview panels: who is using shared and private memory, and what the crew is doing.
const bar = (title, parts, total, unit, mark) => `<h4>${title}</h4><div class="bar">${parts.filter(p => p[1] > 0).map(p => `<i style="--c:${p[2]};width:${(100 * p[1] / total).toFixed(1)}%"></i>`).join('')}${mark ? `<u style="left:${Math.min(99, 100 * mark / total).toFixed(1)}%"></u>` : ''}</div><div class="key">${parts.filter(p => p[1] > 0).map(p => `<span><i style="--c:${p[2]}"></i>${p[0]} ${n0(p[1])}${unit}</span>`).join('')}</div>`;
const chips = ids => `<div class="chips">${ids.map(i => `<button class="chip" data-go="${i}">${PLACE[i].name.split(':')[0]}</button>`).join('')}</div>`;
const BGS = { lgwr: 'Writes redo to disk', dbwn: 'Writes dirty blocks', ckpt: 'Signals checkpoints', smon: 'Recovers after a crash', pmon: 'Cleans up dead sessions', mmon: 'AWR, ADDM and ASH', lreg: 'Registers services', dbrm: 'Divides CPU', arcn: 'Archives redo', mman: 'Resizes SGA pools', pman: 'Starts other processes', reco: 'Settles distributed work', cjq0: 'Starts scheduled jobs', smco: 'Manages space', vktm: 'Keeps time', diag: 'Takes diagnostic dumps', rvwr: 'Writes flashback logs', fbda: 'Keeps row history' };
// LGWR and DBWn on one line: how far each has got through the redo stream.
function writers() {
  if (sim.inst.state !== 'OPEN') return '<h4>LGWR and DBWn</h4><p>The instance is not open. On restart, recovery replays the redo DBWn had not caught up with.</p>';
  const lag = Math.max(0, sim.flushed - sim.minRba), buf = Math.max(0, sim.head - sim.flushed), tot = Math.max(lag + buf, sim.k.redoSize * .6), a = 24, w = v => (100 - a) * v / tot, wait = sim.now < sim.wal;
  return `<h4>How far each writer has got</h4><div class="race"><div class="bar"><i style="--c:#4b8f5a;width:${a}%"></i><i style="--c:#ea2f1f;width:${w(lag).toFixed(1)}%"></i><i style="--c:#ff9a4a;width:${w(buf).toFixed(1)}%"></i></div><span style="left:${a}%"><b>DBWn</b></span><span class="up" style="left:${(a + w(lag)).toFixed(1)}%"><b>LGWR</b></span></div>
    <div class="key" style="display:grid"><span><i style="--c:#4b8f5a"></i>In the data files. Not needed for crash recovery.</span><span><i style="--c:#ea2f1f"></i>Redo on disk, blocks still dirty: ${n0(lag)} units to replay after a crash</span><span><i style="--c:#ff9a4a"></i>Still in the log buffer: ${n0(buf)} units</span></div>
    <p class="note">${wait ? 'DBWn is waiting at the gate for LGWR right now.' : 'DBWn can trail LGWR. It can never pass it.'} It has had to wait ${n0(sim.c.wal)} time${sim.c.wal === 1 ? '' : 's'}.</p><div class="row"><button class="pri" data-trace="writers">Step through it</button></div>
    <div class="duo"><b></b><b>LGWR</b><b>DBWn</b><span>Writes</span><span>Redo records</span><span>Whole blocks</span><span>To</span><span>Online redo logs</span><span>Data files</span><span>Pattern</span><span>Small, in sequence</span><span>Batches, scattered</span><span>When</span><span>At commit, or within about 3 seconds</span><span>At checkpoints, or when buffers are needed</span><span>Commit waits?</span><span>Yes</span><span>No</span></div>`;
}
function over(id) {
  if (['lgwr', 'dbwn', 'ckpt', 'redofirst'].includes(id)) return writers();
  const up = sim.inst.state !== 'DOWN', cs = sim.cons.filter(c => c.id !== 2);
  if (id === 'sgaall') { const p = cs.map(c => [c.name, conCount(c.id)[0], PDBC[c.id]]), used = p.reduce((a, b) => a + b[1], 0); p.push(['Free', up ? sim.k.cacheFrames - used : 0, '#8d8798']); const q = cs.map(c => [c.name, [...sim.lib.values()].filter(v => v.con === c.id).length, PDBC[c.id]]); q.push(['Free', up ? sim.k.sharedPool - sim.lib.size : 0, '#8d8798']); return bar('Who is using the buffer cache (blocks)', p, sim.k.cacheFrames, '') + bar('Who is using the library cache (cursors)', q, sim.k.sharedPool, '') + '<h4>Inside the SGA</h4>' + chips(['buffer', 'library', 'dictionary', 'result', 'logbuffer', 'large', 'java', 'streams', 'inmemory', 'vector', 'flashbuf', 'sharedio', 'memopt', 'fixed']); }
  if (id === 'pgaall') { const p = cs.map(c => [c.name, sess(c.id).reduce((a, s) => a + s.pga, 0), PDBC[c.id]]), t = sim.pgaUsed(), top = [...sess()].sort((a, b) => b.pga - a.pga).slice(0, 5); return bar('Private memory in use, by PDB', p, Math.max(sim.k.pga, t, 1) * 1.02, ' MB', sim.k.pga) + '<p class="where" style="margin-top:6px!important">The line marks PGA_AGGREGATE_TARGET.</p><h4>Largest PGAs</h4>' + top.map(s => `<div class="lrow"><i style="--c:${PDBC[s.con]}"></i><span>${sim.con(s.con).name}, ${s.gen ? s.kind.toLowerCase() : 'idle'}${s.spill ? ', spilling' : ''}</span><b>${n0(s.pga)} MB</b></div>`).join('') + '<h4>Inside a PGA</h4>' + chips(['uga', 'privsql', 'workarea', 'sortarea', 'hasharea', 'bitmaparea']); }
  if (id === 'bgall') return '<h4>On duty</h4>' + Object.entries(BGS).map(([k, t]) => { const b = up && sim.bgBusy(k), off = k === 'rvwr' || k === 'fbda' || k === 'dbrm' && !sim.k.resmgr; return `<button class="lrow" data-go="${k}"><i class="${b ? 'busy' : ''}"></i><span><b>${PLACE[k].name.split(':')[0]}</b> ${t}</span><em>${!up ? 'Stopped' : b ? 'Busy' : off ? 'Not in use' : 'Waiting'}</em></button>`; }).join('');
  return '';
}
const star = () => { const s = sim.pgaStar(); return s ? [['Session shown', `${sim.con(s.con).name} ${s.gen ? s.kind.toLowerCase() : 'idle'}`], ['Its PGA', n0(s.pga) + ' MB']] : [['Session shown', 'None']]; };
const areaLive = a => { const s = sim.servers.filter(s => s.work && s.area === a); return [['In use by', s.length + (s.length === 1 ? ' session' : ' sessions')], ['Spilling', s.filter(x => x.spill).length]]; };
const liveHtml = () => live(sel.id, sel.con).map(([k, v]) => `<div><dt>${k}</dt><dd ${String(v).length > 13 ? 'style="font-size:15px"' : ''}>${esc(v)}</dd></div>`).join('');
function pdbControls(id) {
  const c = sim.con(id), b = (a, t, p) => `<button class="${p ? 'pri' : 'btn'}" data-pdb="${a}">${t}</button>`; let h = '<div class="row" id="pdbb">';
  if (c.state === 'ABSENT') h += b('clone', 'Create from seed', 1); if (c.state === 'MOUNTED') h += b('open', 'Open', 1) + b('unplug', 'Unplug'); if (c.state === 'READ WRITE') h += b('close', 'Close immediate'); if (c.state === 'UNPLUGGED') h += b('plug', 'Plug back in', 1); h += '</div>';
  if (c.state === 'READ WRITE') h += `<div class="ctl"><label>Workload</label><div class="seg">${['Idle', 'Light', 'Normal', 'Heavy'].map((t, i) => `<button data-load="${i}" aria-pressed="${c.load === i}">${t}</button>`).join('')}</div></div>
    <div class="ctl"><label for="p-shares"><span>CPU shares</span><output>${c.shares}</output></label><input type="range" id="p-shares" data-p="shares" min="1" max="6" value="${c.shares}"><small>${sim.k.resmgr ? 'In force: the CDB plan is on.' : 'No effect until the CDB resource plan is on.'}</small></div>
    <div class="ctl"><label for="p-limit"><span>Utilization limit</span><output>${c.limit}%</output></label><input type="range" id="p-limit" data-p="limit" min="10" max="100" step="10" value="${c.limit}"><small>The most CPU it may use, even on a quiet host.</small></div>
    <div class="ctl"><label for="p-cap"><span>Share of buffer cache</span><output>${Math.round(c.cap * 100)}%</output></label><input type="range" id="p-cap" data-p="cap" min="10" max="100" step="5" value="${c.cap * 100}"><small>Stands in for SGA_TARGET in the PDB.</small></div>`;
  return h;
}
function openPlace(id, con, fly = true) {
  const p = PLACE[id]; if (!p) return; sel = { id, con }; const cid = +(id.match(/^pdb(\d)/)?.[1] || 0);
  if (small()) openLeft(null); $('#rt').textContent = p.name + (con && DISTRICTS[p.d] === DISTRICTS.storage ? ` in ${sim.con(con).name}` : '');
  $('#rb').innerHTML = `<p class="where">${DISTRICTS[p.d].name}</p><dl class="live" id="lv">${liveHtml()}</dl>${cid > 2 ? `<div id="pc">${pdbControls(cid)}</div>` : ''}<p>${p.what}</p><div id="ov">${over(id)}</div><ul>${p.how.map(x => `<li>${x}</li>`).join('')}</ul><div class="mt"><b>In a multitenant database</b>${p.mt}</div>` +
    (p.sql ? `<div class="sqlh"><h4>See it in your own database</h4><button id="copy">Copy</button></div><pre tabindex="0"><code>${esc(p.sql)}</code></pre>` : '') + (p.params ? `<h4>Parameters</h4><div class="params">${p.params.join('<br>')}</div>` : '');
  $('#rb').scrollTop = 0; if (small()) $('#coach').hidden = true; show('#right', true); world.select(id); if (fly) world.focus(id, con); hash(id);
}
function closeRight() { sel = null; if (coach && small()) $('#coach').hidden = false; show('#right', false); world.select(null); }
function hash(h) { try { history.replaceState(null, '', h ? '#' + h : location.pathname + location.search); } catch { } }

// ---------- coach: tour, trace and scenario all speak through one card ----------
function setCoach(c) { coach = c; if (c) { if (small()) { openLeft(null); } closeRight(); } drawCoach(); }
function drawCoach() {
  if (!coach) { show('#coach', false); setView(0); world.tracing = false; return; }
  const c = coach, B = (id, t, p, d) => `<button class="${p ? 'pri' : 'btn'}" id="${id}" ${d ? 'disabled' : ''}>${t}</button>`; $('#cs').innerHTML = '';
  if (c.kind === 'tour') { const [at, t, x] = TOUR[c.i]; $('#cn').textContent = `Tour, stop ${c.i + 1} of ${TOUR.length}`; $('#ct').textContent = t; $('#cp').textContent = x; $('#cb').innerHTML = B('cprev', 'Back', 0, !c.i) + (c.i < TOUR.length - 1 ? B('cnext', 'Next', 1) : B('cbreak', 'Break something', 1)); show('#coach', true); world.focus(at, at === 'servers' ? 3 : 0); }
  if (c.kind === 'trace') { const s = c.t.steps[c.i]; $('#cn').textContent = `${c.t.name}, step ${c.i + 1} of ${c.t.steps.length}`; $('#ct').textContent = s.title; $('#cp').textContent = s.text; if (!c.i || !small()) $('#cs').innerHTML = `<pre><code>${esc(c.t.sql)}</code></pre>`; $('#cb').innerHTML = B('cprev', 'Back', 0, !c.i) + (c.i < c.t.steps.length - 1 ? B('cnext', 'Next', 1) : B('cdone', 'Finish', 1)) + (s.from ? B('cagain', 'Replay') : ''); show('#coach', true); world.tracing = true; setView(c.t.con); world.focus(s.at, c.t.con); if (s.from) { const f = () => world.trace(s.from, s.at, c.t.con, ['logbuffer', 'lgwr', 'redologs'].includes(s.at) ? '#ff7a14' : s.at === 'dbwn' || s.from === 'dbwn' ? '#ea2f1f' : 0); f(); clearTimeout(c.to); c.to = setTimeout(() => coach === c && c.t.steps[c.i] === s && f(), 1500); } }
  if (c.kind === 'scn') { const s = c.s; $('#cn').textContent = 'Scenario'; $('#ct').textContent = s.name; $('#cp').textContent = c.fixed ? s.after : s.text; if (!c.fixed) $('#cs').innerHTML = `<div class="watch">${s.watch}</div>`; $('#cb').innerHTML = (s.fix && !c.fixed ? B('cfix', s.fixName, 1) : '') + (c.fixed ? B('cagain', 'Run it again') : '') + B('cmore', 'Other scenarios') + (s.at !== 'home' ? B('cread', 'Explain this place') : ''); show('#coach', true); }
}
function runScenario(id) {
  const s = SCENARIOS.find(x => x.id === id); if (!s) return; changed = id !== 'steady'; world.mute = true; sim.reset(); warm(id === 'steady' ? 30 : 22); s.apply(sim); world.mute = false; if (id === 'clone') sim.emit('clone');
  if (leftKey !== null && leftKey !== 'scenarios') openLeft(null); coach = { kind: 'scn', id, s }; closeRight(); if (small()) openLeft(null); else if (leftKey) { document.querySelectorAll('[data-scn]').forEach(b => b.classList.toggle('on', b.dataset.scn === id)); }
  setPaused(false); drawCoach(); if (s.at === 'home') world.home(); else { const k = s.at; id === 'noisy' ? world.focus(k) : world.focus(k); } hash('scenario-' + id); buildView();
}
const startTrace = id => { const t = TRACES.find(x => x.id === id); if (t) { calm(!sim.open(t.con)); openLeft(null); setCoach({ kind: 'trace', t, i: 0 }); hash('trace-' + id); } };
// Tours and traces describe a healthy city, so leave any scenario behind first.
let changed = false; const calm = force => { if (!changed && !force && sim.inst.state === 'OPEN') return; changed = false; world.mute = true; sim.reset(); warm(30); world.mute = false; };
const startTour = () => { calm(); openLeft(null); setCoach({ kind: 'tour', i: 0 }); hash('tour'); };
const step = d => { if (!coach || coach.kind === 'scn') return; const n = coach.i + d, max = coach.kind === 'tour' ? TOUR.length : coach.t.steps.length; if (n < 0 || n >= max) return; coach.i = n; drawCoach(); };

// ---------- dock ----------
const ICON = { play: '<svg viewBox="0 0 16 16"><path d="M3 1l11 7-11 7z"/></svg>', pause: '<svg viewBox="0 0 16 16"><path d="M3 2h4v12H3zM9 2h4v12H9z"/></svg>' };
function setPaused(p) { paused = p; $('#pause').innerHTML = p ? ICON.play : ICON.pause; $('#pause').setAttribute('aria-label', p ? 'Play' : 'Pause'); $('#pause').title = (p ? 'Play' : 'Pause') + ' (space)'; }
const SPEEDS = [.25, .5, 1, 2, 4]; function setSpeed(v) { speed = v; $('#speed').textContent = v + '×'; $('#speed').setAttribute('aria-label', `Speed ${v} times`); }
let viewCon = 0; function setView(c) { if (viewCon === c) return; viewCon = c; world.viewCon = c; buildView(); }
let vsig = ''; function buildView() { const sig = viewCon + sim.cons.map(c => c.state).join(); if (sig === vsig) return; vsig = sig; $('#view').innerHTML = `<button data-v="0" aria-pressed="${!viewCon}">All containers</button>` + sim.cons.filter(c => c.state !== 'ABSENT' && c.id !== 2).map(c => `<button data-v="${c.id}" aria-pressed="${viewCon === c.id}" class="${c.state === 'READ WRITE' ? '' : 'off'}" title="${c.state}"><i style="--c:${PDBC[c.id]}"></i>${c.name}</button>`).join(''); }
function chart() {
  const cv = $('#ash'), w = cv.clientWidth, h = cv.clientHeight; if (!w || !h) return; const r = Math.min(2, devicePixelRatio || 1); if (cv.width !== (w * r | 0)) cv.width = w * r; if (cv.height !== (h * r | 0)) cv.height = h * r;
  const x = cv.getContext('2d'); x.setTransform(r, 0, 0, r, 0, 0); x.clearRect(0, 0, w, h); const A = sim.ash.slice(-120), L = 26, bw = (w - L) / 120; let mx = sim.k.cpus + 2; for (const b of A) { let t = 0; for (const c of CLASSES) t += b.cls[c]; mx = Math.max(mx, t * 1.1); }
  A.forEach((b, i) => { let y = h; for (const c of CLASSES) { const v = b.cls[c] / mx * (h - 4); if (v < .2) continue; x.fillStyle = c === 'Configuration' ? '#b98a5e' : c === 'Concurrency' ? '#d8476a' : CLASS_COLOR[c]; x.fillRect(L + (120 - A.length + i) * bw, y - v, bw + .6, v); y -= v; } });
  const cy = h - sim.k.cpus / mx * (h - 4); x.strokeStyle = '#fff7eacc'; x.setLineDash([5, 4]); x.beginPath(); x.moveTo(L, cy); x.lineTo(w, cy); x.stroke(); x.setLineDash([]); x.fillStyle = '#fff7ea'; x.font = '600 13px Archivo,sans-serif'; x.fillText(sim.k.cpus, 2, cy + 4); x.textAlign = 'right'; x.lineWidth = 4; x.strokeStyle = '#2a2130'; x.font = '13px Archivo,sans-serif'; x.strokeText('Active sessions, dashed line = CPUs', w - 4, 12); x.fillText('Active sessions, dashed line = CPUs', w - 4, 12); x.textAlign = 'left'; x.lineWidth = 1;
}
let asig = null; function dock() {
  $('#ev').innerHTML = sim.inst.state === 'OPEN' ? sim.topEvents(small() ? 5 : 4).filter(e => e.pct >= .5).map(e => `<li><i style="--c:${e.cls === 'Configuration' ? '#b98a5e' : e.cls === 'Concurrency' ? '#d8476a' : CLASS_COLOR[e.cls]}"></i><span title="${e.e}">${e.e}</span><b>${e.pct.toFixed(0)}%</b></li>`).join('') : `<li><i style="--c:#ff9a84"></i><span>Instance: ${sim.inst.state}</span></li>`;
  const r = sim.rate, S = [['Cache hit', pc(sim.hitPct()), sim.hitPct() < 80], ['Soft parse', pc(sim.softPct()), sim.softPct() < 60], ['Commits /s', n1(r.commits), r.commits < .3], ['Dirty blocks', n0(sim.dirtyCount)], ['PGA used', n0(sim.pgaUsed()) + ' MB', sim.pgaUsed() > sim.k.pga * 1.3], ['FRA used', pc(sim.fra), sim.fra > 85]];
  $('#st').innerHTML = S.map(([k, v, b]) => `<div class="${b ? 'bad' : ''}"><dt>${k}</dt><dd>${v}</dd></div>`).join('');
  const a = sim.alert[0]; if (a !== asig) { asig = a; $('#al').innerHTML = sim.alert.slice(0, 30).map(a => `<p class="${a.level}"><time>${String(a.t / 60 | 0).padStart(2, '0')}:${String(a.t % 60 | 0).padStart(2, '0')}</time> ${esc(a.text)}</p>`).join(''); }
  buildView(); if (leftKey === 'controls') syncK();
  if (sel) { const l = $('#lv'); if (l) l.innerHTML = liveHtml(); const o = $('#ov'); if (o && o.innerHTML && !o.matches(':hover') && !o.contains(document.activeElement)) o.innerHTML = over(sel.id); else if (o && o.matches(':hover') && sel.id === 'bgall') o.querySelectorAll('[data-go]').forEach(b => { const on = sim.bgBusy(b.dataset.go); b.firstElementChild.className = on ? 'busy' : ''; }); const pid = +(sel.id.match(/^pdb(\d)/)?.[1] || 0); if (pid > 2) { const st = sim.con(pid).state + sim.k.resmgr; if (sel.st !== undefined && sel.st !== st) $('#pc').innerHTML = pdbControls(pid); sel.st = st; } }
}

// ---------- events ----------
document.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
  if (d.open) return openLeft(d.open); if (d.close === 'left') return openLeft(null); if (d.close === 'right') { closeRight(); return hash(''); }
  if (d.scn) return runScenario(d.scn); if (d.trace) return startTrace(d.trace); if (d.go) return openPlace(d.go); if (d.id && b.classList.contains('lab')) return openPlace(d.id);
  if (d.v) return setView(+d.v);
  const pid = sel && +(sel.id.match(/^pdb(\d)/)?.[1] || 0);
  if (d.pdb) { ({ clone: () => sim.clonePdb(), open: () => sim.openPdb(pid), close: () => sim.closePdb(pid), unplug: () => sim.unplugPdb(pid), plug: () => sim.plugPdb(pid) })[d.pdb](); $('#pc').innerHTML = pdbControls(pid); return dock(); }
  if (d.load) { sim.con(pid).load = +d.load; $('#pc').innerHTML = pdbControls(pid); return; }
  switch (b.id) {
    case 'brand': closeRight(); openLeft(null); if (coach) setCoach(null); world.home(); hash(''); break;
    case 'tour': case 'gotour': begin(); startTour(); break; case 'go': begin(); break;
    case 'night': setNight(!night); break; case 'tags': toggleTags(); break; case 'helpb': help(); break;
    case 'pause': setPaused(!paused); break; case 'speed': setSpeed(SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]); break;
    case 'more': { const on = document.body.classList.toggle('more'); b.setAttribute('aria-expanded', on); inset(); dock(); break; }
    case 'cx': case 'cdone': setCoach(null); hash(''); break; case 'cnext': step(1); break; case 'cprev': step(-1); break;
    case 'cbreak': setCoach(null); openLeft('scenarios'); break; case 'cmore': if (leftKey !== 'scenarios') openLeft('scenarios'); break;
    case 'cagain': coach.kind === 'scn' ? runScenario(coach.id) : drawCoach(); break; case 'cfix': coach.s.fix(sim); coach.fixed = true; drawCoach(); syncKIf(); break; case 'cread': { const at = coach.s.at; openPlace(at); break; }
    case 'reset': changed = false; world.mute = true; sim.reset(); warm(30); world.mute = false; if (coach) setCoach(null); syncK(); break; case 'seed': sim.clonePdb(); world.focus('pdb6'); break;
    case 'crash': sim.crash(); syncK(); break; case 'startup': sim.startup(); syncK(); break;
    case 'copy': copy(PLACE[sel.id].sql, b); break; case 'hx': $('#help').close(); break;
  }
});
const syncKIf = () => leftKey === 'controls' && syncK();
async function copy(t, b) { let ok = false; try { await navigator.clipboard.writeText(t); ok = true; } catch { const r = document.createRange(); r.selectNodeContents($('#rb pre')); const s = getSelection(); s.removeAllRanges(); s.addRange(r); } b.textContent = ok ? 'Copied' : 'Selected, press Ctrl+C'; setTimeout(() => b.textContent = 'Copy', 1800); }
document.addEventListener('input', e => {
  const i = e.target; if (i.id === 'find') return places(i.value);
  if (i.dataset.k) { sim.set(i.dataset.k, i.type === 'checkbox' ? i.checked : +i.value); syncK(); }
  if (i.dataset.p) { const c = sim.con(+sel.id.slice(3)), v = +i.value; c[i.dataset.p] = i.dataset.p === 'cap' ? v / 100 : v; i.previousElementSibling.querySelector('output').textContent = i.dataset.p === 'shares' ? v : v + '%'; }
});
function setNight(n) { night = n; root.toggleAttribute('data-night', n); world.setNight(n); store.set('night', n ? '1' : '0'); }
function toggleTags() { world.showLabels = !(world.showLabels ?? true); $('#tags').setAttribute('aria-pressed', !!world.showLabels); }
function help() {
  $('#help').innerHTML = `<div style="display:flex;justify-content:space-between"><h2>How to read the city</h2><button class="x" id="hx" aria-label="Close">&times;</button></div>
  <p>Front to back: clients, the listener, server processes, the SGA on its red plateau, then the containers and their files. Background processes are on the left. Redo and recovery are on the right, with one session’s PGA opened up beside the houses.</p>
  <h3>Colors</h3><table>${sim.cons.map(c => `<tr><td><i style="background:${PDBC[c.id]}"></i>${c.name}</td><td>${{ 1: 'Root', 2: 'Seed template', 6: 'Not created yet at the start' }[c.id] || 'Its blocks, cursors, sessions and files'}</td></tr>`).join('')}<tr><td><i style="background:#ea2f1f"></i>Red tile</td><td>Dirty block: changed in memory, not yet in the data file</td></tr><tr><td><i style="background:#ff7a14"></i>Orange</td><td>Redo</td></tr></table>
  <h3>Lamp above each house</h3><table>${CLASSES.map(c => `<tr><td><i style="background:${CLASS_COLOR[c]}"></i>${c}</td><td>${{ CPU: 'Running, or queued for CPU', Scheduler: 'Held back by Resource Manager', 'User I/O': 'Waiting for a read, or for temp', Commit: 'Waiting for LGWR', Concurrency: 'Waiting for a latch', Configuration: 'Waiting on log space, a log switch or free buffers' }[c]}</td></tr>`).join('')}</table>
  <h3>Moving around</h3><table><tr><td>Drag</td><td>Turn the city</td></tr><tr><td>Right-drag, or two fingers</td><td>Move across it</td></tr><tr><td>Scroll or pinch</td><td>Zoom</td></tr><tr><td>Click, double-click</td><td>Open a place, fly to it</td></tr><tr><td>Space</td><td>Pause</td></tr><tr><td>, and .</td><td>Slower, faster</td></tr><tr><td>H N L</td><td>Overview, night, labels</td></tr><tr><td>T S Q C /</td><td>Tour, scenarios, trace SQL, controls, places</td></tr><tr><td>Left and right arrows</td><td>Step through a tour or trace</td></tr></table>
  <h3>How far to trust it</h3><p>The order of events and the reasons sessions wait follow Oracle’s documented architecture. Sizes, counts and timing are scaled so you can see them. It covers a single instance with dedicated servers, local undo and ARCHIVELOG mode. RAC, Exadata, Data Guard and shared servers are left out. Always test on your own system.</p>`;
  $('#help').showModal();
}
addEventListener('keydown', e => {
  if (e.target.matches('input,select,textarea') || e.ctrlKey || e.metaKey || e.altKey) { if (e.key === 'Escape') e.target.blur(); return; } if ($('#help').open || !started && e.key !== 'Enter') return; const k = e.key.toLowerCase();
  if (k === ' ') { if (e.target.closest('button,a')) return; e.preventDefault(); setPaused(!paused); } else if (k === 'escape') { if (sel) closeRight(); else if (leftKey) openLeft(null); else if (coach) setCoach(null); }
  else if (k === 'arrowright') step(1); else if (k === 'arrowleft') step(-1); else if (k === 'h') world.home(); else if (k === 'n') setNight(!night); else if (k === 'l') toggleTags(); else if (k === 't') startTour(); else if (k === 's') openLeft('scenarios'); else if (k === 'q') openLeft('trace'); else if (k === 'c') openLeft('controls'); else if (k === '/') { e.preventDefault(); openLeft('places'); } else if (k === '?') help();
  else if (k === ',' || k === '.') setSpeed(SPEEDS[Math.max(0, Math.min(4, SPEEDS.indexOf(speed) + (k === '.' ? 1 : -1)))]);
});
world.onPick = h => { if (!started) return; if (h) { const con = h.id === 'servers' || h.id === 'workarea' ? sim.servers[h.i]?.con : h.con; openPlace(h.id, h.con, false); if (con && h.i !== undefined) sel.con = con; } else if (sel) { closeRight(); hash(''); } };
world.onHover = (h, x, y) => { const t = $('#tip'); if (!h || !started) { t.hidden = true; return; } let s = PLACE[h.id]?.name || ''; if (h.id === 'buffer' && h.i !== undefined) { const c = sim.bufCon[h.i]; s = c ? `${sim.con(c).name} block${sim.bufBlk[h.i] > 899999 ? ', dictionary' : sim.bufBlk[h.i] > 499999 ? ', undo' : ''}${sim.bufDirty[h.i] ? ', dirty' : ', clean'}` : h.i < sim.k.cacheFrames ? 'Free buffer' : 'Not allocated'; } else if ((h.id === 'servers' || h.id === 'workarea') && h.i !== undefined) { const v = sim.servers[h.i]; s = v.con ? `${sim.con(v.con).name}: ${v.gen ? `${v.kind}, ${v.ev === 'CPU' ? 'on CPU' : v.ev}` : 'idle'}` : 'No session'; } else if (h.con) s += ` in ${sim.con(h.con).name}`; t.textContent = s; t.hidden = false; t.style.left = Math.min(innerWidth - 250, x + 14) + 'px'; t.style.top = y + 16 + 'px'; };
function begin() { if (started) return; started = true; $('#boot').classList.add('gone'); setTimeout(() => $('#boot').remove(), 600); }
function route() { const h = location.hash.slice(1); if (!h) return false; if (h === 'tour') startTour(); else if (h.startsWith('scenario-')) runScenario(h.slice(9)); else if (h.startsWith('trace-')) startTrace(h.slice(6)); else if (PLACE[h]) openPlace(h); else return false; return true; }
addEventListener('hashchange', () => { begin(); route(); });
addEventListener('resize', () => { inset(); });

setPaused(false); setSpeed(1); buildView(); inset(); dock(); chart(); world.home(true); if (location.hash && route()) begin();
let last = performance.now(), slow = 0, fr = 0, tick = 0;
function frame(now) {
  requestAnimationFrame(frame); const raw = (now - last) / 1000; last = now; const dt = Math.min(.1, raw); let sd = paused ? 0 : dt * speed; const tot = sd; while (sd > 1e-5) { const q = Math.min(.025, sd); sim.step(q); sd -= q; }
  world.update(dt, tot); tick += dt; if (tick > .25) { tick = 0; dock(); chart(); }
  // Ease off on slow machines: lower resolution first, then shadows.
  if (raw < .5) { fr++; slow += raw; if (fr === 90) { if (slow / fr > 1 / 24) world.lighter(); fr = slow = 0; } }
}
requestAnimationFrame(frame);
window.orasimcity = { sim, world, runScenario, startTrace, openPlace, begin };
