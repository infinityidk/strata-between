// Positions describe a rigid 12-by-5 cross section at different inclinations.
// Integer stair steps are the rasterisation of one straight board.
const LENGTH = 12;
const HEIGHT = 5;
const angles = Array.from({ length: 17 }, (_, n) => {
  const rise = n - 8;
  return Array.from({ length: LENGTH }, (_, i) =>
    Math.round(rise * i / (LENGTH - 1)) - Math.min(0, rise));
});
const terrains = new WeakMap();

function flood(width, height, start, ceiling, passable) {
  const seen = new Uint8Array(width * height);
  const queue = new Int32Array(seen.length);
  let write = 0;
  function visit(i) {
    if (seen[i] || !passable(i)) return;
    seen[i] = 1;
    queue[write++] = i;
  }
  for (const i of start) visit(i);
  for (let j = 0; j < write; j++) {
    const i = queue[j], x = i % width;
    if (x > 0) visit(i - 1);
    if (x + 1 < width) visit(i + 1);
    if (i >= (ceiling + 1) * width) visit(i - width);
    if (i + width < seen.length) visit(i + width);
  }
  return seen;
}

function geometry(world) {
  const existing = terrains.get(world);
  if (existing?.revision === world.revision) return existing;
  const width = world.initialSurface.length, height = world.cells.length / width;
  const sky = Array.from({length: width}, (_, x) => x);
  const air = flood(width, height, sky, 0, i => !world.cells[i]);
  const clearBelow = new Uint16Array(air.length);
  const floorContacts = [];
  for (let i = air.length - 1; i >= 0; i--) {
    if (!air[i]) continue;
    clearBelow[i] = 1 + (clearBelow[i + width] || 0);
    if (world.cells[i + width]) floorContacts.push(i + width);
  }

  // A stable placement has ground under both sides of the centre of mass.
  // Enumerating actual left-side contacts finds floors beneath overhangs too.
  const fits = [], visited = new Set();
  for (const contact of floorContacts) {
    const sx = contact % width, sy = Math.floor(contact / width);
    for (let i = 0; i < LENGTH / 2; i++) {
      const x = sx - i;
      if (x < 0 || x + LENGTH > width) continue;
      for (let a = 0; a < angles.length; a++) {
        const offsets = angles[a];
        const y = sy - HEIGHT - offsets[i];
        if (y < 0) continue;
        const key = (y * width + x) * angles.length + a;
        if (visited.has(key)) continue;
        visited.add(key);
        let supportCount = 0, leftmost = LENGTH, rightmost = -1;
        let totalGap = 0, largestGap = 0, closeBearing = 0, insideCut = 0;
        let clear = true;
        for (let col = 0; col < LENGTH; col++) {
          const top = (y + offsets[col]) * width + x + col;
          if (!(clearBelow[top] >= HEIGHT)) { clear = false; break; }
          const below = top + HEIGHT * width;
          const gap = clearBelow[below] || 0;
          if (gap <= 1) closeBearing++;
          if (y + offsets[col] + HEIGHT >= world.initialSurface[x + col] + 2) insideCut++;
          totalGap += gap;
          largestGap = Math.max(largestGap, gap);
          if (world.cells[below]) {
            supportCount++;
            leftmost = Math.min(leftmost, col);
            rightmost = col;
          }
        }
        if (clear && insideCut >= LENGTH / 2 && leftmost < LENGTH / 2 && rightmost >= LENGTH / 2 &&
            closeBearing >= 5 && largestGap <= HEIGHT && totalGap <= LENGTH * 2) {
          fits.push({ x, y, offsets, supportCount, totalGap, largestGap,
            tilt: Math.abs(offsets.at(-1) - offsets[0]) });
        }
      }
    }
  }
  const result = { revision: world.revision, width, height, air, clearBelow, fits, picks: new Map() };
  terrains.set(world, result);
  return result;
}

function airAtPointer(world, g, x, y) {
  const {width, height, air} = g;
  const clicked = y * width + x;
  if (air[clicked]) {
    // Accept a click in the open pit. A click high up in the distant sky has
    // no local landing site, even if there is a pit somewhere below it.
    const floor = y + g.clearBelow[clicked];
    return y + 4 < Math.min(world.initialSurface[x], floor) ? -1 : clicked;
  }
  if (!world.cells[clicked]) return -1; // Enclosed, unexcavated cavity.
  // A click on a wall or floor may fall one or two pixels inside the soil.
  let nearest = -1, distance = Infinity;
  for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
    const xx = x + dx, yy = y + dy;
    if (xx < 0 || xx >= width || yy < 0 || yy >= height) continue;
    const i = yy * width + xx, cost = dx * dx + dy * dy;
    if (cost <= 4 && cost < distance && air[i]) { nearest = i; distance = cost; }
  }
  return nearest;
}

/** Find a supported, collision-free seat reachable within the selected pit. */
export function locateCoffin(world, rawX, rawY, closeFit=false) {
  if (world.coffin || !Number.isFinite(rawX) || !Number.isFinite(rawY)) return null;
  const x = Math.floor(rawX), y = Math.floor(rawY);
  const w = world.initialSurface.length, h = world.cells.length / w;
  if (x < 0 || x >= w || y < 0 || y >= h) return null;
  const g = geometry(world), key = (y * w + x) * 2 + Number(closeFit);
  if (g.picks.has(key)) return g.picks.get(key);
  const start = airAtPointer(world, g, x, y);
  if (start < 0) { g.picks.set(key, null); return null; }

  const sx = start % w, sy = Math.floor(start / w);
  const belowOriginalSurface = sy >= world.initialSurface[sx];
  const ceiling = Math.max(0, sy - HEIGHT * 2, belowOriginalSurface ? world.initialSurface[sx] : 0);
  const basin = flood(w, h, [start], ceiling, i => g.air[i]);
  const floorY = sy + g.clearBelow[start];
  if (floorY < world.initialSurface[sx] + 2) { g.picks.set(key, null); return null; }
  let best = null, bestScore = Infinity;
  for (const fit of g.fits) {
    if (closeFit && (fit.supportCount < 3 || fit.largestGap > 3 || fit.totalGap > LENGTH)) continue;
    const c = LENGTH >> 1;
    const cx = fit.x + c, bottom = fit.y + fit.offsets[c] + HEIGHT;
    if (!basin[(bottom - 1) * w + cx]) continue;
    // Preserve the selected opening when shallow pits communicate via the sky.
    // Inside a pit, the basin boundary itself limits the search. Above ground,
    // limit snapping so a narrow opening cannot place a coffin far away.
    if (!belowOriginalSurface && Math.abs(cx - sx) > LENGTH) continue;
    if (belowOriginalSurface && bottom <= world.initialSurface[cx]) continue;
    const column = Math.min(LENGTH - 1, Math.max(0, sx - fit.x));
    const aimedBottom = fit.y + fit.offsets[column] + HEIGHT;
    const score = Math.abs(cx - sx) * 0.9 + Math.abs(aimedBottom - floorY) * 0.5 +
      fit.tilt * 0.1 - fit.supportCount * (closeFit?.5:.15) +
      fit.totalGap / LENGTH + fit.largestGap * (closeFit?1.25:.45);
    if (score < bestScore) { bestScore = score; best = fit; }
  }
  const pose = best && { x: best.x, y: best.y, w: LENGTH, h: HEIGHT,
    offsets: best.offsets.slice(), collapsed: false };
  if (pose && closeFit) pose.closeFit = true;
  g.picks.set(key, pose);
  return pose;
}
