// The 3D city. It reads the model and draws it; it never changes the model.
import * as THREE from 'three';
import { OrbitControls } from '../vendor/OrbitControls.js';
import { PLACE, DISTRICTS } from './content.js';
import { MAXBUF, NSERV, WAIT_CLASS, CLASS_COLOR } from './sim.js';

export const PDB_COLOR = [0, '#8f939e', '#d5d8de', '#1d9a8f', '#7c5ac7', '#e2a52b', '#3c7fdc'];
const PC = PDB_COLOR.map(c => new THREE.Color(c || '#4a4f5c'));
const RED = new THREE.Color('#ea2f1f'), FREE = new THREE.Color('#565b68'), WHITE = new THREE.Color('#ffffff'), OFF = new THREE.Color('#2a2c34'), ORANGE = new THREE.Color('#ff7a14');
const TILE = 1.05, SIDE = 32, BX = -20, BZ = 6, TOP = 1.6;
const ISL = [0, -70, -42, -14, 14, 42, 70], IZ = -67;
const POS = {
  clients: [0, 76, 9], listener: [0, 61, 9], servers: [0, 45, 6], workarea: [0, 41, 3],
  buffer: [BX, BZ, 4], library: [13, 13, 8], dictionary: [28, 16, 7], result: [28, 6, 4.5], logbuffer: [40, 13, 4],
  large: [8, -10, 6], inmemory: [23, -13, 8], vector: [38, -11, 11], streams: [-37, -20, 3], java: [-26, -20, 6], sharedio: [-16.5, -20, 5], memopt: [-8, -20, 5], flashbuf: [-1, -20, 6], fixed: [-42, 18, 6],
  lgwr: [56, 13, 8], dbwn: [-14, -36, 12], ckpt: [12, -36, 14], smon: [-62, 8, 9], pmon: [-62, 24, 7], mmon: [-62, -9, 10], lreg: [-59, 33, 17], dbrm: [-60, -25, 12],
  sgaall: [0, 2, 8], pgaall: [72, 47, 8], bgall: [-68, 8, 8],
  redofirst: [36, -36, 7], uga: [61, 47, 5], privsql: [70, 47, 5], sortarea: [77.5, 47, 7], hasharea: [82.3, 47, 7], bitmaparea: [87.1, 47, 7],
  redologs: [74, 13, 6], arcn: [74, -6, 7], fra: [76, -27, 6], control: [56, -26, 6],
};
for (let i = 1; i < 7; i++) POS['pdb' + i] = [ISL[i], IZ, 12];
const SHOPS = ['pman', 'reco', 'cjq0', 'smco', 'mman', 'vktm', 'diag', 'rvwr', 'fbda']; SHOPS.forEach((id, i) => { POS[id] = [-79, -19 + i * 6.5, 6]; });
const BG = ['lgwr', 'dbwn', 'ckpt', 'smon', 'pmon', 'mmon', 'lreg', 'dbrm', 'arcn', ...SHOPS];
const SUB = { system: [-7.5, 7], undo: [-2.5, 8.5], temp: [2.5, 8.5], users: [7.5, 7] };

// Collect simple solids into one mesh per building, colored per vertex.
class Kit {
  constructor() { this.p = []; this.n = []; this.c = []; }
  add(g, x, y, z, col, ry = 0, rx = 0, rz = 0) {
    g = g.index ? g.toNonIndexed() : g; const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)).setPosition(x, y, z);
    g.applyMatrix4(m); const c = new THREE.Color(col), P = g.attributes.position, N = g.attributes.normal;
    for (let i = 0; i < P.count; i++) { this.p.push(P.getX(i), P.getY(i), P.getZ(i)); this.n.push(N.getX(i), N.getY(i), N.getZ(i)); this.c.push(c.r, c.g, c.b); } return this;
  }
  box(w, h, d, x, y, z, c, ry) { return this.add(new THREE.BoxGeometry(w, h, d), x, y + h / 2, z, c, ry); }
  cyl(r, h, x, y, z, c, r2 = r, seg = 20) { return this.add(new THREE.CylinderGeometry(r2, r, h, seg), x, y + h / 2, z, c); }
  dome(r, x, y, z, c) { return this.add(new THREE.SphereGeometry(r, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), x, y, z, c); }
  roof(w, h, d, x, y, z, c) { const s = new THREE.Shape([new THREE.Vector2(-w / 2, 0), new THREE.Vector2(w / 2, 0), new THREE.Vector2(0, h)]); return this.add(new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false }), x, y, z - d / 2, c); }
  geo() { const g = new THREE.BufferGeometry(); for (const [k, a] of [['position', this.p], ['normal', this.n], ['color', this.c]]) g.setAttribute(k, new THREE.Float32BufferAttribute(a, 3)); return g; }
}

export class World {
  constructor(el, labelEl, sim, opts = {}) {
    this.sim = sim; this.el = el; this.labelEl = labelEl; this.time = 0; this.viewCon = 0; this.picks = []; this.sel = null;
    const R = this.R = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    R.shadowMap.enabled = true; R.shadowMap.type = THREE.PCFSoftShadowMap; R.toneMapping = THREE.NeutralToneMapping;
    this.ratio = Math.min(devicePixelRatio || 1, 1.75); R.setPixelRatio(this.ratio); el.appendChild(R.domElement);
    this.scene = new THREE.Scene(); this.cam = new THREE.PerspectiveCamera(38, 1, 1, 900);
    this.ctl = new OrbitControls(this.cam, R.domElement);
    Object.assign(this.ctl, { enableDamping: true, dampingFactor: .08, maxPolarAngle: 1.42, minDistance: 12, maxDistance: 330, screenSpacePanning: false, zoomToCursor: true });
    this.ctl.addEventListener('start', () => { this.fly = null; });
    this.sun = new THREE.DirectionalLight('#fff3dc', 3); this.sun.position.set(-70, 110, 70); this.sun.castShadow = true;
    const s = this.sun.shadow; s.mapSize.set(2048, 2048); Object.assign(s.camera, { left: -115, right: 115, top: 115, bottom: -115, near: 10, far: 320 }); s.bias = -.0006; s.normalBias = .12;
    this.hemi = new THREE.HemisphereLight('#dff3ff', '#a08f74', 1.5); this.scene.add(this.sun, this.hemi);
    this.mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .82 });
    this.glow = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .5, emissive: '#ffcf7a', emissiveIntensity: 0 });
    this.ground(); this.sga(); this.houses(); this.pgaHouse(); this.people(); this.process(); this.redo(); this.islands(); this.parts(); this.labels();
    this.setNight(!!opts.night); this.pickSetup(); this.resize(); this.home(true);
    sim.on((t, d) => this.event(t, d));
  }
  mesh(kit, id, parent = this.scene, x = 0, y = 0, z = 0, mat = this.mat) {
    const m = new THREE.Mesh(kit.geo ? kit.geo() : kit, mat); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; parent.add(m);
    if (id) { m.userData.id = id; this.picks.push(m); } return m;
  }
  inst(geo, n, mat, id, shadow = true) {
    const m = new THREE.InstancedMesh(geo, mat, n); m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.frustumCulled = false; m.castShadow = m.receiveShadow = shadow;
    for (let i = 0; i < n; i++) m.setColorAt(i, WHITE); if (id) { m.userData.id = id; this.picks.push(m); } this.scene.add(m); return m;
  }
  put(m, i, x, y, z, sx = 1, sy = 1, sz = 1, ry = 0) { const d = this.dummy ||= new THREE.Object3D(); d.position.set(x, y, z); d.rotation.set(0, ry, 0); d.scale.set(sx, sy, sz); d.updateMatrix(); m.setMatrixAt(i, d.matrix); }

  // ---------- land ----------
  ground() {
    this.sea = new THREE.Mesh(new THREE.CircleGeometry(700, 48), new THREE.MeshStandardMaterial({ color: '#2b93a8', roughness: .35 })); this.sea.rotation.x = -Math.PI / 2; this.sea.position.y = -2.4; this.sea.receiveShadow = true; this.scene.add(this.sea);
    const w = 196, d = 190, r = 26, s = new THREE.Shape(), X = w / 2, Z = d / 2;
    s.moveTo(-X + r, -Z); s.lineTo(X - r, -Z); s.quadraticCurveTo(X, -Z, X, -Z + r); s.lineTo(X, Z - r); s.quadraticCurveTo(X, Z, X - r, Z); s.lineTo(-X + r, Z); s.quadraticCurveTo(-X, Z, -X, Z - r); s.lineTo(-X, -Z + r); s.quadraticCurveTo(-X, -Z, -X + r, -Z);
    const g = new THREE.ExtrudeGeometry(s, { depth: 2.4, bevelEnabled: true, bevelSize: 1.2, bevelThickness: .6, bevelSegments: 2 }); g.rotateX(-Math.PI / 2);
    this.land = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: '#b9cf95', roughness: 1 })); this.land.position.set(0, -3, 0); this.land.receiveShadow = true; this.scene.add(this.land);
    const k = new Kit(), road = '#6d6a70', pad = '#e6dcc6';
    // Pads mark the districts, roads follow the real data paths.
    k.box(38, .12, 28, 73, 0, 47, '#d3e6df').box(6, .16, 3.4, 52, 0, 47, road);
    k.box(100, .12, 24, 0, 0, 45, '#d3e6df').box(82, .12, 13, 0, 0, 77, pad).box(36, .12, 64, -69, 0, 8, '#e2d8ea').box(40, .12, 66, 70, 0, -6, '#f3dfc6').box(76, .12, 10, 8, 0, -36, '#e2d8ea').box(2.6, .2, 48, 48.4, 0, -12, '#f0a860').box(34, .2, 2.6, 32.4, 0, -36, '#f0a860');
    k.box(5, .16, 14, 0, 0, 64, road).box(100, .16, 3.4, 0, 0, 33, road).box(5, .16, 8, -20, 0, 30.5, road).box(5, .16, 8, 14, 0, 30.5, road).box(12, .16, 3.4, 51, 0, 13, road).box(12, .16, 3.4, 65, 0, 13, road).box(3.4, .16, 14, 74, 0, 2, road).box(3.4, .16, 14, 74, 0, -16, road).box(168, .16, 4, 0, 0, -46.5, road).box(5, .16, 18, -14, 0, -38, road).box(5, .16, 18, 12, 0, -38, road).box(8, .16, 3.4, -50, 0, 0, road);
    this.mesh(k, null); // trees
    const spots = []; let q = 7; const rn = () => (q = (q * 16807) % 2147483647) / 2147483647;
    const blocked = [[73, 47, 21, 16], [0, 45, 54, 15], [0, 77, 45, 9], [-68, 9, 19, 33], [70, -6, 22, 35], [0, 0, 50, 31], [8, -36, 43, 8], [0, -64, 88, 21], [0, 62, 6, 9]];
    while (spots.length < 170) { const x = (rn() - .5) * 182, z = (rn() - .5) * 176; if (!blocked.some(b => Math.abs(x - b[0]) < b[2] && Math.abs(z - b[1]) < b[3]) && Math.hypot(Math.max(0, Math.abs(x) - 70), Math.max(0, Math.abs(z) - 68)) < 22) spots.push([x, z, .7 + rn() * .9]); }
    const tr = this.inst(new THREE.CylinderGeometry(.25, .35, 1.6, 6), 170, new THREE.MeshStandardMaterial({ color: '#7a5a3c' })), lf = this.inst(new THREE.IcosahedronGeometry(1.5, 1), 170, new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true }));
    const greens = ['#4f8a4a', '#6aa150', '#3f7a55', '#86ad4f'].map(c => new THREE.Color(c)); spots.forEach(([x, z, h], i) => { this.put(tr, i, x, .8 * h, z, h, h, h); this.put(lf, i, x, 2.5 * h, z, h, h * 1.15, h); lf.setColorAt(i, greens[i % 4]); });
  }

  // ---------- SGA ----------
  sga() {
    const S = this.scene, w = '#f6f2ea', k = new Kit();
    k.box(94, 1.2, 58, 0, 0, 0, '#c9402c').box(92.4, .4, 56.4, 0, 1.2, 0, w);
    k.box(36, .06, 36, BX, 1.6, BZ, '#3d4150').box(33, .06, 22, 19, 1.6, 12, '#f4d9c4').box(11.4, .06, 13, 40, 1.6, 13, '#ffd9b0');
    this.plat = this.mesh(k, null);
    this.tiles = this.inst(new THREE.BoxGeometry(.9, 1, .9), MAXBUF, new THREE.MeshStandardMaterial({ roughness: .45 }), 'buffer');
    this.tileH = new Float32Array(MAXBUF); this.tileC = Array.from({ length: MAXBUF }, () => FREE.clone()); this.flash = new Float32Array(MAXBUF);

    // Library: columns, steps, and open shelves of cursors on the roof terrace.
    let b = new Kit(); b.box(16, 3.2, 11, 0, 0, 0, '#efe3cf').box(17, .5, 12, 0, 3.2, 0, '#b4452f').box(15, .5, 2, 0, 0, 6.2, '#d9cdb6');
    for (let i = 0; i < 8; i++) b.cyl(.38, 3.2, -7 + i * 2, 0, 5.75, '#ffffff'); this.mesh(b, 'library', S, 13, TOP, 13);
    this.books = this.inst(new THREE.BoxGeometry(.62, 1, 1.5), 120, new THREE.MeshStandardMaterial({ roughness: .6 }), 'library'); this.bookT = new Float32Array(120); this.bookK = [];
    b = new Kit(); b.cyl(3.6, 2.6, 0, 0, 0, '#efe3cf').cyl(3.9, .35, 0, 2.6, 0, '#b4452f').dome(3.1, 0, 2.9, 0, '#d98b4a').cyl(.3, 1.2, 0, 5.8, 0, '#fff'); this.mesh(b, 'dictionary', S, 28, TOP, 16);
    b = new Kit(); b.box(5, 2.2, 3.4, 0, 0, 0, '#efe3cf').box(6, .35, 4.6, 0, 2.2, .3, '#e2a52b').box(4, 1, .3, 0, .7, 1.8, '#3d4150'); this.mesh(b, 'result', S, 28, TOP, 6);
    // Redo log buffer: a ring of segments.
    b = new Kit(); b.cyl(5.4, .5, 0, 0, 0, '#5a4636', 5.4, 40).cyl(2, 2.2, 0, .5, 0, '#f07b1a', 1.6); this.mesh(b, 'logbuffer', S, 40, TOP, 13);
    this.ring = this.inst(new THREE.BoxGeometry(1.3, 1, .34), 60, new THREE.MeshStandardMaterial({ roughness: .4 }), 'logbuffer');
    // Large pool: warehouse. Java: a cup. Streams: a canal.
    b = new Kit(); b.box(9, 3.4, 8, 0, 0, 0, '#d4d7dc').roof(9.6, 1.7, 8.6, 0, 3.4, 0, '#7f8b99').box(3.4, 2.4, .3, 0, 0, 4.1, '#4b5563'); for (let i = 0; i < 5; i++) b.box(1.1, 1.1, 1.1, -3.6 + i * 1.5, 0, 5.4, ['#c98b4b', '#b8783b'][i % 2], i * .3); this.mesh(b, 'large', S, 8, TOP, -10);
    b = new Kit(); b.cyl(3.4, .3, 0, 0, 0, '#ffffff').cyl(1.5, 3, 0, .3, 0, '#fffaf0', 2.3).cyl(2.1, .1, 0, 3.05, 0, '#5b341c').add(new THREE.TorusGeometry(.9, .25, 8, 16), 2.3, 1.9, 0, '#fffaf0'); this.mesh(b, 'java', S, -26, TOP, -20);
    b = new Kit(); b.box(12, .5, 5, 0, 0, 0, '#b9b4a8').box(11.4, .1, 3.4, 0, .5, 0, '#2f9fc0').box(1.2, 1.6, 5.4, -2.4, .5, 0, '#d9cdb6').box(1.2, 1.6, 5.4, 2.4, .5, 0, '#d9cdb6').box(6, .3, 5.4, 0, 2.1, 0, '#b4452f'); this.mesh(b, 'streams', S, -38.5, TOP, -20);
    b = new Kit(); b.box(6.4, 2.6, 4.4, 0, 0, -.6, '#cfd6df').box(6.8, .3, 6.4, 0, 2.6, .3, '#4c7bb5').box(2.2, 1.4, 2.4, -1.7, 0, 3, '#e0574a').box(2.2, 1.4, 2.4, 1.7, 0, 3, '#3b8a6e'); this.mesh(b, 'sharedio', S, -16.5, TOP, -20);
    b = new Kit(); for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) b.box(1.3, 3 + i * .7, 1.3, -1.8 + i * 1.8, 0, -1 + j * 2, ['#3d4150', '#596072', '#7a8296'][i]); b.box(5.6, .3, 4.4, 0, 0, 0, '#b9b4a8'); this.mesh(b, 'memopt', S, -8, TOP, -20);
    b = new Kit(); b.box(3, 4.4, 3, 0, 0, 0, '#efe3cf').roof(3.6, 1.6, 3.6, 0, 4.4, 0, '#8a5cc2').add(new THREE.CylinderGeometry(1, 1, .2, 20), 0, 3.3, 1.55, '#fff', 0, Math.PI / 2).box(.16, .8, .1, 0, 3.2, 1.7, '#222').box(.6, .16, .1, -.25, 3.2, 1.7, '#222'); this.mesh(b, 'flashbuf', S, -1, TOP, -20);
    b = new Kit(); b.box(4.6, .8, 4.6, 0, 0, 0, '#a9a498').box(3.4, .8, 3.4, 0, .8, 0, '#bdb8ac').cyl(1, 4, 0, 1.6, 0, '#8d887d', .6, 4); this.mesh(b, 'fixed', S, -42.4, TOP, 18);
    // In-Memory area: a column store that looks like one.
    b = new Kit(); b.box(13, .6, 11, 0, 0, 0, '#3d4150'); this.mesh(b, 'inmemory', S, 23, TOP, -13);
    this.im = this.inst(new THREE.BoxGeometry(1.1, 1, 8.6), 9, new THREE.MeshStandardMaterial({ roughness: .4 }), 'inmemory'); this.imH = .6; this.imScan = -1;
    // Vector pool: three layers of an HNSW graph.
    b = new Kit(); b.cyl(6, .5, 0, 0, 0, '#3d4150', 6, 32); const layers = [[14, 5, 1.5], [7, 3.9, 4.4], [3, 2.2, 7.2]]; this.vec = []; let q = 5; const rn = () => (q = (q * 16807) % 2147483647) / 2147483647;
    layers.forEach(([n, r, y], l) => { for (let i = 0; i < n; i++) { const a = i / n * 6.283 + l, rr = r * (.45 + rn() * .55); this.vec.push([Math.cos(a) * rr, y + rn() * .6, Math.sin(a) * rr, l]); } });
    for (const v of this.vec) b.add(new THREE.SphereGeometry(.34 + v[3] * .1, 10, 8), v[0], v[1], v[2], ['#e77fb3', '#c44d93', '#8d2b72'][v[3]]);
    this.mesh(b, 'vector', S, 38.5, TOP, -11); const ln = [];
    this.vec.forEach((v, i) => { const o = this.vec.map((u, j) => [Math.hypot(u[0] - v[0], u[2] - v[2]) + (u[3] === v[3] ? 0 : Math.abs(u[3] - v[3]) === 1 ? 1.2 : 99), j]).filter(x => x[1] !== i).sort((a, c) => a[0] - c[0]).slice(0, 3); for (const [, j] of o) ln.push(...v.slice(0, 3), ...this.vec[j].slice(0, 3)); });
    const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(ln, 3)); const l = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: '#b04a8a' })); l.position.set(38.5, TOP, -11); S.add(l);
  }

  // ---------- server processes ----------
  housePos(i) { const r = i / 12 | 0; return [-46 + (i % 12) * 8.36, 40 + r * 11]; }
  houses() {
    const body = new Kit().box(4.4, 2.8, 3.6, 0, 0, 0, '#ffffff').box(1, 1.6, .2, -1, 0, 1.85, '#b9b4b0').geo(), roof = new Kit().roof(5.2, 1.7, 4.2, 0, 2.8, 0, '#ffffff').box(.7, 1.5, .7, 1.3, 3, -.6, '#d8d8d8').geo();
    this.hBody = this.inst(body, NSERV, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .8 }), 'servers'); this.hRoof = this.inst(roof, NSERV, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .7 }), 'servers');
    this.hYard = this.inst(new THREE.BoxGeometry(4.6, .25, 2.6), NSERV, new THREE.MeshStandardMaterial({ color: '#8fb36a', roughness: 1 }), 'workarea');
    this.hWork = this.inst(new THREE.BoxGeometry(3.8, 1, 1.9), NSERV, new THREE.MeshStandardMaterial({ roughness: .5 }), 'workarea'); this.wH = new Float32Array(NSERV);
    this.hLamp = this.inst(new THREE.SphereGeometry(.62, 14, 10), NSERV, new THREE.MeshBasicMaterial(), 'servers', false);
    for (let i = 0; i < NSERV; i++) { const [x, z] = this.housePos(i); this.put(this.hBody, i, x, 0.1, z); this.put(this.hRoof, i, x, 0.1, z); this.put(this.hYard, i, x, .2, z - 3.5); }
  }
  // One session's PGA, enlarged, with the front wall taken off.
  pgaHouse() {
    const S = this.scene, wall = '#f4efe2', g = new THREE.Group(); g.position.set(73, .1, 47); S.add(g);
    let b = new Kit(); b.box(34, .6, 19, 0, 0, 0, '#2aa198').box(33, .2, 18, 0, .6, 0, '#fbf6ea').box(33, 6, .6, 0, .8, -8.7, wall).box(.6, 4, 18, -16.2, .8, 0, wall).box(.6, 4, 18, 16.2, .8, 0, wall).box(.5, 3, 17, -7.8, .8, 0, wall).box(.5, 3, 17, 1.8, .8, 0, wall); this.mesh(b, 'pgaall', g);
    this.pgaRoof = this.mesh(new Kit().box(35, .6, 4.5, 0, 6.8, -8.2, '#ffffff').box(2, 3, 2, 11, 7.2, -8.6, '#d8d8d8'), 'pgaall', g, 0, 0, 0, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .7 }));
    b = new Kit(); b.box(6, 1.6, 2.6, 0, 0, 2.5, '#b98a5e').box(6.4, .3, 3, 0, 1.6, 2.5, '#8a6138').box(1.8, 1.2, .2, -.6, 1.9, 2, '#3d4150').box(1.6, .1, 1.2, 1.6, 1.9, 2.7, '#fff'); for (let i = 0; i < 4; i++) b.box(1.3, 3 - i % 2 * .6, 1.3, -2.4 + i * 1.6, 0, -6.4, ['#7fa8d8', '#6b93c2'][i % 2]); this.mesh(b, 'uga', g, -12, .8, 0);
    b = new Kit(); b.box(7, .4, 5.4, 0, 0, -4, '#d9cdb6').box(7, .4, 5.4, 0, 0, 3.6, '#d9cdb6'); for (let i = 0; i < 4; i++) b.box(1.2, 1.2, 1.2, -2.4 + i * 1.6, .4, -4.6, '#e2a52b'); this.mesh(b, 'privsql', g, -3, .8, 0);
    this.gears = new THREE.Group(); this.gears.position.set(-3, 2.6, 3.6); g.add(this.gears); const gk = new Kit().add(new THREE.CylinderGeometry(1.5, 1.5, .5, 18), 0, 0, 0, '#8892a0'); for (let i = 0; i < 8; i++) gk.box(.6, .5, .7, Math.cos(i * .785) * 1.7, -.25, Math.sin(i * .785) * 1.7, '#6d7684', -i * .785); this.mesh(gk, 'privsql', this.gears);
    this.mesh(new Kit().cyl(.5, 1.4, 0, 0, 0, '#5d6572'), 'privsql', g, -3, 1.2, 3.6);
    // Work areas: three bins that fill with rows.
    this.bins = ['sortarea', 'hasharea', 'bitmaparea'].map((id, i) => { const x = 4.5 + i * 4.8, k = new Kit(); k.box(4, .3, 12, 0, 0, -1, '#3d4150'); for (const sx of [-1.95, 1.95]) k.box(.2, 4.8, 12, sx, 0, -1, '#c5d3d8'); k.box(4, 4.8, .2, 0, 0, -6.9, '#c5d3d8'); this.mesh(k, id, g, x, .8, 0); const m = this.mesh(new THREE.BoxGeometry(3.5, 1, 11.4), id, g, x, 1, -1, new THREE.MeshStandardMaterial({ roughness: .5 })); m.userData.h = .1; return m; });
  }
  people() {
    const S = this.scene, b = new Kit(), lit = new Kit(), cols = ['#dfe7f3', '#f3e3df', '#e1efe3', '#efe9d6', '#e6e0f0'];
    for (let i = 0; i < 9; i++) { const x = -34 + i * 8.5, h = 4 + (i * 7 % 5) * 1.5; if (i === 4) { b.box(6, 3, 5, x, 0, 78, '#dfe7f3').box(6.4, .3, 5.4, x, 3, 78, '#5b8def'); continue; } b.box(5.4, h, 5, x, 0, 78, cols[i % 5]).box(5.8, .4, 5.4, x, h, 78, '#5b8def').box(1.4, .9, 1.4, x + 1, h + .4, 78, '#a9b2c2'); for (let y = 1; y < h - .8; y += 1.5) lit.box(4.4, .7, .1, x, y, 80.55, '#a9c8ea'); }
    this.mesh(b, 'clients'); this.mesh(lit, 'clients', S, 0, 0, 0, this.glow);
    const g = new Kit(); g.box(2, 6.4, 2.4, -4.6, 0, 0, '#efe3cf').box(2, 6.4, 2.4, 4.6, 0, 0, '#efe3cf').box(12.6, 1.5, 3, 0, 6.4, 0, '#5b8def').cyl(.25, 2.4, 0, 7.9, 0, '#8892a0').dome(.8, 0, 10.2, 0, '#ffce54'); this.mesh(g, 'listener', S, 0, .1, 61);
  }

  // ---------- background processes ----------
  process() {
    const S = this.scene; let b = new Kit();
    b.box(8, 3.6, 8, 0, 0, 0, '#f4e6d4').box(8.6, .5, 8.6, 0, 3.6, 0, '#f07b1a').box(3, 2, 3, -1.8, 4.1, 0, '#f4e6d4').cyl(.6, 3.4, 2.2, 4.1, 1.8, '#c9642a').cyl(.6, 2.6, 2.2, 4.1, -1.4, '#c9642a'); this.mesh(b, 'lgwr', S, 56, .1, 13);
    b = new Kit(); b.box(2.6, 1.3, 1.8, 0, 0, 0, '#ff7a14').box(1, .9, 1.6, .9, 1.3, 0, '#fff4e6'); this.wagon = this.mesh(b, 'lgwr', S, 47, .3, 13);
    this.cranes = [0, 1].map(i => { const g = new THREE.Group(); g.position.set(-22 + i * 16, .1, -36); S.add(g); const t = new Kit(); t.box(3.4, 1, 3.4, 0, 0, 0, '#6a4a94').box(1, 9.6, 1, 0, 1, 0, '#8a5cc2'); this.mesh(t, 'dbwn', g); const arm = new THREE.Group(); arm.position.y = 10.6; g.add(arm); const a = new Kit(); a.box(13, .7, .8, 4, 0, 0, '#a57ddb').box(2, 1.5, 1.6, -2.4, -.4, 0, '#584075').box(.14, 5, .14, 9.4, -5, 0, '#333').box(1.2, 1.2, 1.2, 9.4, -6, 0, '#ea2f1f'); this.mesh(a, 'dbwn', arm); return arm; });
    b = new Kit(); b.box(4, 9, 4, 0, 0, 0, '#efe6f5').box(4.8, .5, 4.8, 0, 9, 0, '#8a5cc2'); for (const x of [-1.8, 1.8]) for (const z of [-1.8, 1.8]) b.box(.5, 3, .5, x, 9.5, z, '#efe6f5'); b.cyl(3.5, 2, 0, 12.5, 0, '#8a5cc2', .1, 4); this.mesh(b, 'ckpt', S, 12, .1, -36);
    this.bell = new THREE.Group(); this.bell.position.set(12, 12.3, -36); S.add(this.bell); this.mesh(new Kit().cyl(1, 1.5, 0, -1.8, 0, '#e2a52b', .5), 'ckpt', this.bell); this.ring0 = 0;
    b = new Kit(); b.box(9, 4, 7, 0, 0, 0, '#d8493a').box(9.4, .5, 7.4, 0, 4, 0, '#fff').box(2.4, 2.8, .3, -2.4, 0, 3.6, '#fff').box(2.4, 2.8, .3, 1.4, 0, 3.6, '#fff').box(2.2, 8, 2.2, 5.2, 0, -2, '#d8493a').box(2.6, .4, 2.6, 5.2, 8, -2, '#fff'); this.mesh(b, 'smon', S, -63, .1, 8);
    b = new Kit(); b.box(3, 3.2, 3, 0, 0, -2.6, '#f4efe2').box(3.5, .5, 3.5, 0, 3.2, -2.6, '#f07b1a').box(1, 3.6, 1, 0, 0, 1.6, '#584075').box(.5, 6, .5, 0, 3.6, 1.6, '#584075'); this.mesh(b, 'redofirst', S, 36, .1, -36);
    this.arm = new THREE.Group(); this.arm.position.set(36, 3.2, -33.6); S.add(this.arm); const ak = new Kit(); for (let i = 0; i < 6; i++) ak.box(1.4, .55, .4, -1 - i * 1.4, -.27, 0, i % 2 ? '#ffffff' : '#d8301f'); this.mesh(ak, 'redofirst', this.arm); this.gate = [0, 1].map(i => { const m = new THREE.Mesh(new THREE.SphereGeometry(.75, 14, 10), new THREE.MeshBasicMaterial()); m.position.set(36, 8 - i * 1.7, -33.9); S.add(m); return m; }); this.armA = 1;
    this.siren = new THREE.Mesh(new THREE.SphereGeometry(.7, 12, 8), new THREE.MeshBasicMaterial({ color: '#7d2b24' })); this.siren.position.set(-57.8, 9.2, 6); S.add(this.siren);
    b = new Kit(); b.box(6.4, 3.4, 5.4, 0, 0, 0, '#dfe7ef').roof(7.2, 2, 6, 0, 3.4, 0, '#53698a').box(1.2, 2, .2, 0, 0, 2.8, '#53698a'); this.mesh(b, 'pmon', S, -63, .1, 24);
    b = new Kit(); b.cyl(4.2, 4.6, 0, 0, 0, '#efe6f5', 4.2, 28).cyl(4.5, .4, 0, 4.6, 0, '#8a5cc2', 4.5, 28).dome(3.9, 0, 5, 0, '#c9b5e3'); this.mesh(b, 'mmon', S, -63, .1, -9);
    this.scope = new THREE.Group(); this.scope.position.set(-63, 7.4, -9); S.add(this.scope); this.mesh(new Kit().add(new THREE.CylinderGeometry(.7, .9, 5, 14), 0, 1.6, 1.8, '#584075', 0, .9), 'mmon', this.scope);
    b = new Kit(); b.box(3, 2, 3, 0, 0, 0, '#dfe7ef'); for (let i = 0; i < 7; i++) b.box(1.5 - i * .17, 2, 1.5 - i * .17, 0, 2 + i * 2, 0, i % 2 ? '#fff' : '#d8493a'); this.mesh(b, 'lreg', S, -59, .1, 33);
    this.waves = [0, 1, 2].map(i => { const m = new THREE.Mesh(new THREE.TorusGeometry(1, .08, 6, 32), new THREE.MeshBasicMaterial({ color: '#ffce54', transparent: true })); m.rotation.x = Math.PI / 2; m.position.set(-59, 16, 33); S.add(m); return m; });
    b = new Kit(); b.box(3, 1, 3, 0, 0, 0, '#53698a').box(.8, 6, .8, 0, 1, 0, '#53698a').box(2.4, 5, 2, 0, 6, 0, '#2d3340'); this.mesh(b, 'dbrm', S, -60, .1, -25); this.lights = ['#ff4a36', '#ffc233', '#3fd06a'].map((c, i) => { const m = new THREE.Mesh(new THREE.SphereGeometry(.6, 12, 8), new THREE.MeshBasicMaterial({ color: c })); m.userData.c = c; m.position.set(-60, 10.1 - i * 1.5, -23.9); S.add(m); return m; });
    // One workshop per remaining process, each with its own sign on the roof.
    SHOPS.forEach((id, i) => { const [x, z] = POS[id], c = ['#7aa5a0', '#c9a76a', '#a9889a', '#8c9bb0', '#9fb27c', '#c98f7b', '#8fa7c4', '#b59a80', '#a59bc4'][i]; b = new Kit(); b.box(6.4, 2.7, 4.3, 0, 0, 0, c).box(1.1, 1.7, .2, 1.6, 0, 2.2, '#4d4456').box(1.8, .9, .1, -1.2, 1, 2.2, '#f4efe2');
      if (id === 'vktm') b.box(6.8, .4, 4.7, 0, 2.7, 0, '#584f62').box(2.2, 4, 2.2, 0, 3.1, 0, c).add(new THREE.CylinderGeometry(.85, .85, .2, 20), 0, 6, 1.15, '#fff', 0, Math.PI / 2).box(.14, .7, .1, 0, 5.9, 1.3, '#222');
      else if (id === 'mman') b.box(6.8, .4, 4.7, 0, 2.7, 0, '#584f62').box(1.3, 1.1, 1.3, -1.7, 3.1, 0, '#c9402c').box(1.3, 2, 1.3, 0, 3.1, 0, '#e2a52b').box(1.3, 1.5, 1.3, 1.7, 3.1, 0, '#1d9a8f');
      else if (id === 'cjq0') b.box(6.8, .4, 4.7, 0, 2.7, 0, '#584f62').box(3, 2, .4, 0, 3.1, 0, '#fff').box(3, .5, .5, 0, 4.7, 0, '#c9402c');
      else if (id === 'smco') b.box(6.8, .4, 4.7, 0, 2.7, 0, '#584f62').box(.4, 4, .4, -1.8, 3.1, 0, '#e2a52b').box(4.6, .4, .4, 0, 6.8, 0, '#e2a52b');
      else if (id === 'diag') b.box(6.8, .4, 4.7, 0, 2.7, 0, '#584f62').add(new THREE.TorusGeometry(1.1, .25, 8, 20), 0, 4.7, 0, '#3d4150').box(.4, 1.4, .4, 1.1, 3, 0, '#3d4150');
      else b.roof(7, 1.6, 4.8, 0, 2.7, 0, '#584f62'); this.mesh(b, id, S, x, .1, z); });
    this.bgLamp = this.inst(new THREE.SphereGeometry(.6, 12, 8), BG.length, new THREE.MeshBasicMaterial(), null, false);
  }

  // ---------- redo, archive, recovery ----------
  redo() {
    const S = this.scene; this.logs = [];
    for (let g = 0; g < 3; g++) { const x = 74, z = 6.4 + g * 6.6; const b = new Kit(); b.box(17, .6, 5.6, 0, 0, 0, '#5a4636'); for (const m of [-1.4, 1.4]) b.box(16, .3, 2.2, 0, .6, m, '#8b745f'); this.mesh(b, 'redologs', S, x, .1, z);
      const fill = [-1.4, 1.4].map(m => { const f = this.mesh(new THREE.BoxGeometry(1, 1.5, 2), 'redologs', S, x, 1.7, z + m, new THREE.MeshStandardMaterial({ color: '#f07b1a', roughness: .4 })); return f; });
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(.7, 12, 8), new THREE.MeshBasicMaterial({ color: '#888' })); lamp.position.set(x + 9.4, 1.6, z); S.add(lamp); this.logs.push({ fill, lamp, x }); }
    let b = new Kit(); b.box(9, 3.6, 6, 0, 0, 0, '#f4e6d4').roof(9.6, 1.8, 6.6, 0, 3.6, 0, '#a2562a').box(2.6, 2.4, .2, 0, 0, 3.1, '#5a4636'); this.mesh(b, 'arcn', S, 74, .1, -6);
    this.truck = this.mesh(new Kit().box(3, 1.4, 1.8, 0, .4, 0, '#f07b1a').box(1.1, 1.8, 1.8, 2, .4, 0, '#fff4e6').box(4, .4, 1.5, .3, 0, 0, '#333'), 'arcn', S, 66, .1, -2); 
    b = new Kit(); b.box(20, .5, 13, 0, 0, 0, '#a9a498'); for (const [w, d, x, z] of [[20, .7, 0, 6.2], [20, .7, 0, -6.2], [.7, 13, 9.7, 0], [.7, 13, -9.7, 0]]) b.box(w, 4.6, d, x, 0, z, '#c9c3b5'); this.mesh(b, 'fra', S, 76, .1, -27);
    this.water = this.mesh(new THREE.BoxGeometry(18.6, 1, 11.6), 'fra', S, 76, 1, -27, new THREE.MeshStandardMaterial({ color: '#3fa7c4', roughness: .2 })); this.arcBox = this.inst(new THREE.BoxGeometry(1.6, .8, 1.6), 16, new THREE.MeshStandardMaterial({ color: '#f07b1a', roughness: .6 }), 'fra');
    b = new Kit(); for (const x of [-3, 3]) b.box(4.6, 4.4, 4.6, x, 0, 0, '#7f8b99').add(new THREE.CylinderGeometry(1.5, 1.5, .5, 22), x, 2.3, 2.4, '#e2a52b', 0, Math.PI / 2).box(.3, 2, .3, x, 1.3, 2.8, '#5a4636'); b.box(12, .4, 5.6, 0, 4.4, 0, '#53698a'); this.mesh(b, 'control', S, 56, .1, -26);
  }

  // ---------- containers ----------
  islands() {
    this.isl = []; const S = this.scene;
    for (let i = 1; i < 7; i++) {
      const g = new THREE.Group(); g.position.set(ISL[i], 0, IZ); S.add(g); const col = PDB_COLOR[i], id = 'pdb' + i, mat = this.mat.clone(), me = { g, mat, tanks: {}, vis: 1, y: 0 };
      const b = new Kit(); b.box(25, 1, 31, 0, 0, 0, col).box(23.6, .3, 29.6, 0, 1, 0, '#eee8da'); this.mesh(b, id, g, 0, 0, 0, mat);
      const h = new Kit(), lit = new Kit();
      if (i === 1) { h.box(17, 4.6, 9, 0, 0, 0, '#f4f1ea').box(18, .6, 10, 0, 4.6, 0, '#8f939e').cyl(4, 2.4, 0, 5.2, 0, '#f4f1ea', 4, 24).dome(3.9, 0, 7.6, 0, '#c9402c').cyl(.25, 3, 0, 11.2, 0, '#fff').box(12, .6, 2.4, 0, 0, 5.6, '#d8d2c4'); for (let k = 0; k < 8; k++) h.cyl(.45, 4.6, -7 + k * 2, 0, 5, '#fff'); }
      else if (i === 2) { for (const x of [-6, 0, 6]) h.box(4.4, 3, 4.4, x, 0, 0, '#ffffff').roof(5, 1.8, 5, x, 3, 0, '#b9bec8'); h.box(10, 1.6, .3, 0, 5.4, 4, '#4b7f52').box(.3, 5.4, .3, -4, 0, 4, '#777').box(.3, 5.4, .3, 4, 0, 4, '#777'); }
      else { const c = new THREE.Color(col), lite = '#' + c.clone().lerp(WHITE, .55).getHexString(), n = { 3: 5, 4: 8, 5: 8, 6: 4 }[i]; for (let k = 0; k < n; k++) { const x = -8 + (k % 4) * 5.3, z = k > 3 ? -5.2 : 1, H = 3 + (k * 5 + i * 3) % 7; h.box(4, H, 4, x, 0, z, k % 2 ? lite : col).box(4.4, .4, 4.4, x, H, z, '#fff'); for (let y = .9; y < H - .7; y += 1.4) lit.box(3, .6, .1, x, y, z + 2.03, '#fdf3d0'); } }
      me.town = this.mesh(h, id, g, 0, 1.3, -6, mat); me.gmat = this.glow.clone(); if (lit.p.length) { const w = this.mesh(lit, id, me.town, 0, 0, 0, me.gmat); w.castShadow = false; }
      for (const k in SUB) { const [x, z] = SUB[k], t = new Kit(), cc = { system: '#9aa3b2', undo: '#d99a3d', temp: '#e9e4d8', users: col }[k]; for (const y of [0, 1.35, 2.7]) t.cyl(2.1, 1.15, x, 1.3 + y, z, cc, 2.1, 24).cyl(1.9, .2, x, 2.45 + y, z, '#ffffff', 1.9, 24); const m = this.mesh(t, k, g, 0, 0, 0, mat); m.userData.con = i; me.tanks[k] = m; if (i === 2 && k === 'users') m.visible = false; }
      this.isl[i] = me;
    }
    const f = new Kit(); for (let k = 0; k < 10; k++) f.box(.3, 1.8, .3, 70 - 11 + k * 2.44, 0, IZ + 14, '#c98b4b'); f.box(22.4, .3, .2, 70, 1.2, IZ + 14, '#c98b4b').box(22, .1, 28, 70, 0, IZ, '#c9b98f').box(7, 3, .3, 70, 2, IZ + 12, '#ffffff').box(.3, 4, .3, 67, 0, IZ + 12, '#777').box(.3, 4, .3, 73, 0, IZ + 12, '#777'); this.lot = this.mesh(f, 'pdb6');
  }

  // ---------- moving traffic ----------
  parts() { this.np = 420; this.pk = []; this.pm = this.inst(new THREE.SphereGeometry(.42, 8, 6), this.np, new THREE.MeshBasicMaterial({ toneMapped: false }), null, false); this.free = []; for (let i = this.np; i--;) { this.free.push(i); this.put(this.pm, i, 0, -50, 0, 0, 0, 0); } this.tmp = new THREE.Color(); }
  send(a, b, col, dur = .8, size = 1, lift = 4, delay = 0) { if (!this.free.length || !a || !b) return; const i = this.free.pop(); this.pm.setColorAt(i, this.tmp.set(col)); this.pm.instanceColor.needsUpdate = true; this.pk.push({ i, a, b, t: -delay, dur, size, lift }); }
  at(id, con) {
    if (SUB[id]) { const c = con || 4; return [ISL[c] + SUB[id][0], 5, IZ + SUB[id][1]]; }
    if ((id === 'servers' || id === 'workarea') && con) { const s = this.sim.servers.find(s => s.con === con); if (s) return this.house(s, id === 'workarea'); }
    const p = POS[id]; return p ? [p[0], id === 'buffer' ? 3 : p[2] * .7, p[1]] : null;
  }
  house(s, yard) { const [x, z] = this.housePos(s.i); return yard ? [x, 1, z - 3.5] : [x, 3, z]; }
  tile(f) { return [BX - 16.3 + (f % SIDE) * TILE, TOP + 1, BZ - 16.3 + (f / SIDE | 0) * TILE]; }
  event(t, d) {
    if (this.mute) return; const s = d.s, dim = s && this.viewCon && s.con !== this.viewCon; if (dim) return; const c = s && PDB_COLOR[s.con];
    if (t === 'sql') this.send([s.i % 9 * 8.5 - 34, 3, 78], this.house(s), c, .9, .9);
    else if (t === 'parse') this.send(this.house(s), [13, 7, 13], d.hard ? '#ffffff' : c, .6, d.hard ? 1.6 : .7, 8);
    else if (t === 'get') this.send(this.tile(d.f), this.house(s), c, .5, .55, 5);
    else if (t === 'read') { this.send([ISL[d.con] + (d.blk > 899999 ? -7.5 : d.blk > 499999 ? -2.5 : 7.5), 5, IZ + 7], this.tile(d.f), PDB_COLOR[d.con], .9, 1, 14); this.flash[d.f] = 1; }
    else if (t === 'direct') this.send([ISL[s.con] + 7.5, 5, IZ + 7], this.house(s, 1), c, 1.1, 1.3, 26);
    else if (t === 'temp') { const a = this.house(s, 1), b = [ISL[s.con] + 2.5, 5, IZ + 8.5]; this.send(d.w ? a : b, d.w ? b : a, '#fff6df', 1, 1.5, 30); }
    else if (t === 'redo') this.send(this.house(s), [40, 3, 13], '#ff7a14', .7, .8, 6);
    else if (t === 'lgwr') for (let i = 0; i < 4; i++) this.send([44, 3, 13], [66, 2.4, 6.4 + (d.g.n - 1) * 6.6], '#ff7a14', .5, 1, 2, i * .08);
    else if (t === 'dbwr') for (const f of d.list) { const k = this.sim.bufCon[f] || 1; this.send(this.tile(f), [ISL[k] + (this.sim.bufBlk[f] > 499999 ? -2.5 : 7.5), 5, IZ + 7], '#ea2f1f', 1.1, 1.1, 14, Math.random() * .25); }
    else if (t === 'wal') for (let i = 0; i < 5; i++) { this.send([-6, 4, -36], [36, 4, -35], '#ffffff', .5, 1.3, 2, i * .06); this.send([36, 4, -35], [56, 6, 13], '#ffffff', .6, 1.3, 5, .45 + i * .06); }
    else if (t === 'arch') for (let i = 0; i < 10; i++) this.send([74, 2, 6.4 + (d.g.n - 1) * 6.6], [76, 3, -27], '#ffb066', 1.2, 1.2, 6, i * .12);
    else if (t === 'ack') this.send(this.house(s), [s.i % 9 * 8.5 - 34, 3, 78], '#3fd06a', .7, .8);
    else if (t === 'connect') { this.send([0, 3, 78], [0, 4, 61], '#ffffff', .6); this.send([0, 4, 61], this.house(s), '#ffffff', .6, 1, 4, .6); }
    else if (t === 'ckpt') this.ring0 = 1.6;
    else if (t === 'clone') for (let i = 0; i < 60; i++) this.send([ISL[2], 4, IZ], [ISL[6] + (i % 5) * 4 - 8, 2, IZ + (i % 4) * 4 - 6], '#8fc0ff', 1.4, 1.4, 20, i * .07);
    else if (t === 'replay') { this.send([66, 2.4, 13], this.tile(d.f), '#ff7a14', .6, 1.1, 10); this.flash[d.f] = 1; }
    else if (t === 'im') { this.imScan = 0; this.send([23, 5, -13], this.house(s), c, .7, 1.4, 8); }
    else if (t === 'rman') for (let i = 0; i < 14; i++) this.send([76, 3, -27], [98, 18, -60], '#ffffff', 1.5, 1.2, 6, i * .06);
  }
  trace(from, to, con, col) { const a = this.at(from, con), b = this.at(to, con); for (let i = 0; i < 12; i++) this.send(a, b, col || PDB_COLOR[con], 1.3, 1.9, 9, i * .1); }

  // ---------- labels ----------
  labels() {
    this.lab = []; const add = (id, txt, pri, at, d) => { const b = document.createElement('button'); b.className = 'lab' + (pri > 3 ? ' dist' : pri ? ' big' : ''); b.textContent = txt; b.tabIndex = -1; b.style.setProperty('--c', DISTRICTS[d].color); b.dataset.id = id; this.labelEl.appendChild(b); this.lab.push({ b, id, pri, v: new THREE.Vector3(...at), w: 0 }); };
    const SHORT = { buffer: 'Buffer cache', library: 'Library cache', dictionary: 'Dictionary cache', result: 'Result cache', logbuffer: 'Log buffer', servers: 'Server processes', workarea: 'Work areas', sgaall: 'SGA: System Global Area', pgaall: 'PGA: Program Global Area', bgall: 'Background processes', uga: 'Session memory', privsql: 'Private SQL area', sortarea: 'Sort', hasharea: 'Hash', bitmaparea: 'Bitmap', mman: 'MMAN', pman: 'PMAN', reco: 'RECO', cjq0: 'CJQ0', smco: 'SMCO', vktm: 'VKTM', diag: 'DIAG', redofirst: 'Redo-first gate', rvwr: 'RVWR', fbda: 'FBDA', clients: 'Clients', inmemory: 'In-Memory', redologs: 'Online redo logs', fra: 'Recovery area', control: 'Control files', lgwr: 'LGWR', dbwn: 'DBWn', ckpt: 'CKPT', smon: 'SMON', pmon: 'PMON', mmon: 'MMON', lreg: 'LREG', dbrm: 'Resource Mgr', arcn: 'ARCn', sharedio: 'Shared I/O', memopt: 'Memoptimize', flashbuf: 'Flashback buffer', fixed: 'Fixed SGA' };
    const big = new Set(['buffer', 'library', 'servers', 'redologs', 'listener', 'lgwr', 'dbwn', 'pdb1', 'pdb2', 'pdb3', 'pdb4', 'pdb5', 'pdb6', 'logbuffer', 'smon', 'pmon', 'mmon', 'lreg', 'ckpt', 'arcn', 'dbrm', 'redofirst']), dist = { sgaall: [2, 2, 28], pgaall: [72, 3, 57], bgall: [-68, 3, 39] };
    for (const id in POS) { const p = PLACE[id], [x, z, h] = POS[id]; let at = [x, h + 2.2, z]; if (id === 'servers') at = [-50, 6, 48]; if (id === 'workarea') at = [52, 3, 38]; if (id === 'buffer') at = [BX, 6, BZ]; if (dist[id]) at = dist[id]; add(id, SHORT[id] || p.name, dist[id] ? 4 : +big.has(id), at, p.d); }
    for (const k in SUB) add(k, { system: 'SYSTEM, SYSAUX', undo: 'Undo', temp: 'Temp', users: 'App data' }[k], 0, [ISL[4] + SUB[k][0], 7.5, IZ + SUB[k][1]], 'storage');
    this.showLabels = true; this.lw = new THREE.Vector3();
  }
  drawLabels() {
    const W = this.W, H = this.H, used = [], far = this.cam.position.distanceTo(this.ctl.target), all = far < 95 || W > 860;
    for (const l of this.lab) l.s = (l.id === this.sel ? 3 : 0) + l.pri + (all ? .5 : 0);
    for (const l of this.lab.slice().sort((a, b) => b.s - a.s)) {
      let on = this.showLabels && l.s > 0; if (on) { const v = this.lw.copy(l.v).project(this.cam); if (v.z > 1 || Math.abs(v.x) > 1.02 || Math.abs(v.y) > 1.02) on = false; else { const x = (v.x + 1) / 2 * W, y = (1 - v.y) / 2 * H; l.w ||= l.b.offsetWidth || l.b.textContent.length * 7.4 + 18; const w = l.w / 2 + 4, hh = l.pri > 3 ? 19 : 14, r = [x - w, y - hh, x + w, y + hh]; if (used.some(u => r[0] < u[2] && r[2] > u[0] && r[1] < u[3] && r[3] > u[1])) on = false; else { used.push(r); l.b.style.transform = `translate(${(x - l.w / 2).toFixed(1)}px,${(y - 12).toFixed(1)}px)`; } } }
      if (l.on !== on) { l.on = on; l.b.style.visibility = on ? 'visible' : 'hidden'; } const s = l.id === this.sel; if (l.sl !== s) { l.sl = s; l.b.classList.toggle('sel', s); }
    }
  }

  // ---------- camera and picking ----------
  resize() { const W = this.el.clientWidth || 800, H = this.el.clientHeight || 600; if (W === this.W && H === this.H && !this.re) return; this.re = false; this.W = W; this.H = H; this.R.setSize(W, H); this.cam.aspect = W / H; this.cam.updateProjectionMatrix(); for (const l of this.lab) l.w = 0; }
  /** Shift the view so panels do not cover what is in focus. */
  inset(l, r, t, b) { this.pad = [l, r, t, b]; const W = this.W, H = this.H; this.cam.setViewOffset(W, H, (r - l) / 2, (b - t) / 2, W, H); }
  flyTo(tgt, off, now) { const to = new THREE.Vector3(...tgt), p = to.clone().add(new THREE.Vector3(...off)); if (now || matchMedia('(prefers-reduced-motion:reduce)').matches) { this.ctl.target.copy(to); this.cam.position.copy(p); this.fly = null; this.ctl.update(); return; } this.fly = { t: 0, a: this.ctl.target.clone(), b: to, c: this.cam.position.clone(), d: p }; }
  free4() { const [l, r, t, b] = this.pad || [0, 0, 0, 0]; return (this.W - l - r) / Math.max(200, this.H - t - b); }
  fit(want) { const [, , t, b] = this.pad || [0, 0, 0, 0]; return Math.max(1, want / Math.max(.45, this.free4())) * Math.pow(this.H / Math.max(160, this.H - t - b), .7); }
  home(now) { const k = this.fit(1.75); this.flyTo([0, 0, 5], [0, 110 * k, 131 * k], now); this.select(null); }
  focus(id, con) { if (id === 'home') return this.home(); const p = this.at(id, con); if (!p) return; this.select(id); const big = { buffer: 46, servers: con ? 34 : 78, clients: 60, fra: 40, redologs: 42, library: 36, sgaall: 92, pgaall: 42, bgall: 80 }[id] || (id.startsWith('pdb') ? 50 : SUB[id] ? 32 : 34), k = this.fit(1); this.flyTo([p[0], 2, p[2]], [big * .18 * k, big * .72 * k, big * .92 * k]); }
  select(id) { this.sel = id; }
  pickSetup() {
    const rc = new THREE.Raycaster(), el = this.R.domElement, pt = new THREE.Vector2(); let dn = null;
    const hit = e => { const r = el.getBoundingClientRect(); pt.set((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1); rc.setFromCamera(pt, this.cam); const h = rc.intersectObjects(this.picks.filter(m => m.visible && m.parent.visible), false)[0]; return h && { id: h.object.userData.id, con: h.object.userData.con, i: h.instanceId }; };
    el.addEventListener('pointerdown', e => { dn = [e.clientX, e.clientY]; });
    el.addEventListener('pointerup', e => { if (dn && Math.hypot(e.clientX - dn[0], e.clientY - dn[1]) < 6) { const h = hit(e); this.onPick?.(h); } dn = null; });
    el.addEventListener('dblclick', e => { const h = hit(e); if (h) this.focus(h.id, h.con); });
    let last = 0; el.addEventListener('pointermove', e => { if (e.pointerType === 'touch' || e.buttons || performance.now() - last < 80) return; last = performance.now(); const h = hit(e); el.style.cursor = h ? 'pointer' : 'grab'; this.onHover?.(h, e.clientX, e.clientY); });
    el.addEventListener('pointerleave', () => this.onHover?.(null));
  }
  setNight(n) {
    this.night = n; const sky = n ? '#2b2754' : '#bfe3ee'; this.scene.background = new THREE.Color(sky); this.scene.fog = new THREE.Fog(sky, 260, 560);
    this.sun.color.set(n ? '#cfd6ff' : '#fff1d8'); this.sun.intensity = n ? 1.15 : 2.9; this.hemi.color.set(n ? '#aab0de' : '#e6f6ff'); this.hemi.groundColor.set(n ? '#8a7286' : '#b3a184'); this.hemi.intensity = n ? 1.35 : 1.55; this.glow.emissiveIntensity = n ? 1.3 : 0; for (const m of this.isl) if (m) m.gmat.emissiveIntensity = n ? 1.3 : 0;
    this.sea.material.color.set(n ? '#17355a' : '#2b93a8'); this.land.material.color.set(n ? '#5f7a62' : '#b9cf95');
  }

  // ---------- every frame ----------
  update(dt, simDt) {
    const S = this.sim, n = S.k.cacheFrames, V = this.viewCon, k = 1 - Math.exp(-dt * 9), up = S.inst.state !== 'DOWN'; this.time += dt;
    for (let i = 0; i < MAXBUF; i++) {
      const con = S.bufCon[i], d = S.bufDirty[i], on = i < n, dim = V && con !== V; const h = !on ? .12 : !con ? .25 : dim ? .3 : d ? 1.7 : .55 + Math.min(S.bufTouch[i], 8) * .05;
      this.tileH[i] += (h - this.tileH[i]) * k; this.flash[i] = Math.max(0, this.flash[i] - dt * 2);
      const c = this.tileC[i]; c.lerp(!on ? OFF : !con || dim ? FREE : d ? RED : PC[con], k); const x = BX - 16.3 + (i % SIDE) * TILE, z = BZ - 16.3 + (i / SIDE | 0) * TILE;
      this.put(this.tiles, i, x, TOP + .06 + this.tileH[i] / 2, z, 1, this.tileH[i], 1); this.tiles.setColorAt(i, this.flash[i] > 0 ? this.tmp.copy(c).lerp(WHITE, this.flash[i] * .8) : c);
    }
    this.dirtyInst(this.tiles);
    // Cursors on the library terrace keep their slot until they age out.
    const keys = new Set(S.lib.keys()); for (let i = 0; i < 120; i++) if (this.bookK[i] && !keys.has(this.bookK[i])) this.bookK[i] = null; else if (this.bookK[i]) keys.delete(this.bookK[i]);
    for (const q of keys) { let i = 0; while (i < 120 && this.bookK[i]) i++; if (i === 120) break; this.bookK[i] = q; this.bookT[i] = 0; }
    for (let i = 0; i < 120; i++) { const q = this.bookK[i], v = q && S.lib.get(q), x = 5.6 + (i % 20) * .78, z = 8.6 + (i / 20 | 0) * 1.75; this.bookT[i] += dt; const h = v ? 1 + Math.min(1.2, Math.log2(1 + v.n) * .22) : .05, dm = v && V && v.con !== V; this.put(this.books, i, x, TOP + 3.7 + h / 2, z, 1, h, 1); this.books.setColorAt(i, v ? this.tmp.copy(dm ? FREE : PC[v.con]).lerp(WHITE, Math.max(0, .9 - this.bookT[i])) : WHITE); }
    this.dirtyInst(this.books);
    // Houses.
    for (let i = 0; i < NSERV; i++) {
      const s = S.servers[i], [x, z] = this.housePos(i), dim = V && s.con !== V, c = !s.con || dim ? FREE : PC[s.con]; this.hBody.setColorAt(i, this.tmp.copy(c).lerp(WHITE, s.con && !dim ? .62 : .2)); this.hRoof.setColorAt(i, c);
      const wh = s.work ? .4 + s.pga / 26 : s.con ? .15 : .02; this.wH[i] += (wh - this.wH[i]) * k; this.put(this.hWork, i, x, .32 + this.wH[i] / 2, z - 3.5, 1, this.wH[i], 1); this.hWork.setColorAt(i, s.spill ? RED : c);
      const busy = s.con && s.gen, cls = busy && (s.throttled ? 'Scheduler' : WAIT_CLASS[s.ev]); this.put(this.hLamp, i, x, 6 + (busy ? Math.sin(this.time * 5 + i) * .12 : 0), z, busy ? 1 : .3, busy ? 1 : .3, busy ? 1 : .3); this.hLamp.setColorAt(i, this.tmp.set(busy ? CLASS_COLOR[cls] || '#888' : '#9aa0ac'));
    }
    for (const m of [this.hBody, this.hRoof, this.hWork, this.hLamp]) this.dirtyInst(m);
    // The walk-in PGA follows the busiest session.
    const ps = up && S.pgaStar(), pcol = ps ? PC[ps.con] : FREE; this.pgaRoof.material.color.copy(pcol); this.gears.rotation.y += ps && ps.gen ? simDt * 2.2 : 0;
    this.bins.forEach((m, i) => { const a = ['sort', 'hash', 'bitmap'][i], on = ps && ps.work && ps.area === a, want = on ? .5 + Math.min(1, ps.work / 48) * 3.9 : .12; m.userData.h += (want - m.userData.h) * k * .5; m.scale.y = m.userData.h; m.position.y = 1.1 + m.userData.h / 2; m.material.color.copy(on ? ps.spill ? RED : pcol : FREE); });
    BG.forEach((id, i) => { const [x, z, h] = POS[id], on = up && S.bgBusy(id); this.put(this.bgLamp, i, x + (id === 'dbwn' ? 0 : 2.6), Math.min(h, 11) + .8, z, on ? 1 : .5, on ? 1 : .5, on ? 1 : .5); this.bgLamp.setColorAt(i, on ? this.tmp.set('#3fd06a') : this.tmp.set('#8d8798')); }); this.dirtyInst(this.bgLamp);
    // Redo ring.
    const L = S.k.logBuffer, a0 = S.flushed % L / L * 60, len = Math.max(0, S.head - S.flushed) / L * 60;
    for (let i = 0; i < 60; i++) { const d = (i - a0 + 60) % 60, on = d < len, a = i / 60 * 6.2832, h = on ? 1.5 : .35; this.put(this.ring, i, 40 + Math.cos(a) * 4, TOP + .5 + h / 2, 13 + Math.sin(a) * 4, 1, h, 1, -a); this.ring.setColorAt(i, on ? ORANGE : this.tmp.set('#b59a80')); } this.dirtyInst(this.ring);
    const lw = S.lgwr, g = S.groups[S.cur], gz = 6.4 + (g.n - 1) * 6.6, wp = lw.busy ? 1 : 0; this.wag = (this.wag || 0) + (wp - (this.wag || 0)) * Math.min(1, dt * 10); this.wagon.position.set(47 + this.wag * 17, .3, 13 + (gz - 13) * this.wag * .6);
    S.groups.forEach((g, i) => { const m = this.logs[i], f = Math.max(.01, Math.min(1, g.used / g.size)); for (const q of m.fill) { q.scale.x = 16 * f; q.position.x = m.x - 8 + 8 * f; q.material.color.set(g.status === 'CURRENT' ? '#ff7a14' : g.status === 'ACTIVE' ? '#c9402c' : '#a58f7a'); } m.lamp.material.color.set(g.status === 'CURRENT' ? '#3fd06a' : g.status === 'ACTIVE' ? '#ff4a36' : '#9aa0ac'); });
    // Recovery area, archiver, writers.
    this.fr = (this.fr ?? S.fra) + (S.fra - (this.fr ?? S.fra)) * k; const wh = .3 + this.fr / 100 * 4; this.water.scale.y = wh; this.water.position.y = .5 + wh / 2; this.water.material.color.set(S.fra > 90 ? '#d8493a' : '#3fa7c4');
    for (let i = 0; i < 16; i++) { const on = i < S.archived.length; this.put(this.arcBox, i, 69.5 + (i % 8) * 1.9, on ? .6 + wh + .3 : -20, -29.5 + (i / 8 | 0) * 4.6, 1, 1, 1, i * .4); } this.dirtyInst(this.arcBox);
    const A = S.arc, ap = A.busy ? 1 - A.t / A.total : 0; this.truck.position.set(66, .1, A.busy ? 2 - ap * 22 : -2); this.truck.rotation.y = Math.PI / 2;
    this.cranes.forEach((c, i) => { const b = S.dbw[i].busy; c.userData.a = (c.userData.a || 0) + (b ? simDt * 5 : 0); c.rotation.y = -Math.PI / 2 * Math.cos(c.userData.a + i) + (i ? .3 : -.3); });
    if (this.ring0 > 0) this.ring0 -= dt; this.bell.rotation.z = this.ring0 > 0 ? Math.sin(this.time * 14) * .5 * this.ring0 : 0;
    const shut = S.now < S.wal && up; this.armA += ((shut ? 0 : 1) - this.armA) * Math.min(1, dt * 7); this.arm.rotation.z = -this.armA * 1.25; this.gate[0].material.color.set(shut ? '#ff3b28' : '#4a3f52'); this.gate[1].material.color.set(shut ? '#4a3f52' : '#3fd06a');
    const rec = S.inst.state !== 'OPEN'; this.siren.material.color.set(rec && Math.sin(this.time * 10) > 0 ? '#ff2a1a' : '#7d2b24'); this.scope.rotation.y = this.time * .15;
    this.waves.forEach((w, i) => { const t = (this.time * .5 + i / 3) % 1; w.scale.setScalar(1 + t * 6); w.material.opacity = up ? .8 * (1 - t) : 0; });
    const thr = S.servers.some(s => s.throttled); this.lights.forEach((m, i) => m.material.color.set((S.k.resmgr ? thr ? i === 1 : i === 2 : false) ? m.userData.c : '#3a3f4a'));
    const im = S.k.inmemory && up; this.imH += ((im ? 1 : .08) - this.imH) * k * .4; if (this.imScan >= 0 && (this.imScan += dt * 1.6) > 1) this.imScan = -1; for (let i = 0; i < 9; i++) { const h = this.imH * (3.4 + (i * 5 % 4)); this.put(this.im, i, 18.1 + i * 1.24, TOP + .6 + h / 2, -13, 1, h, 1); this.im.setColorAt(i, this.tmp.set(['#2f6fe0', '#1d9a8f', '#7c5ac7'][i % 3]).lerp(WHITE, this.imScan >= 0 && i === 3 ? .8 : im ? .1 : .5)); } this.dirtyInst(this.im);
    // Containers: closed ones go grey, unplugged ones lift off.
    for (let i = 1; i < 7; i++) { const c = S.con(i), m = this.isl[i], ab = c.state === 'ABSENT', op = c.state === 'READ WRITE' || c.state === 'READ ONLY', grow = c.state === 'CREATING' ? Math.max(.03, 1 - c.t / 5) : 1; m.g.visible = !ab; m.vis += (((op ? 1 : .42) * (V && V !== i ? .45 : 1)) - m.vis) * k; m.mat.color.setScalar(m.vis); m.gmat.color.setScalar(m.vis); if (this.night) m.gmat.emissiveIntensity = op ? 1.3 : 0; m.y += ((c.state === 'UNPLUGGED' ? 16 : 0) - m.y) * k * .3; m.g.position.y = m.y + (m.y > 1 ? Math.sin(this.time) * .5 : 0); m.town.scale.y = grow; if (i === 6) this.lot.visible = ab || c.state === 'CREATING'; }
    this.plat.material = this.mat;
    // Traffic.
    const zs = Math.min(1, Math.max(.38, this.cam.position.distanceTo(this.ctl.target) / 130));
    for (let j = this.pk.length; j--;) { const p = this.pk[j], sz = p.size * zs; p.t += simDt ? dt * Math.min(2, Math.max(.35, simDt / dt)) : this.tracing ? dt : 0; const u = p.t / p.dur; if (u >= 1) { this.put(this.pm, p.i, 0, -50, 0, 0, 0, 0); this.free.push(p.i); this.pk.splice(j, 1); continue; } if (u < 0) continue; const e = u * u * (3 - 2 * u); this.put(this.pm, p.i, p.a[0] + (p.b[0] - p.a[0]) * e, p.a[1] + (p.b[1] - p.a[1]) * e + Math.sin(u * Math.PI) * p.lift, p.a[2] + (p.b[2] - p.a[2]) * e, sz, sz, sz); } this.pm.instanceMatrix.needsUpdate = true;
    if (this.fly) { const f = this.fly; f.t = Math.min(1, f.t + dt / 1.2); const e = f.t < .5 ? 4 * f.t ** 3 : 1 - (-2 * f.t + 2) ** 3 / 2; this.ctl.target.lerpVectors(f.a, f.b, e); this.cam.position.lerpVectors(f.c, f.d, e); if (f.t >= 1) this.fly = null; }
    const T = this.ctl.target, ox = T.x, oz = T.z; T.x = Math.max(-95, Math.min(95, T.x)); T.z = Math.max(-92, Math.min(92, T.z)); T.y = Math.max(0, Math.min(20, T.y)); this.cam.position.x += T.x - ox; this.cam.position.z += T.z - oz;
    this.ctl.update(); this.R.render(this.scene, this.cam); this.drawLabels();
  }
  dirtyInst(m) { m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true; }
  lighter() { if (this.ratio > 1) this.ratio = 1; else if (this.R.shadowMap.enabled) { this.R.shadowMap.enabled = false; this.sun.castShadow = false; this.scene.traverse(o => o.material && (o.material.needsUpdate = true)); } else if (this.ratio > .7) this.ratio = .7; else return false; this.R.setPixelRatio(this.ratio); this.re = true; this.resize(); if (this.pad) this.inset(...this.pad); return true; }
}
