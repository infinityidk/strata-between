import { locateCoffin } from './coffin.js';
export { locateCoffin };

// Mineral parcels retain their provenance. River incursions are the source of
// new parcels and record their input separately from movement inside the field.
export const W = 160;
export const H = 80;
const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
const index = (x, y) => y * W + x;
const inside = (x, y) => x >= 0 && x < W && y >= 0 && y < H;
const at = (w, x, y) => inside(x, y) ? w.cells[index(x, y)] : null;
const soil = c => c != null && c.material < 4;

const sites = {
  guangzhou: {
    name: '红黏土缓坡', names: ['腐殖表土', '棕黄黏土', '红褐黏土', '深层母质'],
    p: [45, 30, 25, 21], relief: 2.7, erodibility: 0.62,
    chemistry: { boneRate: .29, sorption: .73, capacity: 66, percolation: .27, lateral: .07 }
  },
  shimian: {
    name: '砂质河阶', names: ['腐殖表土', '棕褐砂土', '浅色砂层', '含砾母质'],
    p: [39, 25, 18, 20], relief: 2, erodibility: 0.95,
    chemistry: { boneRate: .11, sorption: .25, capacity: 18, percolation: .62, lateral: .20 }
  },
  terrace: {
    name: '粉砂坡脚', names: ['暗色表土', '黄褐粉砂', '浅黄粉土', '深层母质'],
    p: [42, 32, 27, 25], relief: 3.4, erodibility: 0.8,
    chemistry: { boneRate: .17, sorption: .34, capacity: 32, percolation: .50, lateral: .12 }
  }
};

// Classes describe the dominant moving fraction in the model grid. They are
// ordinal (fine, medium, coarse), with no conversion to measured millimetres.
const grainBySite = {
  guangzhou: [1, 0, 0, 1],
  shimian: [1, 2, 1, 2],
  terrace: [1, 1, 0, 2]
};
export function grainClass(world, cell) {
  return cell?.grain ?? (grainBySite[world.siteId] || grainBySite.terrace)[cell?.material] ?? 0;
}

function seedNumber(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value >>> 0;
  let hash = 2166136261;
  for (const character of String(value ?? 1)) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619);
  return hash >>> 0;
}

function generator(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let k = Math.imul(state ^ (state >>> 15), state | 1);
    k ^= k + Math.imul(k ^ (k >>> 7), k | 61);
    return ((k ^ (k >>> 14)) >>> 0) / 4294967296;
  };
}

export function createWorld(seed, siteId) {
  const n = seedNumber(seed);
  const rand = generator(n);
  const options = Object.keys(sites);
  const seededSite = options[Math.floor(rand() * options.length)];
  const chosen = Object.hasOwn(sites, siteId) ? siteId : seededSite;
  const site = sites[chosen];
  const ground = [];
  const cells = Array(W * H).fill(null);
  const phase = rand() * 6.28;
  const phase2 = rand() * 6.28;
  const phase3 = rand() * 6.28;
  const baseHeight = 24 + rand() * 3;
  for (let x = 0; x < W; x++) {
    const surfaceY = Math.round(baseHeight + site.relief * Math.sin(x / 29 + phase) +
      1.4 * Math.sin(x / 13 + phase2) + 0.8 * Math.cos(x / 47 + phase3));
    ground.push(surfaceY);
    const upper = surfaceY + Math.round(6 + 1.5 * Math.sin(x / 19 + phase));
    const middle = Math.round(48 + 3.1 * Math.sin(x / 26 + phase2));
    const lower = Math.round(64 + 3.6 * Math.sin(x / 32 + phase3));
    for (let y = surfaceY; y < H; y++) {
      const material = y < upper ? 0 : y < middle ? 1 : y < lower ? 2 : 3;
      const origin = index(x, y);
      cells[origin] = {
        material, origin, deposit: 'natural', batch: 0,
        p: site.p[material] + 3.8 * Math.sin(x / 17 + y / 11 + phase2) + (rand() - 0.5) * 4
      };
    }
  }
  return {
    seed: n, siteId: chosen, siteName: site.name, materialNames: [...site.names],
    cells, initialSurface: ground, revision: 0, coffin: null, plants: [], lastAction: null,
    inundable: chosen === 'shimian' && (n & 1) === 0
  };
}

export function surface(world, rawX) {
  if (!Number.isFinite(rawX)) return H;
  const x = clamp(Math.floor(rawX), 0, W - 1);
  for (let y = 0; y < H; y++) if (world.cells[index(x, y)]) return y;
  return H;
}

export function snapshot(world) {
  return {
    ...world, cells: world.cells.slice(),
    coffin: world.coffin ? { ...world.coffin } : null,
    lastAction: world.lastAction ? { ...world.lastAction } : null
  };
}

function landingColumn(world, target, width) {
  let best = null;
  let bestLevel = -Infinity;
  for (let x = Math.max(0, target - width); x <= Math.min(W - 1, target + width); x++) {
    const level = surface(world, x);
    if (level <= 1) continue;
    const score = level - Math.abs(target - x) * 0.64;
    if (score > bestLevel) {
      bestLevel = score;
      best = x;
    }
  }
  if (best === null) return null;
  // Once a loose parcel reaches the heap, let it roll down a steep edge.
  // A growing heap can spread beyond the original landing window.
  let level = surface(world, best);
  for (;;) {
    let next = best, nextLevel = level;
    for (const nx of [best - 1, best + 1]) {
      if (nx < 0 || nx >= W) continue;
      const candidateLevel = surface(world, nx);
      if (candidateLevel > level + 1 && candidateLevel > nextLevel) {
        next = nx;
        nextLevel = candidateLevel;
      }
    }
    if (next === best) break;
    best = next;
    level = nextLevel;
  }
  return level > 1 ? { x: best, y: level - 1 } : null;
}

function openAir(world) {
  const marked = new Uint8Array(W * H);
  const queue = [];
  function visit(x, y) {
    if (!inside(x, y)) return;
    const i = index(x, y);
    if (marked[i] || world.cells[i]) return;
    marked[i] = 1;
    queue.push(i);
  }
  for (let x = 0; x < W; x++) visit(x, 0);
  for (let n = 0; n < queue.length; n++) {
    const i = queue[n], x = i % W, y = Math.floor(i / W);
    visit(x - 1, y); visit(x + 1, y); visit(x, y - 1); visit(x, y + 1);
  }
  return marked;
}

function exposedAnchor(world, x0, y0) {
  const mx = Math.floor(x0), my = Math.floor(y0);
  const top = surface(world, mx);
  const current = at(world, mx, my);
  if (current?.material === 4) return null;
  const airPoint = !current;
  if (soil(at(world, mx, top)) && Math.abs(y0 - top) <= (airPoint ? 1 : 3.6)) return { x: mx, y: top };
  // In a steep cut the exposed working face may be vertical. Only soil faces
  // adjacent to air connected to the sky can be reached with the shovel.
  let nearbySoil = false, nearbyVoid = false;
  for (let yy = Math.max(0, my - 5); yy <= Math.min(H - 1, my + 5); yy++) {
    for (let xx = Math.max(0, mx - 5); xx <= Math.min(W - 1, mx + 5); xx++) {
      const c = at(world, xx, yy);
      if (!c) nearbyVoid = true;
      if (soil(c)) nearbySoil = true;
    }
  }
  if (!nearbySoil || !nearbyVoid) return null;
  const air = openAir(world);
  let best = null, bestDistance = airPoint ? 1.000001 : 3.6;
  for (let yy = Math.max(0, my - 4); yy <= Math.min(H - 3, my + 4); yy++) {
    for (let xx = Math.max(0, mx - 4); xx <= Math.min(W - 1, mx + 4); xx++) {
      if (!soil(at(world, xx, yy))) continue;
      const dist = airPoint ? Math.hypot(Math.max(0, xx - x0, x0 - xx - 1),
        Math.max(0, yy - y0, y0 - yy - 1)) : Math.hypot(xx + 0.5 - x0, yy + 0.5 - y0);
      if (dist >= bestDistance) continue;
      const exposed = [[xx - 1, yy], [xx + 1, yy], [xx, yy - 1], [xx, yy + 1]].some(
        ([ax, ay]) => inside(ax, ay) && air[index(ax, ay)]);
      if (exposed) { best = { x: xx, y: yy }; bestDistance = dist; }
    }
  }
  return best;
}

function cutParcels(world, anchor, radius, depth, limit = Infinity, deepest = H - 3, shallowest = 0) {
  const load = [];
  const queue = [anchor], visited = new Set();
  for (let i = 0; i < queue.length && load.length < limit; i++) {
    const { x, y } = queue[i];
    if (!inside(x, y) || y > deepest || y < shallowest) continue;
    const k = index(x, y);
    if (visited.has(k)) continue;
    visited.add(k);
    const dx = (x - anchor.x) / (radius + 0.35);
    // Cut a rounded scoop around the contact point; no column can be
    // excavated at a distant height simply because it shares the same x.
    const offset = y - anchor.y;
    if (Math.abs(dx) > 1 || offset < -2 || offset >= depth * Math.sqrt(1 - dx * dx)) continue;
    const cell = at(world, x, y);
    if (!soil(cell)) continue;
    world.cells[k] = null;
    load.push({ x, y, cell });
    queue.push({ x: x - 1, y }, { x: x + 1, y }, { x, y: y - 1 }, { x, y: y + 1 });
  }
  return load;
}

// Keep the vertical order in each unsupported column. Actual wood cells
// arrest a fall, including the two boards around an empty coffin chamber.
function supportedColumns(world, transfers) {
  for (let x = 0; x < W; x++) {
    let dest = H - 1;
    for (let y = H - 1; y >= 0; y--) {
      const c = at(world, x, y);
      if (!c) continue;
      if (c.material === 4 && !c.looseWood) { dest = y - 1; continue; }
      if (dest !== y) {
        world.cells[index(x, y)] = null;
        world.cells[index(x, dest)] = c.material===4 ? c : { ...c, deposit: 'settle', batch: world.revision + 1 };
        transfers.push({ x, y, tx: x, ty: dest, material: c.material });
      }
      dest--;
    }
  }
}

function bottomBoard(c, i) {
  return c.y + (c.offsets?.[i] ?? 0) + c.h - 1 + (c.floorDrop?.[i] ?? 0);
}

function settleUnsupported(world) {
  const transfers = [];
  supportedColumns(world, transfers);
  const c = world.coffin;
  if (!c) return transfers;
  let distance = H;
  for (let i = 0; i < c.w; i++) {
    const floor = bottomBoard(c, i);
    let count = 0;
    while (floor + count + 1 < H && !at(world, c.x + i, floor + count + 1)) count++;
    distance = Math.min(distance, count);
  }
  if (!distance) return transfers;
  // If the entire support is excavated, the rigid structure also lowers.
  // Move the enclosed volume together so no trapped parcel is overwritten.
  for (let i = 0; i < c.w; i++) {
    const x = c.x + i, roof = c.y + (c.offsets?.[i] ?? 0);
    for (let y = bottomBoard(c, i); y >= roof; y--) {
      const parcel = at(world, x, y);
      world.cells[index(x, y + distance)] = parcel;
      world.cells[index(x, y)] = null;
      if (parcel) transfers.push({ x, y, tx: x, ty: y + distance, material: parcel.material });
    }
  }
  world.coffin = { ...c, y: c.y + distance };
  supportedColumns(world, transfers);
  return transfers;
}

function throwParcels(world, load, targetX, width, tool, batch) {
  const particles = [];
  for (const { x, y, cell } of load) {
    const destination = landingColumn(world, targetX, width) || landingColumn(world, x, W);
    if (!destination) throw new Error('土体没有可用的落点');
    const { x: tx, y: ty } = destination;
    world.cells[index(tx, ty)] = { ...cell, deposit: tool === 'backfill' ? 'backfill' : 'throw',
      fabric: 'clod', root: false, burrow: false, batch };
    particles.push({ x, y, tx, ty, material: cell.material });
  }
  return particles;
}

export function dig(world, x0, y0, x1, y1, tool = 'shovel', impulse = null) {
  const result = { moved: 0, particles: [] };
  if (![x0, y0, x1, y1].every(Number.isFinite) || !['shovel', 'trowel', 'backfill'].includes(tool)) return result;
  const length = Math.hypot(x1 - x0, y1 - y0);
  if (length < 1.5 || !inside(Math.floor(x0), Math.floor(y0))) return result;
  const anchor = exposedAnchor(world, x0, y0);
  if (!anchor) return result;
  const fromX = anchor.x;
  const sign = Math.abs(x1 - x0) < 0.7 ? (fromX > W / 2 ? -1 : 1) : Math.sign(x1 - x0);
  const fine = tool === 'trowel';
  const radius = fine ? 3 : clamp(Math.round(4 + length * 0.13), 5, 10);
  const depth = fine ? clamp(Math.round(1.8 + length * 0.13), 2, 5) : clamp(Math.round(3.2 + length * 0.2), 4, 11);
  const throwScale = Number.isFinite(impulse) ? 0.45 + 1.1 * clamp(impulse, 0, 1) : 1;
  const target = tool === 'backfill' ? Math.round(x1) :
    fromX + sign * (radius + 3 + Math.min(52, Math.round(length * throwScale * (fine ? 0.42 : 0.85))));
  const targetX = clamp(target, 0, W - 1);
  const batch = world.revision + 1;
  const load = cutParcels(world, anchor, radius, depth);
  if (load.length) result.settled = settleUnsupported(world);
  result.particles = throwParcels(world, load, targetX, fine ? 4 : 7, tool, batch);
  result.moved = result.particles.length;
  if (result.moved) {
    world.revision = batch;
    world.lastAction = anchor;
  }
  return result;
}

// A live stroke holds the actual excavated parcels outside the transect until
// release. Path points use grid coordinates. A tap leaves the scene untouched.
const blades = {
  shovel: { capacity: 156, radius: 1.95, depth: 2.65 },
  trowel: { capacity: 42, radius: 1.05, depth: 1.65 },
  backfill: { capacity: 138, radius: 1.85, depth: 2.4 }
};
const shovelCapacity = 82;
const strokeStep = 0.82;
function beginArchivedStroke(world, x, y, tool = 'shovel') {
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Object.hasOwn(blades, tool)) return null;
  return {
    tool, capacity: blades[tool].capacity, load: [], start: { x, y }, pointer: { x, y },
    tail: [{ x, y }], distance: 0, untilNext: 1.5, started: false, lifted: false,
    lastContact: null, baseRevision: world.revision, ended: false
  };
}

function scrapePoint(world, s, x, y) {
  if (s.load.length >= s.capacity || s.lifted || !inside(Math.floor(x), Math.floor(y))) return;
  const anchor = exposedAnchor(world, x, y);
  if (!anchor) {
    if (s.lastContact && y < s.lastContact.y - 2.5) s.lifted = true;
    return;
  }
  const blade = blades[s.tool];
  const deepest = Math.min(H - 3, Math.floor(y + blade.depth - 0.5));
  const parcels = cutParcels(world, anchor, blade.radius, blade.depth, s.capacity - s.load.length, deepest, Math.floor(y - blade.radius));
  if (parcels.length) {
    s.load.push(...parcels);
    s.lastContact = { x, y };
    world.revision = s.baseRevision + s.load.length;
  }
}

function advanceArchivedStroke(world, s, x, y) {
  if (!s || s.ended || !Number.isFinite(x) || !Number.isFinite(y))
    return { moved: 0, total: s?.load.length ?? 0, capacity: s?.capacity ?? 0 };
  const start = s.pointer;
  const length = Math.hypot(x - start.x, y - start.y);
  if (!length) return { moved: 0, total: s.load.length, capacity: s.capacity };
  const oldLoad = s.load.length;
  let offset = s.untilNext;
  // Resample the path by arc length so a slow device produces comparable
  // trenches. Use the event vertices for replay, including changes of heading.
  while (offset <= length + 1e-9 && !s.lifted && s.load.length < s.capacity) {
    if (!s.started) {
      s.started = true;
      scrapePoint(world, s, s.start.x, s.start.y);
    }
    const t = Math.min(1, offset / length);
    scrapePoint(world, s, start.x + (x - start.x) * t, start.y + (y - start.y) * t);
    offset += strokeStep;
  }
  s.untilNext = Math.max(0, offset - length);
  s.distance += length;
  s.pointer = { x, y };
  s.tail.push({ x, y });
  let tailLength = 0;
  for (let i = s.tail.length - 1; i > 0; i--) {
    const a = s.tail[i - 1], b = s.tail[i];
    tailLength += Math.hypot(a.x - b.x, a.y - b.y);
    if (tailLength >= 6) { s.tail.splice(0, i - 1); break; }
  }
  return { moved: s.load.length - oldLoad, total: s.load.length, capacity: s.capacity };
}

function finishArchivedStroke(world, s, x, y, impulse = null) {
  if (!s || s.ended) return { moved: 0, particles: [] };
  advanceArchivedStroke(world, s, x, y);
  s.ended = true;
  if (!s.load.length) return { moved: 0, particles: [] };
  const end = s.pointer;
  const tail = s.tail[0];
  const dx = end.x - tail.x, dy = end.y - tail.y;
  const ux = Math.abs(dx) < 0.4 ? (end.x > W / 2 ? -0.55 : 0.55) : dx / Math.hypot(dx, dy);
  const strength = Number.isFinite(impulse) ? clamp(impulse, 0, 1) : 0.5;
  const throwLength = s.tool === 'trowel' ? 2 + 12 * strength : 4 + 27 * strength;
  const targetX = clamp(Math.round(end.x + (s.tool === 'backfill' ? 0 : ux * throwLength)), 0, W - 1);
  const batch = world.revision + 1;
  const settled = settleUnsupported(world);
  const particles = throwParcels(world, s.load, targetX, s.tool === 'trowel' ? 2 : 4, s.tool, batch);
  world.revision = batch;
  world.lastAction = { x: clamp(Math.floor(s.lastContact.x), 0, W - 1), y: clamp(Math.floor(s.lastContact.y), 0, H - 1) };
  s.load.length = 0;
  return { moved: particles.length, particles, settled };
}


const faceDirections = [[0,-1],[-1,0],[1,0],[0,1]];
const exteriorCache = new WeakMap();
function exterior(world) {
  let entry = exteriorCache.get(world);
  if (!entry || entry.revision !== world.revision) {
    entry = {revision: world.revision, air: openAir(world)};
    exteriorCache.set(world, entry);
  }
  return entry.air;
}

// Each returned face has an adjacent exterior air cell from which the blade
// can reach it. A face in a buried pocket or behind a board is inaccessible.
function bladeFace(world, air, x, y, fromX, fromY) {
  if (!inside(x,y) || y>=H-2 || !soil(at(world,x,y))) return null;
  let best=null, bestDistance=Infinity;
  for (const [dx,dy] of faceDirections) {
    const ax=x+dx, ay=y+dy;
    if (!inside(ax,ay) || !air[index(ax,ay)]) continue;
    const distance=(ax-fromX)**2+(ay-fromY)**2;
    if (distance<bestDistance) {bestDistance=distance;best={x,y,entryX:ax,entryY:ay};}
  }
  return best;
}

function nearFace(world, air, x, y, reach, from={x,y}) {
  let best=null, cost=Infinity;
  const r=Math.ceil(reach);
  for (let yy=Math.max(0,Math.floor(y)-r); yy<=Math.min(H-3,Math.floor(y)+r); yy++) {
    for (let xx=Math.max(0,Math.floor(x)-r); xx<=Math.min(W-1,Math.floor(x)+r); xx++) {
      const d=(xx-x)**2+(yy-y)**2;
      if (d>reach*reach || d>=cost) continue;
      const face=bladeFace(world,air,xx,yy,from.x,from.y);
      if (face) {cost=d;best=face;}
    }
  }
  return best;
}

function probeAt(world, air, x, y, modern=false) {
  const tip={x:Math.floor(x),y:Math.floor(y)};
  if (!inside(tip.x,tip.y)) return {status:modern&&tip.y<0?'air':'blocked',tip,face:null};
  const c=at(world,tip.x,tip.y);
  if (c) {
    const face=bladeFace(world,air,tip.x,tip.y,x,y);
    return {status:face?'ready':'blocked',tip,face};
  }
  if (!air[index(tip.x,tip.y)]) return {status:'blocked',tip,face:null};
  const face=nearFace(world,air,tip.x,tip.y,modern?2.4:1);
  return {status:face?'ready':'air',tip:face?{x:face.x,y:face.y}:tip,face};
}

/** Hover metadata and the first physically reachable blade position. */
export function probeBlade(world,x,y,modern=false) {
  if (![x,y].every(Number.isFinite)) return null;
  const air=exterior(world);
  const probe=probeAt(world,air,x,y,modern);
  if (probe.status==='blocked') {
    // Project the visible tool onto the nearest exposed face. Keep the pointer
    // as the user's requested location; projection never authorises an edit.
    let best;
    for (const reach of [3,8,18,40,Math.hypot(W,H)]) {
      best=nearFace(world,air,x,y,reach);
      if (best) break;
    }
    if (best) probe.tip={x:best.x,y:best.y};
  }
  return probe;
}

/** A stroke starts with an empty blade. A press inside solid soil stays locked
 * until the pointer emerges into exterior air. */
export function beginStroke(world,x,y,tool='shovel',version=2) {
  if (![x,y].every(Number.isFinite) || !Object.hasOwn(blades,tool)) return null;
  const probe=probeBlade(world,x,y,version>=3);
  const entry=probe.face?{x:probe.face.entryX,y:probe.face.entryY}:probe.tip;
  const capacity=version>=3&&tool==='shovel'?shovelCapacity:blades[tool].capacity;
  return {tool,version,capacity,load:[],start:{x,y},pointer:{x,y},
    tip:probe.tip,entry,status:probe.status,direction:1,tangent:{x:0,y:0},passDepth:0,
    locked:probe.status==='blocked',air:exterior(world).slice(),distance:0,
    untilNext:1.5,started:false,lifted:false,lastContact:null,
    baseRevision:world.revision,ended:false};
}

function markExcavatedAir(world,s,parcels) {
  const queue=[];
  function visit(x,y) {
    if (!inside(x,y)) return;
    const i=index(x,y);
    if (world.cells[i] || s.air[i]) return;
    s.air[i]=1;
    queue.push(i);
  }
  for (const p of parcels) visit(p.x,p.y);
  // Removing the last parcel across an opening may also expose a cavity.
  for(let j=0;j<queue.length;j++) {
    const i=queue[j],x=i%W,y=Math.floor(i/W);
    for(const [dx,dy] of faceDirections) visit(x+dx,y+dy);
  }
}

function faceAlongMotion(world,s,rawX,rawY) {
  const from=s.entry,dx=rawX-from.x,dy=rawY-from.y;
  const steps=Math.ceil(Math.max(Math.abs(dx),Math.abs(dy))*2);
  let previous=from;
  for(let k=1;k<=steps;k++) {
    const x=Math.round(from.x+dx*k/steps),y=Math.round(from.y+dy*k/steps);
    if (s.version>=3 && y<0 && x>=0 && x<W) {previous={x,y};continue;}
    if (!inside(x,y)) break;
    if (!s.air[index(x,y)]) {
      const face=bladeFace(world,s.air,x,y,previous.x,previous.y);
      return {face,tip:face?{x,y}:previous,entry:previous,obstructed:true};
    }
    previous={x,y};
  }
  return {face:null,tip:previous,entry:previous,obstructed:false};
}

function moveBlade(world,s,x,y,dx,dy) {
  if (s.locked) {
    const xx=Math.floor(x), yy=Math.floor(y);
    if ((!inside(xx,yy) || !s.air[index(xx,yy)]) && !(s.version>=3&&yy<0)) return;
    // A pointer dragged out of buried soil first emerges into open air.
    // Scraping can resume when this exposed blade next meets a soil face.
    s.locked=false;
    s.tip={x:xx,y:yy};
    s.entry=s.tip;
    s.status='air';
    return;
  }
  const movement=faceAlongMotion(world,s,x,y);
  let face=movement.face;
  if (!face && !movement.obstructed) {
    face=nearFace(world,s.air,x,y,s.version>=3?2.4:1.01,s.entry);
    // When scraping horizontally, the metal follows a shallow groove it just
    // opened. A deliberate upward movement lifts it out of that groove.
    if (!face && s.lastContact && !s.lifted && Math.abs(dx)>Math.abs(dy)*1.25) {
      const reach=Math.ceil(blades[s.tool].depth+s.passDepth);
      for(let drop=1;drop<=reach;drop++) {
        const xx=Math.floor(x),yy=Math.floor(y)+drop;
        if(!inside(xx,yy)) break;
        if (!at(world,xx,yy)) continue;
        face=bladeFace(world,s.air,xx,yy,xx,yy-1);
        break;
      }
    }
  }
  if(!face) {
    s.tip=movement.tip;s.entry=movement.entry;
    if (!movement.obstructed && dy<0 && -dy>Math.abs(dx)*0.4) s.lifted=true;
    s.status=s.load.length>=s.capacity?'full':movement.obstructed?'blocked':s.load.length?'carrying':'air';
    return;
  }

  s.tip={x:face.x,y:face.y};s.entry={x:face.entryX,y:face.entryY};
  if(s.load.length>=s.capacity){s.status='full';return;}
  const blade=blades[s.tool];
  // Cut only the slice touched by the metal face; the origin and all removed
  // parcels must be solid-connected, including when dragging down a pit wall.
  const reach=s.version>=3?Math.max(y,face.y):y;
  const parcels=cutParcels(world,face,blade.radius,blade.depth,s.capacity-s.load.length,
    Math.min(H-3,face.y+blade.depth-0.3,Math.floor(reach+blade.depth+s.passDepth)),Math.max(0,face.y-1));
  if (!parcels.length){s.status=s.load.length?'carrying':'ready';return;}
  s.load.push(...parcels);
  markExcavatedAir(world,s,parcels);
  s.entry=s.tip;
  s.lastContact={...s.tip};
  s.lifted=false;
  s.status=s.load.length>=s.capacity?'full':'cutting';
  world.revision=s.baseRevision+s.load.length;
}

export function advanceStroke(world,s,x,y) {
  const reading=()=>({moved:0,total:s?.load.length??0,capacity:s?.capacity??0,
    tip:s?.tip,status:s?.status});
  if(!s||s.ended||![x,y].every(Number.isFinite)) return reading();
  const dx=x-s.pointer.x,dy=y-s.pointer.y,length=Math.hypot(dx,dy);
  if(!length)return reading();
  const before=s.load.length;
  // Use the latest drag direction even after a reversal. Net displacement from
  // the original click would throw right after a right-then-left gesture.
  if (Math.abs(dx)>0.05) {
    const nextDirection=Math.sign(dx);
    // Turning the blade back along its fresh groove starts a new pass at the
    // exposed floor. A forward sweep skims the surface once rather than
    // silently boring several blades deep at the same pointer height.
    if (s.lastContact && !s.lifted && nextDirection!==s.direction && Math.abs(dy)<=Math.abs(dx)) {
      s.passDepth=Math.min(5,s.passDepth+blades[s.tool].depth);
    }
    s.direction=nextDirection;
  }
  s.tangent={x:dx/length,y:dy/length};
  let offset=s.untilNext;
  while(offset<=length+1e-9) {
    if(!s.started) {
      s.started=true;
      moveBlade(world,s,s.start.x,s.start.y,dx,dy);
    }
    const t=Math.min(1,offset/length);
    moveBlade(world,s,s.pointer.x+dx*t,s.pointer.y+dy*t,dx,dy);
    offset+=strokeStep;
  }
  s.untilNext=Math.max(0,offset-length);
  s.distance+=length;
  s.pointer={x,y};
  return {...reading(),moved:s.load.length-before};
}

export function aimStroke(world,s,impulse=null) {
  if(!s||s.ended||!s.load.length)return null;
  const strength=Number.isFinite(impulse)?clamp(impulse,0,1):0.5;
  const throwLength=s.tool==='trowel'?2+12*strength:4+27*strength;
  const pour=s.version>=3 && strength<.23;
  const targetX=clamp(Math.round(pour?s.pointer.x:s.tip.x+(s.tool==='backfill'?0:s.tangent.x*throwLength)),0,W-1);
  const width=pour?1:s.tool==='trowel'?2:4;
  const destination=landingColumn(world,targetX,width);
  return destination?{...destination,targetX,width,pour}:null;
}

export function finishStroke(world,s,x,y,impulse=null) {
  if(!s||s.ended)return {moved:0,particles:[]};
  advanceStroke(world,s,x,y);
  const aim=aimStroke(world,s,impulse);
  s.ended=true;
  if(!s.load.length)return {moved:0,particles:[]};
  const launch={...s.tip},targetX=aim?.targetX??Math.round(launch.x);
  const batch=world.revision+1;
  const settled=settleUnsupported(world);
  const particles=throwParcels(world,s.load,targetX,aim?.width??(s.tool==='trowel'?2:4),aim?.pour?'backfill':s.tool,batch);
  world.revision=batch;world.lastAction={...s.lastContact};
  s.load.length=0;
  return {moved:particles.length,particles,settled,launch,targetX,pour:aim?.pour};
}

export function cancelStroke(world, s) {
  if (!s || s.ended) return;
  for (const { x, y, cell } of s.load) world.cells[index(x, y)] = cell;
  world.revision = s.baseRevision;
  s.load.length = 0;
  s.ended = true;
}

export function applyStroke(world, path, tool = 'shovel', impulse = null, version = 2) {
  if (!Array.isArray(path) || path.length < 2) return { moved: 0, particles: [] };
  const point = p => Array.isArray(p) ? { x: p[0], y: p[1] } : p;
  const first = point(path[0]);
  if (!first) return { moved: 0, particles: [] };
  const begin = version === 1 ? beginArchivedStroke : beginStroke;
  const advance = version === 1 ? advanceArchivedStroke : advanceStroke;
  const finish = version === 1 ? finishArchivedStroke : finishStroke;
  const s = begin(world, first.x, first.y, tool, version);
  for (let i = 1; i < path.length; i++) {
    const p = point(path[i]);
    if (p) advance(world, s, p.x, p.y);
  }
  return s ? finish(world, s, s.pointer.x, s.pointer.y, impulse) : { moved: 0, particles: [] };
}

export function placeCoffin(world, x, y, closeFit=false) {
  const pose = locateCoffin(world, x, y, closeFit);
  if (!pose) return false;
  const { x: left, y: top, w, h, offsets } = pose;
  const floor = top + h;
  world.coffin = { ...pose, offsets: offsets.slice() };
  for (let xx = left; xx < left + w; xx++) {
    const dy = offsets[xx - left];
    for (let yy = top; yy < floor; yy++) {
      if (xx === left || xx === left + w - 1 || yy === top || yy === floor - 1)
        world.cells[index(xx, yy + dy)] = { material: 4, origin: -1, deposit: 'wood', batch: world.revision + 1, p: null };
    }
  }
  world.lastAction = { x: left + Math.floor(w / 2), y: top };
  world.revision++;
  return true;
}

function reworked(c) {
  if (!c.freshDung) return c;
  return {...c, freshDung:0, dungResidue:(c.dungResidue || 0) + c.freshDung * .35};
}

function transferSurface(world, from, to, mode, transfers) {
  const y = surface(world, from);
  const destY = surface(world, to) - 1;
  const c = at(world, from, y);
  if (!soil(c) || y >= H - 2 || destY < y || from === to) return false;
  world.cells[index(from, y)] = null;
  const grain=grainClass(world,c);
  const slope=surface(world,to)-Math.min(surface(world,to-1),surface(world,to+1));
  const settled=(mode==='wash' || mode==='drift') && grain<2 &&
    (Math.abs(from-to)>=3 || slope<=2);
  world.cells[index(to, destY)] = { ...reworked(c), deposit:mode, grain, fabric:settled?'settled':'clod',
    root:false, burrow:false, batch:world.revision+1 };
  transfers.push({ x:from, y, tx:to, ty:destY, material:c.material, grain, origin:c.origin, route:'surface' });
  return true;
}

// Search only through level or descending surface cells. A higher intervening
// cell is a divide even when a deeper hollow exists beyond it.
function flowRoute(world, x, sign) {
  let level = surface(world, x);
  const reach=[34,24,12][grainClass(world,at(world,x,level))];
  let lastDown = x;
  let flat = 0;
  for (let step = 1; step <= reach; step++) {
    const nx = x + step * sign;
    if (nx < 0 || nx >= W) break;
    const next = surface(world, nx);
    if (next < level || !soil(at(world, nx, next))) break;
    if (next > level) {
      lastDown = nx;
      flat = 0;
    } else if (++flat > 8) break;
    level = next;
  }
  return lastDown;
}

function pickWeighted(items, rand) {
  if (!items.length) return null;
  let r = rand() * items.reduce((sum, item) => sum + item.weight, 0);
  for (const item of items) {
    r -= item.weight;
    if (r <= 0) return item;
  }
  return items.at(-1);
}

function rain(world, rand) {
  const ingress = underfloorSediment(world, 'wash');
  const underfloor = ingress.length ? {
    type: 'rain', transfers: ingress, title: '径流经棺底外侧搬土', period: '多个雨季',
    description: '侧面仍有流水可达的开口。较高位置的土粒被带入外侧低洼，来源与落点均在本剖面内。',
    source: { x: ingress[0].x, y: ingress[0].y }, focus: { x: ingress[0].tx, y: ingress[0].ty }
  } : null;
  const transfers = [...ingress];
  const prospects = [];
  for (let x = 1; x < W - 1; x++) {
    const y = surface(world, x);
    const c = at(world, x, y);
    if (!soil(c) || y >= H - 2) continue;
    for (const sign of [-1, 1]) {
      const dest = flowRoute(world, x, sign);
      const drop = surface(world, dest) - y;
      if (drop > 0) prospects.push({ x, sign, weight: drop ** 1.5 * (c.deposit === 'natural' ? 1 : 4) });
    }
  }
  const source = pickWeighted(prospects, rand);
  if (!source) return underfloor;
  const pulses = Math.round((25 + rand() * 22) * sites[world.siteId].erodibility);
  let deposited = 0;
  let last = source.x;
  for (let step = 0; step < pulses; step++) {
    const x = clamp(source.x + Math.round((rand() - 0.5) * 12), 0, W - 1);
    const dest = flowRoute(world, x, source.sign);
    if (transferSurface(world, x, dest, 'wash', transfers)) {
      last = dest;
      deposited++;
    }
  }
  if (!deposited) {
    const dest = flowRoute(world, source.x, source.sign);
    if (!transferSurface(world, source.x, dest, 'wash', transfers)) return underfloor;
    last = dest;
  }
  return {
    type: 'rain', transfers, title: '雨水沿坡搬土', period: '多个雨季',
    description: ingress.length ? '径流搬运地表土粒，其中一部分经侧向开口落在棺底外侧。随土迁移的磷也改变了位置。' : '雨水汇成地表径流。坡上的松散颗粒随水进入相连的低处，颗粒携带的磷随土一起移动。',
    focus: { x: last, y: surface(world, last) }, source: { x: source.x, y: surface(world, source.x) }
  };
}

// Long humid exposure is compressed into successive wet seasons. Transport
// responds to the present slope and finite source parcels at each pass.
function wetSeasons(world, rand) {
  const transfers = underfloorSediment(world, 'wash');
  const erosion = sites[world.siteId].erodibility;
  const sweeps = 5 + Math.floor(rand() * 5);
  const levels = Array.from({length: W}, (_, x) => surface(world,x));
  const runoff = (x, dir) => {
    let y = levels[x], end = x, flat = 0;
    const reach=[40,29,16][grainClass(world,at(world,x,y))];
    for (let xx = x + dir; xx >= 0 && xx < W && Math.abs(xx-x) <= reach; xx += dir) {
      const yy = levels[xx];
      if (yy < y) break;
      if (yy > y) { end = xx; flat = 0; }
      else if (++flat > 12) break;
      y = yy;
    }
    return end;
  };
  for (let sweep = 0; sweep < sweeps; sweep++) {
    const dir = rand() < .5 ? 1 : -1;
    const shifted = new Set();
    for (let k = 0; k < W; k++) {
      const x = dir > 0 ? k : W - 1 - k, y = levels[x], parcel = at(world,x,y);
      if (!soil(parcel) || y >= H - 2 || shifted.has(parcel.origin)) continue;
      const l = runoff(x,-1), r = runoff(x,1);
      const dest = levels[l] === levels[r] ? (rand() < .5 ? l : r) : (levels[l] > levels[r] ? l : r);
      const drop = levels[dest] - y;
      if (drop < 2) continue;
      const disturbed = parcel.deposit !== 'natural' || y !== world.initialSurface[x];
      const mobility = erosion * (disturbed ? .86 : .16) * Math.min(1, (.37 + drop * .09));
      if (rand() > mobility) continue;
      if (transferSurface(world,x,dest,'wash',transfers)) {
        levels[x] = surface(world,x); levels[dest]--;
        shifted.add(parcel.origin);
      }
    }
    // New slope deposits can provide material at a previously empty side opening.
    const extra = underfloorSediment(world,'wash');
    for (const move of extra) { levels[move.x] = surface(world,move.x); levels[move.tx] = surface(world,move.tx); }
    transfers.push(...extra);
  }
  const changes = settleUnsupported(world);
  const moved = new Set(transfers.map(t=>t.origin));
  transfers.push(...changes);
  const focus = transfers.find(t=>t.route==='underfloor') ||
    transfers.reduce((largest,t)=>!largest || t.ty-t.y>largest.ty-largest.y ? t : largest, null);
  const center = Math.floor(W/2);
  return {type:'rain', climate:true, transfers, title:'多个雨季的冲刷与淤积', period:'长期温湿情景 · 雨季累积',
    description: moved.size ? '裸露坡面反复汇流，松土沿实际坡向进入洼地。每次沉积后的新地形又改变下一次水流的去向。' :
      '多个雨季经过。当前剖面缺少可接收来土的低处，现场未保留可分辨的新冲积层。',
    source: focus ? {x:focus.x,y:focus.y} : {x:center,y:levels[center]},
    focus: focus ? {x:focus.tx,y:focus.ty} : {x:center,y:levels[center]}};
}

// Dry intervals can entrain exposed loose sand or silt. A real, sheltered
// receiver downwind is required. Wet cohesive clay has no such drift here.
function dryWind(world, rand) {
  if(world.siteId==='guangzhou') return null;
  const dir=rand()<.5?-1:1, transfers=[];
  const levels=Array.from({length:W},(_,x)=>surface(world,x));
  for(let pass=0;pass<3;pass++) {
    const moved=new Set();
    for(let step=0;step<W;step++) {
      const x=dir>0?step:W-1-step, y=levels[x], c=at(world,x,y);
      if(!soil(c) || c.root || c.material===0 || c.material===3 || c.deposit==='natural' ||
          moved.has(c.origin) || rand()>.58) continue;
      let dest=x;
      for(let i=1;i<=9;i++) {
        const xx=x+dir*i;
        if(!inside(xx,0) || levels[xx]<y-1 || at(world,xx,levels[xx])?.material===4) break;
        if(levels[xx]>levels[dest] && levels[xx]>y) dest=xx;
      }
      if(dest===x || !transferSurface(world,x,dest,'drift',transfers)) continue;
      levels[x]=surface(world,x);levels[dest]--;
      moved.add(c.origin);
    }
  }
  if(!transfers.length) return null;
  const focus=transfers[Math.floor(transfers.length/2)];
  return {type:'wind', climate:true, direction:dir, source:{x:focus.x,y:focus.y},
    focus:{x:focus.tx,y:focus.ty},transfers,title:'干季风搬运裸露细料',period:'降雨间歇 · 干燥地表',
    description:'阵风从裸露的疏松砂土、粉土中带走颗粒，细料沿风向落在有遮蔽的较低位置。'};
}

function overbank(world, rand) {
  if (world.siteId !== 'shimian') return null;
  const direction=world.initialSurface[0]>=world.initialSurface[W-1]?1:-1;
  const entry=direction===1?0:W-1;
  // A stage relative to the original bank. Shovelling a berm can block this
  // flood; lowering a side of the site cannot raise the upstream water level.
  const level=Math.max(2,world.initialSurface[entry]-2-Math.floor(rand()*4));
  const depths=Array.from({length:W},(_,x)=>surface(world,x));
  const reach=[];
  for(let x=entry;inside(x,0)&&depths[x]>level;x+=direction)reach.push(x);
  if(!reach.length) return null;
  const supplied=[18,58,30].map(n=>n+Math.floor(rand()*7));
  const retained=[0,0,0];
  const transfers=[];
  let origin=world.nextExternalOrigin ?? W*H;
  // Sand drops near the entry. Finer suspended material can travel further
  // and settle over the sand as the flood slackens. Each deposit consumes a
  // supplied parcel and requires space below the connected water surface.
  for(const grain of [2,1,0]) {
    const limit=grain===2?Math.min(reach.length,22):reach.length;
    for(let distance=0;distance<limit&&retained[grain]<supplied[grain];distance++) {
      const x=reach[distance], depth=depths[x]-level;
      if(depth<=0)break;
      const probability=grain===2?.91*Math.exp(-distance/16):grain===1?.72:.34;
      if(rand()>probability*Math.min(1,depth/2))continue;
      const y=--depths[x], material=grain===2?1:2;
      const cell={material,grain,origin:origin++,source:'river',deposit:'overbank',
        fabric:grain<2?'settled':'clod',p:sites.shimian.p[material],batch:world.revision+1};
      world.cells[index(x,y)]=cell;
      retained[grain]++;
      transfers.push({x:entry,y:level,tx:x,ty:y,material,grain,origin:cell.origin,route:'inflow'});
    }
  }
  if(!transfers.length)return null;
  world.nextExternalOrigin=origin;
  const destination=transfers[Math.floor(transfers.length*.65)];
  return {type:'overbank',direction,transfers, water:{level,entry,edge:reach.at(-1)},
    sediment:{supplied,retained,unretained:supplied.map((n,i)=>n-retained[i])},
    title:'洪水漫入低河阶',period:'河水漫溢与回落',
    description:'河水从剖面外带入泥沙。粗砂偏向入口沉积，较细的颗粒到达更远的低地。退水后留下的新层抬高了原地表。',
    focus:{x:destination.tx,y:destination.ty},source:{x:entry,y:level}};
}

function exposedTimber(world) {
  const c = world.coffin;
  if (!c) return null;
  const exterior = openAir(world), transfers = [], exposed = [];
  for (let x = c.x; x < c.x+c.w; x++) {
    const i = x-c.x, roof = c.y+c.offsets[i], floor = bottomBoard(c,i);
    for (let y=roof; y<=floor; y++) {
      const piece=at(world,x,y);
      if (piece?.material !== 4) continue;
      const airContact = [[0,-1],[-1,0],[1,0],[0,1]].some(([dx,dy])=>{
        const xx=x+dx, yy=y+dy;
        if (!inside(xx,yy) || !exterior[index(xx,yy)]) return false;
        if (xx<c.x || xx>=c.x+c.w || c.brokenLid) return true;
        const j=xx-c.x;
        return yy<c.y+c.offsets[j] || yy>bottomBoard(c,j);
      });
      if (!airContact) continue;
      const part=piece.part || (y===floor ? 'base' : (i===0 || i===c.w-1) && y>roof ? 'wall' : 'lid');
      const grade=Math.min(2,(piece.weathered||0)+1);
      world.cells[index(x,y)]={...piece,part,weathered:grade,
        looseWood:piece.looseWood || (grade===2 && !!piece.fragment && part!=='base')};
      exposed.push({x,y,i,part,grade,changed:piece.weathered!==grade});
    }
  }
  if (!exposed.length) return null;
  function lower(x,y,tx,ty) {
    const p=at(world,x,y);
    if (p?.material!==4 || at(world,tx,ty) || ty<=y) return false;
    const path=[{x,y}];
    if (x!==tx) path.push({x:tx,y});
    for(let yy=y+1;yy<=ty;yy++) path.push({x:tx,y:yy});
    if(path.slice(1).some(v=>at(world,v.x,v.y))) return false;
    world.cells[index(x,y)]=null;
    world.cells[index(tx,ty)]={...p,fragment:true,looseWood:p.part!=='base' && p.weathered>=2};
    transfers.push({x,y,tx,ty,material:4,route:'woodfall',path});
    return true;
  }
  const drops=c.floorDrop?.slice() || Array(c.w).fill(0);
  let brokenLid=!!c.brokenLid;
  // A weakened base can sag over an external void. Seated pieces retain
  // their bearing; nothing is inserted into an isolated empty space.
  for (const {x,y,i,part,grade} of exposed) {
    if (part!=='base' || grade<2 || at(world,x,y+1)) continue;
    let down=y;
    const limit=c.closeFit?H:y+3;
    while(down+1<H && !at(world,x,down+1) && down<limit) down++;
    if(lower(x,y,x,down)) drops[i]+=down-y;
  }
  for (const {x,y,i,part,grade} of exposed) {
    if(part!=='lid' || i===0 || i===c.w-1) continue;
    const p=at(world,x,y);
    if(p?.material!==4 || at(world,x,y-1)) continue;
    const middle=Math.abs(i-(c.w-1)/2)<c.w*.23;
    if(grade===1 && (!middle || p.fragment)) continue;
    let down=y;
    while(down+1<H && !at(world,x,down+1)) down++;
    if(grade===1) down=Math.min(down,y+1);
    if(lower(x,y,x,down)) brokenLid=true;
  }
  // When lid joints have failed, pieces of an exposed end wall can fall
  // inward, or outward onto exposed ground. Each has a clear downward path.
  if (brokenLid) {
    const ends=exposed.filter(p=>(p.i===0 || p.i===c.w-1) && p.part!=='base' && p.grade===2);
    ends.sort((a,b)=>a.y-b.y);
    for(const {x,y,i} of ends) {
      if(at(world,x,y-1)) continue;
      const inward=i===0?1:-1;
      for(const tx of [x+inward,x-inward]) {
        if(!inside(tx,y) || at(world,tx,y)) continue;
        let down=y;
        while(down+1<H && !at(world,tx,down+1)) down++;
        if(lower(x,y,tx,down)) break;
      }
    }
  }
  // Weathered loose fragments in contact with soil can become dispersed
  // organic residues. Track wood equivalents separately from mineral parcels.
  const residues=[];
  for (let y=Math.max(0,c.y-1); y<H-1; y++) {
    for (let x=Math.max(0,c.x-1); x<=Math.min(W-1,c.x+c.w); x++) {
      const piece=at(world,x,y);
      if(piece?.material!==4 || piece.weathered<2 || (!piece.looseWood && piece.part!=='wall')) continue;
      const contact=[[0,1],[-1,0],[1,0],[0,-1]].map(([dx,dy])=>({x:x+dx,y:y+dy}))
        .find(q=>soil(at(world,q.x,q.y)));
      if(!contact || (x+2*y+c.x)%3===0) continue;
      const host=at(world,contact.x,contact.y);
      world.cells[index(x,y)]=null;
      world.cells[index(contact.x,contact.y)]={...host,woodFragments:(host.woodFragments||0)+1,
        organic:Math.max(host.organic||0,.5)};
      residues.push({x,y,tx:contact.x,ty:contact.y,origin:host.origin});
    }
  }
  world.coffin={...c,floorDrop:drops,brokenLid,weathered:Math.max(c.weathered||0,...exposed.map(p=>p.grade))};
  if (!transfers.length && !residues.length && !exposed.some(p=>p.changed)) return null;
  transfers.push(...settleUnsupported(world));
  const marker=transfers[0]||exposed[Math.floor(exposed.length/2)];
  return {type:'weathering',climate:true,transfers,residues,title:world.coffin.weathered===1?'暴露木板受潮风化':transfers.some(t=>t.material===4)?'弱化木板失去支承':'暴露木质持续风化',
    period:'反复干湿交替',source:{x:marker.x,y:marker.y},focus:{x:marker.tx??marker.x,y:marker.ty??marker.y},
    description:residues.length?'木质失去强度，板片在有净空处下落。部分接触土壤的碎片进一步分散，邻近沉积中保留了有机碎屑。':transfers.some(t=>t.material===4)?'通气、受潮的木板逐步劣化。有净空的板片弯落到真实支承上，贴地或仍受支撑的部分保留下来。':
      '露在空气中的木质出现风化纹理。此处仍有支承，局部轮廓得以保存。'};
}

function slump(world, rand) {
  const banks = [], transfers = [];
  for (let x = 1; x < W - 1; x++) {
    const y = surface(world, x);
    if (!soil(at(world, x, y))) continue;
    for (const dir of [-1, 1]) {
      const target = x + dir;
      const drop = surface(world, target) - y;
      if (drop >= 4 && soil(at(world, target, surface(world, target))))
        banks.push({ x, target, weight: drop });
    }
  }
  const bank = pickWeighted(banks, rand);
  if (!bank) return null;
  const dir = bank.target - bank.x;
  for (let n = 0; n < 20; n++) {
    const x = bank.x - Math.floor(rand() * 3) * dir;
    const dest = bank.target + Math.floor(rand() * 3) * dir;
    if (inside(x, 0) && inside(dest, 0)) {
      // Slumped material reaches the toe of this face, without jumping a ridge.
      const limit = flowRoute(world, x, dir);
      if ((limit - dest) * dir >= 0) transferSurface(world, x, dest, 'slump', transfers);
    }
  }
  // At least the initial face must have changed for a collapse to be recorded.
  if (!transfers.length && !transferSurface(world, bank.x, bank.target, 'slump', transfers)) return null;
  return {
    type: 'slump', transfers, title: '陡壁局部滑落', period: '坑壁暴露期间',
    description: '失去侧向支撑的土块滑到坡脚。原土仍能保留成团的颜色和结构，局部接触面改变了。',
    focus: { x: bank.target, y: surface(world, bank.target) }, source: { x: bank.x, y: surface(world, bank.x) }
  };
}

function stableStep(site, c) {
  if (c.deposit !== 'natural' || c.material === 0) return 1;
  if (site === 'guangzhou' && c.material >= 1) return 3;
  return site === 'shimian' ? 1 : 2;
}

// Gravity or runoff can carry a real surface parcel through an open side
// below the floor. The route moves inward/downward through exterior air. The
// topmost cell in a column may be a roof while the receiving ground is below.
function underfloorSediment(world, mode) {
  const c = world.coffin, transfers = [];
  if (!c) return transfers;
  const bottom = x => bottomBoard(c, x - c.x);
  const far = c.x + c.w - 1;
  let opening = false;
  for (let x = c.x; x <= far; x++) {
    const below = bottom(x) + 1;
    if (below < H && !at(world, x, below)) { opening = true; break; }
  }
  if (!opening) return transfers;
  for (const dir of [1, -1]) {
    const edge = dir > 0 ? c.x : far;
    for (let pulse = 0; pulse < c.w * 4; pulse++) {
      let moved = false, exterior = null;
      // A donor must be exposed, with an actual free side into the opening.
      for (let d = 1; d <= 7 && !moved; d++) {
        const sx = edge - dir * d;
        if (!inside(sx, 0)) continue;
        const sy = surface(world, sx), parcel = at(world, sx, sy);
        if (!soil(parcel) || sy >= H - 2) continue;
        const loose = parcel.deposit !== 'natural' || parcel.material === 0;
        if (!loose && mode !== 'wash') continue;
        if (at(world, sx + dir, sy)) continue;
        exterior ??= openAir(world);
        if (!exterior[index(sx + dir, sy)]) continue;
        const queue = [{ x: sx + dir, y: sy, parent: -1 }], seen = new Set();
        let sinkIndex = -1, score = -Infinity;
        for (let i = 0; i < queue.length; i++) {
          const { x, y } = queue[i];
          if (!inside(x, y) || (x - edge) * dir >= c.w || y >= H - 1 || !exterior[index(x,y)]) continue;
          const k = index(x, y);
          if (seen.has(k)) continue;
          seen.add(k);
          const under = x >= c.x && x <= far;
          // No crossing roof/floor via the stair steps of an inclined shell.
          if (under && y <= bottom(x)) continue;
          if (under && y > sy && soil(at(world, x, y + 1))) {
            const rank = (y - sy) * 2 - Math.abs(x - edge);
            if (rank > score) { sinkIndex = i; score = rank; }
          }
          queue.push({ x, y: y + 1, parent: i }, { x: x + dir, y, parent: i });
        }
        if (sinkIndex < 0) continue;
        const sink = queue[sinkIndex], path = [];
        // Recover the accepted route from this pulse's air mask; consecutive
        // cell centres share an edge, including the step through the side gap.
        for (let i = sinkIndex; i >= 0; i = queue[i].parent)
          path.push({ x: queue[i].x, y: queue[i].y });
        path.push({ x: sx, y: sy });
        path.reverse();
        world.cells[index(sx, sy)] = null;
        // Sediment in a confined opening can be deposited, but a handful of
        // trapped crumbs does not establish a sorted sheet across the profile.
        world.cells[index(sink.x, sink.y)] = { ...reworked(parcel), deposit: mode,
          fabric:'clod', root:false, burrow:false, batch:world.revision + 1 };
        transfers.push({ x: sx, y: sy, tx: sink.x, ty: sink.y, material: parcel.material,
          origin: parcel.origin, route: 'underfloor', path });
        moved = true;
      }
      if (!moved) break;
    }
  }
  return transfers;
}

function stabilize(world) {
  const ingress = underfloorSediment(world, 'slump');
  const levels = Array.from({ length: W }, (_, x) => surface(world, x));
  const byParcel = new Map();
  let changed, reverse = false;
  do {
    changed = false;
    for (let k = 0; k < W - 1; k++) {
      const left = reverse ? W - 2 - k : k, right = left + 1;
      const from = levels[left] < levels[right] ? left : right;
      const to = from === left ? right : left;
      const y = levels[from], ty = levels[to] - 1;
      const c = at(world, from, y);
      if (!soil(c) || y >= H - 2 || levels[to] - y <= stableStep(world.siteId, c)) continue;
      world.cells[index(from, y)] = null;
      world.cells[index(to, ty)] = { ...reworked(c), deposit: 'slump', fabric: 'clod', root: false,
        burrow: false, batch: world.revision + 1 };
      levels[from] = surface(world, from); levels[to] = ty;
      const prior = byParcel.get(c.origin);
      if (prior) { prior.tx = to; prior.ty = ty; }
      else byParcel.set(c.origin, { x: from, y, tx: to, ty, material: c.material, origin: c.origin, route: 'surface' });
      changed = true;
    }
    reverse = !reverse;
  } while (changed);
  const lateIngress=world.coffin?.closeFit?underfloorSediment(world, 'slump'):[];
  if (!byParcel.size && !ingress.length && !lateIngress.length) return null;
  const transfers = [...ingress, ...byParcel.values(), ...lateIngress];
  const largest = transfers.reduce((best, p) => p.ty - p.y > best.ty - best.y ? p : best);
  return {
    type: 'stabilize', kind: 'background', title: '裸露坡面逐渐调整', period: '长期坡面调整',
    description: ingress.length || lateIngress.length ? '松散土粒从侧面开口进入棺底外侧，在低处堆积。木板仍然隔开棺内空间。场地上过陡的土坡也发生调整。' : '在各处过陡的裸露边缘，松土向相邻低处滚落、堆积。当前场地的土质和坑形决定了坡脚能接到多少土。',
    transfers, focus: { x: largest.tx, y: largest.ty }, source: { x: largest.x, y: largest.y }
  };
}

function soilSurfaceChoice(world, rand, near, margin = 8) {
  const choices = [];
  for (let x = margin; x < W - margin; x++) {
    if (!soil(at(world, x, surface(world, x)))) continue;
    choices.push({ x, weight: near ? 1 / (2 + Math.abs(x - near.x)) : 1 });
  }
  return pickWeighted(choices, rand)?.x;
}

function grazing(world, rand, near) {
  const levels = Array.from({ length: W }, (_, x) => surface(world, x));
  function walkable(x) {
    return soil(at(world, x, levels[x])) && (x < 1 || Math.abs(levels[x] - levels[x - 1]) <= 1);
  }
  // Trace two independent approach routes and keep the whole body on a
  // walkable stretch throughout the approach, including head and tail.
  let leftEnd = 0, rightEnd = W - 1;
  if (walkable(0)) while (leftEnd + 1 < W && walkable(leftEnd + 1)) leftEnd++;
  if (soil(at(world, W - 1, levels[W - 1]))) while (rightEnd > 0 && walkable(rightEnd) &&
      soil(at(world, rightEnd - 1, levels[rightEnd - 1]))) rightEnd--;
  const options = [];
  for (let x = 7; x < W - 7; x++) {
    if (x + 5 > leftEnd && x - 5 < rightEnd) continue;
    const span = levels.slice(x - 5, x + 6);
    if (Math.max(...span) - Math.min(...span) <= 3) options.push(x);
  }
  const choice = pickWeighted(options.map(x => ({ x, weight: near ? 2 / (5 + Math.abs(x - near.x)) : 1 })), rand);
  if (!choice) return null;
  const center = choice.x;
  const fromLeft = center + 5 <= leftEnd && (center - 5 < rightEnd || center < W / 2);
  const pasture = fromLeft ? { left: 0, right: leftEnd, entry: 0, direction: 1 } :
    { left: rightEnd, right: W - 1, entry: W - 1, direction: -1 };
  const deposits=[];
  for (let dx = -1; dx <= 1; dx++) {
    const x = center + dx;
    const y = surface(world, x);
    const c = at(world, x, y);
    if (!soil(c)) continue;
    const amount=dx===0?1:.52;
    // Fresh dung sits above this ground at sub-grid scale. Incorporation
    // changes the surface soil sample, not the height of a mineral cell.
    const phosphorus = 33 * amount;
    world.cells[index(x, y)] = {
      ...c, p: c.p + .68 * phosphorus, pDung: (c.pDung ?? 0) + .32 * phosphorus,
      freshDung: (c.freshDung || 0) + amount, dungBatch: world.revision + 1
    };
    deposits.push({x, y, amount, phosphorus});
  }
  return {
    type:'grazing', pasture, deposits, title:'牲畜在地表留下排泄物', period:'一段放牧期',
    description:'粪团逐渐分解，停留点附近的表层留下暗色有机残留和局部磷异常。后来的搬运可改变它们的位置。',
    focus: { x: center, y: surface(world, center) }
  };
}

function ageDung(world, event) {
  for(let i=0;i<world.cells.length;i++) {
    const c=world.cells[i];
    if(!c?.freshDung || (event==='grazing' && c.dungBatch===world.revision+1))continue;
    const fresh=c.freshDung*.42;
    const residual=fresh<.035?0:fresh;
    world.cells[i]={...c,freshDung:residual,dungResidue:(c.dungResidue || 0)+(c.freshDung-residual)*.35};
  }
}

function rootGrowth(world, rand, near) {
  const x0 = soilSurfaceChoice(world, rand, near);
  if (x0 === undefined) return null;
  let x = x0, y = surface(world, x), bend = 0;
  const path = [];
  for (let i = 0, length = 10 + Math.floor(rand() * 13); i < length && soil(at(world, x, y)); i++) {
    world.cells[index(x, y)] = { ...at(world, x, y), root: true };
    path.push({ x, y });
    if (i % 4 === 2) {
      const dir = rand() < 0.5 ? -1 : 1;
      for (let j = 1; j < 4; j++) {
        const xx = x + dir * j, yy = y + Math.floor(j / 2);
        if (!soil(at(world, xx, yy))) break;
        world.cells[index(xx, yy)] = { ...at(world, xx, yy), root: true };
      }
    }
    const drift = (rand() - .5) * 1.3;
    bend = bend * .68 + drift;
    const step = i % 3 === 2 && Math.abs(bend) > .24 ? Math.sign(bend) : 0;
    const nx = x + step;
    if(step)bend*=.22;
    if (soil(at(world, nx, y + 1))) x = nx;
    y++;
  }
  const crown = path[0];
  const plant = {x:crown.x,y:crown.y,species:'grass',size:.84+Math.min(1,path.length/24)*.8,origin:at(world,crown.x,crown.y).origin};
  world.plants=[...(world.plants||[]).filter(p=>p.x!==crown.x),plant];
  return {
    type: 'roots', path, title: '细根穿入旧土层', period: '连续的生长季',
    description: '植物从当时的地表向下扎根。斜穿接触面的细根留下分支状轨迹，路径以外的层理仍可保存。',
    focus: path[Math.floor(path.length / 2)], source: path[0]
  };
}

function burrow(world, rand, near) {
  const x0 = soilSurfaceChoice(world, rand, near);
  if (x0 === undefined) return null;
  let x = x0, y = surface(world, x);
  const dir = rand() < 0.5 ? -1 : 1;
  const path = [];
  for (let i = 0; i < 23; i++) {
    const current = at(world, x, y);
    if (!soil(current)) break;
    path.push({ x, y });
    const xx = x + (i < 3 || i % 4 === 1 ? 0 : dir);
    const yy = y + (i < 8 || xx === x || i % 4 === 0 ? 1 : 0);
    if (!soil(at(world, xx, yy))) break;
    x = xx;
    y = yy;
  }
  if (path.length < 4) return null;
  // Loose parcels from different depths are mixed inside the tunnel only.
  const parcels = path.map(p => ({ ...p, cell: at(world, p.x, p.y) }));
  const transfers = [];
  for (let i = parcels.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [parcels[i], parcels[j]] = [parcels[j], parcels[i]];
  }
  path.forEach((p, i) => {
    const from = parcels[i];
    world.cells[index(p.x, p.y)] = { ...reworked(from.cell), fabric: 'crumb', burrow: true };
    if (p.x !== from.x || p.y !== from.y) transfers.push({ x: from.x, y: from.y, tx: p.x, ty: p.y, material: from.cell.material });
  });
  return {
    type: 'burrow', path, transfers, title: '穴居动物搬动碎屑', period: '土壤动物活动期',
    description: '动物在洞道内掘进、回填和搬运碎团。较浅位置的颗粒进入深处，混合集中在通道范围内。',
    focus: path[Math.floor(path.length / 2)], source: path[0]
  };
}

function collapse(world) {
  const c = world.coffin;
  if (!c || c.collapsed) return null;
  const covered = [];
  for (let x = c.x + 1; x < c.x + c.w - 1; x++) {
    const roof = c.y + (c.offsets?.[x - c.x] ?? 0);
    if (soil(at(world, x, roof - 1)) && at(world, x, roof)?.material === 4 &&
        !at(world, x, roof + 1)) covered.push(x);
  }
  if (covered.length < 3) return null;
  const transfers = [];
  // A covered plank can bow into a real external void only along a span
  // without bearing. A supported floor, or one without load, stays seated.
  const drops = c.floorDrop?.slice() ?? Array(c.w).fill(0);
  const space = Array.from({length: c.w}, (_, i) => {
    const x = c.x + i, floor = bottomBoard(c, i);
    if (!covered.includes(x) || at(world, x, floor)?.material !== 4) return 0;
    let gap = 0;
    while (gap < 2 && floor + gap + 1 < H && !at(world, x, floor + gap + 1)) gap++;
    return gap;
  });
  let bent = false;
  for (let i = 1; i < c.w - 1; i++) {
    if (!space[i - 1] || !space[i] || !space[i + 1]) continue;
    const x = c.x + i, floor = bottomBoard(c, i);
    const dy = space[i - 2] && space[i + 2] ? space[i] : 1;
    // Shift deposits already resting directly on that plank along with it.
    for (let y = floor; y > c.y + (c.offsets?.[i] ?? 0); y--) {
      const parcel = at(world, x, y);
      if (!parcel) break;
      world.cells[index(x, y)] = null;
      world.cells[index(x, y + dy)] = parcel;
      transfers.push({ x, y, tx:x, ty:y + dy, material: parcel.material });
    }
    drops[i] += dy;
    bent = true;
  }
  for (const x of covered) {
    let fall = 0;
    const roof = c.y + (c.offsets?.[x - c.x] ?? 0);
    const floor = roof + c.h - 1 + drops[x - c.x];
    for (let yy = roof + 1; yy < floor && !at(world, x, yy); yy++) fall++;
    for (let yy = roof; yy >= 0; yy--) {
      const parcel = at(world, x, yy);
      if (!parcel) break;
      world.cells[index(x, yy)] = null;
      transfers.push({ x, y: yy, tx: x, ty: yy + fall, material: parcel.material });
      world.cells[index(x, yy + fall)] = soil(parcel)
        ? { ...parcel, deposit: 'settle', batch: world.revision + 1 } : parcel;
    }
  }
  world.coffin = { ...c, collapsed: true, floorDrop: drops };
  return {
    type: 'collapse', transfers, title: '局部棺板失去支撑', period: '埋藏后期',
    description: bent ? '木材支承逐渐减弱，跨在外部空隙上的一段底板局部下弯；有覆土的顶板和上方沉积也发生下移。' : '木棺有空腔，部分顶板上方又有覆土。随支撑减弱，局部顶板与原先在它上方的土一起下移。',
    focus: { x: covered[0], y: c.y + (c.offsets?.[covered[0] - c.x] ?? 0) + c.h - 2 }
  };
}

// All phosphorus stocks use the same relative amount per grid parcel. The
// settings describe ordered teaching scenarios, with no concentration, pH or
// elapsed-time calibration for the named landscapes. See the reference index
// for the burial trials, soil sorption study and intact-column leaching data.
const mineralPhosphorus = c => c.p + (c.pDung ?? 0) + (c.pDissolved ?? 0) + (c.pSorbed ?? 0);

function burialContacts(world) {
  const c = world.coffin;
  const contacts = [];
  const middle = (c.w - 1) / 2;
  const shallowest = Math.min(...Array.from({length: c.w}, (_, i) => bottomBoard(c, i)));
  for (let i = 1; i < c.w - 1; i++) {
    const x = c.x + i, floor = bottomBoard(c, i);
    const base = at(world, x, floor);
    const weight = (1 - .7 * Math.abs(i - middle) / middle) * (1 + .16 * (floor - shallowest));
    if (soil(at(world, x, floor + 1))) {
      // Intact boards restrict exchange to seepage at joints. A genuine
      // underfloor gap receives no soil phosphorus until contact is restored.
      const contact = base?.material === 4
        ? .23 + .13 * (base.weathered ?? 0) + (c.collapsed ? .14 : 0)
        : .86;
      contacts.push({ i: index(x, floor + 1), weight: weight * contact });
    }
    if (c.collapsed || c.brokenLid) {
      for (let y = floor; y >= Math.max(floor - 2, c.y + (c.offsets?.[i] ?? 0) + 1); y--) {
        if (!soil(at(world, x, y))) continue;
        contacts.push({ i: index(x, y), weight: weight * .16 });
        break;
      }
    }
  }
  return contacts;
}

function releaseBurialPhosphorus(world, time, wetness, collapses) {
  const before = world.phosphorus.burial;
  if (!before) return { burial: null, released: 0, boneDissolved: 0, softReleased: 0 };
  const { boneRate } = sites[world.siteId].chemistry;
  const age = before.age + time;
  const softReleased = before.soft * (1 - Math.exp(-1.2 * time * (.45 + wetness)));
  const organic = before.organic + softReleased;
  const mineralized = organic * (1 - Math.exp(-1.05 * time * (.25 + wetness)));
  // Wet recharge and acidity promote dissolution of bioapatite. Bone
  // releases more slowly, including after most soft tissue has decomposed.
  const boneDissolved = before.bone * (1 - Math.exp(-boneRate * time * wetness *
    clamp(age - .55, 0, 1)));
  const solution = before.solution + mineralized + boneDissolved;
  const contacts = wetness || collapses ? burialContacts(world) : [];
  const exchange = (.65 * wetness * time + (collapses ? .38 : 0)) / (world.coffin.w - 2);
  const contactWeight = contacts.reduce((total, q) => total + q.weight, 0);
  const released = solution * Math.min(1, exchange * contactWeight);
  for (const q of contacts) {
    const c = world.cells[q.i];
    world.cells[q.i] = { ...c, pDissolved: (c.pDissolved ?? 0) + released * q.weight / contactWeight };
  }
  return {
    burial: { age, soft: before.soft - softReleased, organic: organic - mineralized,
      bone: before.bone - boneDissolved, solution: solution - released },
    released, softReleased, boneDissolved
  };
}

function transportPhosphorus(world, passes) {
  const chemistry = sites[world.siteId].chemistry;
  const flux = new Float64Array(W * H);
  let leached = 0;
  for (let step = 0; step < passes; step++) {
    flux.fill(0);
    for (let i = 0; i < world.cells.length; i++) {
      const c = world.cells[i];
      if (!soil(c) || !c.pDissolved) continue;
      const x = i % W, y = Math.floor(i / W);
      const texture = [1.18, 1, .79][grainClass(world, c)];
      const sorbed = Math.min(c.pDissolved * chemistry.sorption * texture,
        Math.max(0, chemistry.capacity * texture - (c.pSorbed ?? 0)));
      const mobile = c.pDissolved - sorbed;
      const movement = Math.min(1 / texture, .96 / (chemistry.percolation + chemistry.lateral));
      const down = mobile * chemistry.percolation * movement;
      const side = mobile * chemistry.lateral * movement / 2;
      let rest = mobile;
      if (y === H - 1) { leached += down; rest -= down; }
      else if (soil(world.cells[i + W])) { flux[i + W] += down; rest -= down; }
      for (const dir of [-1, 1]) {
        if (x + dir < 0 || x + dir >= W || !soil(world.cells[i + dir])) continue;
        flux[i + dir] += side;
        rest -= side;
      }
      world.cells[i] = { ...c, pDissolved: rest, pSorbed: (c.pSorbed ?? 0) + sorbed };
    }
    // Incoming water cannot traverse more than one shared soil face per step.
    for (let i = 0; i < flux.length; i++) {
      if (!flux[i]) continue;
      const c = world.cells[i];
      world.cells[i] = { ...c, pDissolved: (c.pDissolved ?? 0) + flux[i] };
    }
  }
  return leached;
}

function advancePhosphorus(world, event) {
  const wetSeasons = event.type === 'rain' && event.climate;
  const wetness = wetSeasons ? 1 : event.type === 'rain' || event.type === 'overbank' ? .65 : 0;
  const collapses = event.type === 'collapse';
  const time = wetSeasons ? 1.65 : wetness ? .65 : collapses ? .48 : .19;
  const old = world.phosphorus;
  const source = releaseBurialPhosphorus(world, time, wetness, collapses);
  if (wetness) {
    for (let i = 0; i < world.cells.length; i++) {
      const c = world.cells[i];
      if (!c?.pDung) continue;
      const mineralized = c.pDung * (1 - Math.exp(-.8 * wetness * time));
      world.cells[i] = { ...c, pDung: c.pDung - mineralized, pDissolved: (c.pDissolved ?? 0) + mineralized };
    }
  }
  const dungInput = event.deposits?.reduce((sum, d) => sum + d.phosphorus, 0) ?? 0;
  const sedimentInput = event.type === 'overbank' ? event.transfers.reduce(
    (sum, t) => sum + at(world, t.tx, t.ty).p, 0) : 0;
  const leached = wetness ? transportPhosphorus(world, wetSeasons ? 8 : 3) : 0;
  world.phosphorus = {
    ...old, burial: source.burial, dungInput: old.dungInput + dungInput,
    sedimentInput: old.sedimentInput + sedimentInput, leached: old.leached + leached
  };
  if (collapses && source.released > .2) {
    event.description += '板片和贴近它的沉积物重新接触，先前积在里面的含磷水分可沿这些接触处进入土中。';
  } else if (wetness && source.released > .2) {
    event.description += source.boneDissolved > source.softReleased ?
      '潮湿条件下，残留的含磷矿物仍缓慢溶出。渗水经过邻近土体时，一部分磷被矿质颗粒截留。' :
      '易分解的有机残留先释放含磷物质，随后随渗水进入近旁土体。一部分留在颗粒上，其余继续下渗。';
  }
  if (source.released > .2 || leached > .2) {
    return { released: source.released, boneDissolved: source.boneDissolved, softReleased: source.softReleased, leached };
  }
  return null;
}

export function evolve(input, options = {}) {
  const active = snapshot(input);
  if (settleUnsupported(active).length) active.revision++;
  active.phosphorus ??= {
    initial: active.cells.reduce((sum, c) => sum + (soil(c) ? mineralPhosphorus(c) : 0), 0),
    dungInput: 0, sedimentInput: 0, leached: 0,
    burial: active.coffin ? { age: 0, soft: 300, bone: 850, organic: 0, solution: 0 } : null
  };
  const eventSalt = options.eventSeed == null ? 0 : Math.imul(seedNumber(options.eventSeed) ^ 0x9e3779b9, 0x45d9f3b);
  const rand = generator(active.seed ^ eventSalt ^ Math.imul(active.revision + 1, 0x45d9f3b) ^
    (active.lastAction ? index(active.lastAction.x, active.lastAction.y) : 0));
  const focus = active.lastAction || { x: Math.floor(W / 2), y: surface(active, Math.floor(W / 2)) };
  const frames = [{
    world: snapshot(active), type: 'seal', title: '现场封存', period: '起始剖面',
    description: '从你留下的地表开始。时间按形成过程压缩，每幕可以代表多个季节。', focus
  }];
  let near = focus;
  function record(event) {
    if (!event) return;
    ageDung(active,event.type);
    const phosphorus = advancePhosphorus(active, event);
    if (active.plants) active.plants=active.plants.flatMap(plant=>{
      const y=surface(active,plant.x), parcel=at(active,plant.x,y);
      return parcel?.origin===plant.origin && parcel.root ? [{...plant,y}] : [];
    });
    active.revision++;
    frames.push({ ...event, ...(phosphorus ? { phosphorus } : {}), world: snapshot(active) });
    near = event.focus;
  }
  const processes = { grazing, slump, rain, burrow, roots:rootGrowth, collapse, stabilize,
    weathering:exposedTimber, wetSeasons, wind:dryWind, overbank };
  if (Array.isArray(options.processes)) {
    for (const process of options.processes) {
      if (!Object.hasOwn(processes, process)) throw new RangeError('无法演化未知过程 ' + process);
      record(processes[process](active, rand, near));
    }
  } else {
    // These draws vary the teaching scenario; they are not historical
    // frequencies. Processes can recur and can overprint earlier traces.
    const rounds = Math.floor(Math.sqrt(rand()) * 6.65);
    for (let i = 0; i < rounds; i++) {
      const choices = ['rain', 'grazing', 'roots', 'burrow'];
      if (active.coffin && !active.coffin.collapsed) choices.push('collapse');
      if (active.initialSurface.some((_, x) => x > 0 && Math.abs(surface(active, x) - surface(active, x - 1)) >= 4))
        choices.push('slump');
      const process = choices[Math.floor(rand() * choices.length)];
      record(processes[process](active, rand, near));
    }
    record(stabilize(active));
    // The selected setting has prolonged humid exposure. The amount and
    // placement of sediment depend on terrain; no event count denotes years.
    for (let period=0; period<2; period++) {
      if (period===0 || rand()<.5) {
        record(exposedTimber(active));
        record(wetSeasons(active,rand));
      } else {
        record(wetSeasons(active,rand));
        record(exposedTimber(active));
      }
      if (period===0 && rand()<.48) record(dryWind(active,rand));
      if (options.boundary==='river' && active.inundable) {
        // Hydrology uses its own stream so it does not also change the
        // sampled history of biological and atmospheric processes.
        const flood=generator(active.seed ^ eventSalt ^ Math.imul(period+3,0x27d4eb2d));
        if(flood()<(period===0?.82:.65))record(overbank(active,flood));
      }
      if (period===0 && rand()<.52) {
        const growth=rand()<.65 ? rootGrowth : burrow;
        record(growth(active,rand,near));
      }
    }
    record(stabilize(active));
  }
  const final = snapshot(active);
  frames.push({
    world: final, type: 'survey', title: '考古剖面形成', period: '考古调查时',
    description: '现场停在你取样时的状态。有些作用留下清楚的交界，有些只能从多项观察中提出解释。', focus: near
  });
  return { frames, final };
}

function neighbourhood(world, x, y, radiusX, radiusY) {
  const samples = [];
  for (let yy = y - radiusY; yy <= y + radiusY; yy++)
    for (let xx = x - radiusX; xx <= x + radiusX; xx++)
      if (soil(at(world, xx, yy))) samples.push(at(world, xx, yy));
  return samples;
}

// A lamina becomes visible through geometry. Three connected columns must
// contain a thin sedimentary band resting on a substrate. Reworked fragments
// in a tunnel can retain their mineral composition while losing this fabric.
function thinBand(world, x, y) {
  const parcel=at(world,x,y);
  if(!soil(parcel) || grainClass(world,parcel)>=2)return false;
  const grain=grainClass(world,parcel);
  const settled = (xx, yy) => {
    const cell = at(world, xx, yy);
    return soil(cell) && !cell.burrow && cell.fabric==='settled' && grainClass(world,cell)===grain;
  };
  if (!settled(x, y)) return false;
  const above = settled(x, y - 1), below = settled(x, y + 1);
  if ((above && below) || (above && settled(x, y - 2)) || (below && settled(x, y + 2))) return false;
  const substrate=at(world,x,y+(below?2:1));
  return soil(substrate) && grainClass(world,substrate)!==grain;
}

export function isLaminaCell(world, x, y) {
  if (!Number.isInteger(x) || !Number.isInteger(y) || !thinBand(world, x, y)) return false;
  const grain=grainClass(world,at(world,x,y));
  function span(dir) {
    let frontier = [y], reach = 0;
    for (let step = 1; step <= 2; step++) {
      const next = new Set();
      for (const last of frontier) {
        for (let yy = last - 1; yy <= last + 1; yy++)
          if (thinBand(world,x+dir*step,yy) && grainClass(world,at(world,x+dir*step,yy))===grain)next.add(yy);
      }
      if (!next.size) break;
      reach++;
      frontier = [...next];
    }
    return reach;
  }
  return 1 + span(-1) + span(1) >= 3;
}

function sampleGeometry(world, x, y, rx, ry) {
  const borders = new Set();
  let laminated = false, mixed = false;
  // Event numbers and sample provenance never enter the visible signature.
  const signature = c => c.material * 3 + (c.fabric === 'clod' ? 1 : c.fabric === 'crumb' ? 2 : 0);
  for (let yy = y - ry; yy <= y + ry; yy++) {
    for (let xx = x - rx; xx <= x + rx; xx++) {
      const c = at(world, xx, yy);
      if (!soil(c)) continue;
      if (!laminated && isLaminaCell(world, xx, yy)) laminated = true;
      for (const [dx, dy] of [[1, 0], [0, 1]]) {
        if (xx + dx > x + rx || yy + dy > y + ry) continue;
        const next = at(world, xx + dx, yy + dy);
        if (!soil(next)) continue;
        const a = signature(c), b = signature(next);
        if (a === b) continue;
        const pair = Math.min(a, b) + '.' + Math.max(a, b);
        borders.add([xx, yy, dx, pair].join('/'));
        if (c.material !== next.material && (c.burrow || next.burrow ||
            (c.fabric === 'clod' && next.fabric === 'clod'))) mixed = true;
      }
    }
  }
  // Trace the same visible contrast across adjacent rows or columns. A single
  // isolated contrast offers less evidence than a continuous contact.
  for (const edge of borders) {
    const [xx, yy, d, pair] = edge.split('/');
    const dx = Number(d);
    for (let shift = -1; shift <= 1; shift++) {
      const adjacent = dx ? [Number(xx) + shift, Number(yy) + 1] : [Number(xx) + 1, Number(yy) + shift];
      if (borders.has([...adjacent, dx, pair].join('/'))) return { laminated, mixed, contacts: true };
    }
  }
  return { laminated, mixed, contacts: laminated };
}

export function inspect(world, rawX, rawY, tool = 'profile') {
  const x = Math.floor(rawX), y = Math.floor(rawY);
  const c = at(world, x, y);
  if(!c) {
    const coffin=world.coffin, col=coffin?x-coffin.x:-1;
    const floor=col>=0 && col<coffin.w?bottomBoard(coffin,col):null;
    const under=floor!=null && y>floor && at(world,x,floor)?.material===4;
    const outside=under&&openAir(world)[index(x,y)];
    return {valid:false,title:under?'棺底外侧空隙':'取样点为空隙',value:'无土样',facets:[],
      text:under?(outside?'空隙与剖面外露的开口相连。':'剖面内看不到与地表连通的开口。'):'此处没有可提取的土体。',
      detail:'可观察空隙边缘的土体与木板接触面。'};
  }
  if (c.material === 4) return {
    valid: tool !== 'phosphorus', title: '木质材料', value: tool === 'phosphorus' ? '无土样' : '木质结构', facets: ['wood'],
    text: c.fragment ? '木质板片已变形或断开，与邻近残片的夹角或高程发生变化。' : c.weathered ? '局部保留木质，板面可见风化纹理。可沿剖面比较被覆盖和暴露部分。' : '局部保留长条状木质材料，可沿剖面追踪它的形状。', detail: '请取木板邻近土样，结合空间关系判读。'
  };
  if (tool === 'phosphorus') {
    // A thin horizontal sampling window reduces mixing across layer contacts.
    const sample = neighbourhood(world, x, y, 1, 0);
    const score = Math.max(0, Math.round(sample.reduce(
      (sum, v) => sum + mineralPhosphorus(v) - .5 * (v.pDung ?? 0), 0) / sample.length));
    const residue = sample.some(v => v.freshDung >= .035 || v.dungResidue >= .05 || v.organic || v.woodFragments);
    return {
      valid: true, title: '土样磷指标', value: String(score), score, material: c.material,
      facets: ['phosphorus'],
      text: residue ? '含暗色有机残留（横向 3 格均值）。' : '横向 3 格窄带均值。',
      detail: residue ? '表层有机残留可致局部高磷，须与背景对照。' : '对照坑外同层背景，并沿棺底上下追踪梯度。'
    };
  }
  const micro = tool === 'section';
  const sample = neighbourhood(world, x, y, micro ? 2 : 3, micro ? 2 : 1);
  const has = (key) => sample.some(v => v[key]);
  const hasClod = micro && sample.some(v => v.fabric === 'clod');
  const hasCrumb = micro && sample.some(v => v.fabric === 'crumb');
  const hasSettled = micro && sample.some(v => v.fabric === 'settled');
  const facets = [];
  const { laminated, mixed, contacts } = sampleGeometry(world, x, y, micro ? 2 : 3, micro ? 2 : 1);
  if (contacts) facets.push('contact');
  if (mixed) facets.push('mix');
  if (laminated) facets.push('lamina');
  if (has('root')) facets.push('root');
  if (has('burrow')) facets.push('channel');
  const organic=sample.some(v=>v.organic || v.freshDung>=.035 || v.dungResidue>=.05);
  if (organic) facets.push('organic');
  if (hasClod) facets.push('clod');
  if (hasCrumb) facets.push('crumb');
  if (hasSettled && !laminated) facets.push('settled');
  if (!facets.length) facets.push('background');
  const name = world.materialNames[c.material];
  const evidence = [];
  if (has('root')) evidence.push(micro ? '细长孔道有局部分叉，可见根形残迹。' : '有细根状痕迹穿过这片土。');
  if (has('burrow')) evidence.push(micro ? '一条通道切过邻近基质，内有松散碎团。' : '局部有管状边界，邻区的结构仍可辨。');
  if (has('woodFragments')) evidence.push(micro ? '基质中夹有离散的木质碎屑，可与附近保存的木片对照。' : '附近散见深色有机碎屑。');
  else if (organic) evidence.push('局部夹有深色有机残留。');
  if (laminated) evidence.push(micro ? '细颗粒连续成带，与下方土体粒度有别。' : '这里可追踪到一条较细的沉积带。');
  if (mixed) evidence.push('可见不同颜色的土团并置。');
  else if (contacts) evidence.push('样区跨过一道可辨的接触界面。');
  if (hasClod) evidence.push('基质呈多边形土团拼合，团间可见细缝。');
  if (hasCrumb && !has('burrow')) evidence.push('局部呈松散团粒状，团间孔隙较发育。');
  if (hasSettled && !laminated) evidence.push('细粒呈近水平微层排列。');
  if (!evidence.length) evidence.push(micro ? '样块内基质较均一，未见明显通道或异色碎团。' : '观察窗口内色泽较均一，暂未见清楚的层界。');
  return {
    valid: true, title: micro ? '定向薄片观察' : '剖面观察', value: name, facets,
    text: evidence.join(''), detail: micro ? '保持上下定向，比对孔隙、土团与微层（示意）。' : '沿水平追踪层界，对照坑内外同层土体。'
  };
}
