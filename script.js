/* Bendy track with improved car placement + hypercar drawing
 - Finds a gentle start section so the car doesn't start sideways
 - Aligns the car angle with the track tangent at that gentle section
 - Draws a stylized hypercar (vector) instead of a simple rectangle
*/

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
let W = 0, H = 0;
function resize(){ W = canvas.width = window.innerWidth; H = canvas.height = window.innerHeight; }
window.addEventListener('resize', resize); resize();

// --- Bendy closed-loop track generation ---
function generateBendyTrack(points = 900, baseRadius = 900) {
  const pts = [];
  const freqTerms = [1, 2.3, 5.7, 9.1];
  const ampTerms = [0, 0.22, 0.075, 0.03];
  const phase = freqTerms.map(() => Math.random() * Math.PI * 2);

  for (let i = 0; i < points; i++) {
    const t = i / points;
    const angle = t * Math.PI * 2;
    let r = baseRadius;
    for (let k = 0; k < freqTerms.length; k++){
      r += Math.sin(angle * freqTerms[k] + phase[k]) * (baseRadius * ampTerms[k]);
    }
    r += (Math.sin(i * 0.7 + phase[0]) * 6) + (Math.cos(i * 1.3 + phase[1]) * 4);
    const x = Math.cos(angle) * r;
    const y = Math.sin(angle) * r;
    pts.push({x, y});
  }

  // smooth
  const smooth = pts.map((p, i) => {
    const window = 4;
    let sx = 0, sy = 0, cnt = 0;
    for (let k = -window; k <= window; k++){
      const idx = (i + k + points) % points;
      sx += pts[idx].x; sy += pts[idx].y; cnt++;
    }
    return { x: sx / cnt, y: sy / cnt };
  });

  return smooth;
}

const track = generateBendyTrack(900, Math.min(1000, Math.max(600, window.innerWidth*0.6)));
const ROAD_HALF = 180;

function buildRoadMesh(pts) {
  const left = [], right = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    left.push({ x: a.x + nx * ROAD_HALF, y: a.y + ny * ROAD_HALF });
    right.push({ x: a.x - nx * ROAD_HALF, y: a.y - ny * ROAD_HALF });
  }
  return { left, right };
}

let mesh = buildRoadMesh(track);

function nearestCenterlineSample(px, py) {
  let best = { i: 0, d2: Infinity };
  for (let i = 0; i < track.length; i++) {
    const dx = px - track[i].x;
    const dy = py - track[i].y;
    const d2 = dx * dx + dy * dy;
    if (d2 < best.d2) best = { i, d2 };
  }
  return best;
}

// compute tangent heading at index i
function headingAt(i) {
  const a = track[i];
  const b = track[(i + 1) % track.length];
  return Math.atan2(b.y - a.y, b.x - a.x);
}

// normalize angle to -PI..PI
function normalizeAngle(a){
  while (a > Math.PI) a -= Math.PI*2;
  while (a < -Math.PI) a += Math.PI*2;
  return a;
}

// find index of a gentle section (low curvature)
function findGentleSection() {
  let bestI = 0; let bestVal = Infinity;
  for (let i = 0; i < track.length; i++){
    const h0 = headingAt((i - 2 + track.length) % track.length);
    const h1 = headingAt(i);
    const h2 = headingAt((i + 2) % track.length);
    const curv = Math.abs(normalizeAngle(h2 - h1)) + Math.abs(normalizeAngle(h1 - h0));
    if (curv < bestVal){ bestVal = curv; bestI = i; }
  }
  return bestI;
}

// --- Car ---
const car = {
  x: 0,
  y: 0,
  angle: 0,
  speed: 0,
  maxSpeed: 6,
  accel: 0.14,
  brake: 0.28,
  friction: 0.987,
  turnRate: 0.045,
  width: 36,
  height: 78
};

const keys = {};
window.addEventListener('keydown', e => { keys[e.key.toLowerCase()] = true; if (e.key.toLowerCase() === 'r') reset(); });
window.addEventListener('keyup', e => { keys[e.key.toLowerCase()] = false; });

function placeCarAtStart(){
  const idx = findGentleSection();
  // put car slightly offset toward center of road (so it's not on kerb)
  const h = headingAt(idx);
  // normal pointing outward
  const nx = -Math.sin(h); const ny = Math.cos(h);
  const px = track[idx].x - nx * 0; // center
  const py = track[idx].y - ny * 0;
  // back the car a little along the tangent so it's not clipping into geometry
  const backDist = car.height * 0.6;
  car.x = px - Math.cos(h) * backDist;
  car.y = py - Math.sin(h) * backDist;
  car.angle = h;
  car.speed = 0;
}
placeCarAtStart();

function reset(){ placeCarAtStart(); }

// world->screen (camera centered on car)
function worldToScreen(wx, wy, cam) {
  return { x: W/2 + (wx - cam.x), y: H/2 + (wy - cam.y) };
}

// --- Update physics ---
function update() {
  if (keys['arrowup'] || keys['w']) car.speed += car.accel;
  else car.speed *= car.friction;
  if (keys['arrowdown'] || keys['s']) car.speed -= car.brake;
  car.speed = Math.max(-3, Math.min(car.maxSpeed, car.speed));

  const steer = (keys['arrowleft']||keys['a'] ? -1 : 0) + (keys['arrowright']||keys['d'] ? 1 : 0);
  const steerSign = car.speed >= 0 ? 1 : -1;
  const speedFactor = Math.min(1, Math.abs(car.speed) / car.maxSpeed);
  car.angle += steer * steerSign * car.turnRate * (0.3 + 0.7 * speedFactor);

  car.x += Math.cos(car.angle) * car.speed;
  car.y += Math.sin(car.angle) * car.speed;

  const nearest = nearestCenterlineSample(car.x, car.y);
  const center = track[nearest.i];
  const lateral = Math.hypot(car.x - center.x, car.y - center.y);
  if (lateral > ROAD_HALF - 12) car.speed *= 0.90; // off-road drag
}

// draw a stylized hypercar centered at 0,0 facing +X (we'll rotate/translate externally)
function drawHypercar(ctx, w, h) {
  // proportions: w = half-width? here w is car.width, h is car.height
  const hw = w / 2; const hh = h / 2;
  // body path (sleek low profile)
  ctx.beginPath();
  ctx.moveTo(-hw + 6, hh - 8);
  ctx.quadraticCurveTo(0, hh + 6, hw - 6, hh - 8); // rear curve
  ctx.lineTo(hw - 6, -hh + 18);
  ctx.quadraticCurveTo(hw * 0.6, -hh + 2, 0, -hh + 2);
  ctx.quadraticCurveTo(-hw * 0.6, -hh + 2, -hw + 6, -hh + 18);
  ctx.closePath();

  // body fill with gradient
  const g = ctx.createLinearGradient(-hw, -hh, hw, hh);
  g.addColorStop(0, '#0b2540'); g.addColorStop(0.5, '#1976d2'); g.addColorStop(1, '#0b2540');
  ctx.fillStyle = g;
  ctx.fill();

  // windows (cockpit)
  ctx.beginPath();
  ctx.moveTo(-hw + 10, -hh + 18);
  ctx.quadraticCurveTo(0, -hh + 2, hw - 10, -hh + 18);
  ctx.lineTo(hw - 16, -hh + 30);
  ctx.quadraticCurveTo(0, -hh + 8, -hw + 16, -hh + 30);
  ctx.closePath();
  ctx.fillStyle = 'rgba(160,200,240,0.9)'; ctx.fill();

  // headlights (front)
  ctx.fillStyle = 'rgba(255,230,140,0.95)';
  ctx.beginPath(); ctx.ellipse(hw - 12, -hh + 28, 4, 2.5, 0, 0, Math.PI*2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(hw - 24, -hh + 28, 4, 2.5, 0, 0, Math.PI*2); ctx.fill();

  // rear wing
  ctx.fillStyle = '#111';
  ctx.fillRect(-hw + 6, hh - 20, w - 12, 6);
  // wheels (simple top view)
  ctx.fillStyle = '#111';
  ctx.fillRect(-hw - 8, -hh + 8, 6, 18); // front-left
  ctx.fillRect(hw + 2, -hh + 8, 6, 18); // front-right
  ctx.fillRect(-hw - 8, hh - 26, 6, 18); // rear-left
  ctx.fillRect(hw + 2, hh - 26, 6, 18); // rear-right

  // brake lights
  ctx.fillStyle = 'rgba(220,40,40,0.95)';
  ctx.fillRect(-12, hh - 14, 8, 6);
  ctx.fillRect(4, hh - 14, 8, 6);
}

// --- Draw ---
function draw() {
  const cam = { x: car.x, y: car.y };

  // background
  ctx.fillStyle = '#4caf50'; ctx.fillRect(0,0,W,H);

  // road polygon
  ctx.save();
  ctx.beginPath();
  for (let i = 0; i < mesh.left.length; i++){
    const p = worldToScreen(mesh.left[i].x, mesh.left[i].y, cam);
    if (i===0) ctx.moveTo(p.x,p.y); else ctx.lineTo(p.x,p.y);
  }
  for (let i = mesh.right.length-1; i>=0; i--){
    const p = worldToScreen(mesh.right[i].x, mesh.right[i].y, cam);
    ctx.lineTo(p.x,p.y);
  }
  ctx.closePath(); ctx.fillStyle = '#2e2e2e'; ctx.fill();

  // kerbs
  const kerbWidth = 12;
  for (let side of ['left','right']){
    for (let i = 0; i < track.length; i += 6){
      const p = track[i];
      const b = track[(i+1)%track.length];
      const dx = b.x - p.x, dy = b.y - p.y; const len = Math.hypot(dx,dy)||1;
      const nx = -dy/len, ny = dx/len;
      const baseX = side==='left' ? p.x + nx*ROAD_HALF : p.x - nx*ROAD_HALF;
      const baseY = side==='left' ? p.y + ny*ROAD_HALF : p.y - ny*ROAD_HALF;
      const outX = side==='left' ? baseX + nx*kerbWidth : baseX - nx*kerbWidth;
      const outY = side==='left' ? baseY + ny*kerbWidth : baseY - ny*kerbWidth;
      const s1 = worldToScreen(baseX, baseY, cam), s2 = worldToScreen(outX, outY, cam);
      ctx.beginPath(); ctx.moveTo(s1.x-1,s1.y-1); ctx.lineTo(s2.x-1,s2.y-1); ctx.lineTo(s2.x+1,s2.y+1); ctx.lineTo(s1.x+1,s1.y+1); ctx.closePath();
      ctx.fillStyle = (Math.floor(i/6)%2===0)?'#e53935':'#ffffff'; ctx.fill();
    }
  }

  // center dashed
  ctx.strokeStyle = '#cccccc'; ctx.lineWidth = 2; ctx.setLineDash([16,16]);
  ctx.beginPath();
  for (let i = 0; i < track.length; i++){
    const p = worldToScreen(track[i].x, track[i].y, cam);
    if (i===0) ctx.moveTo(p.x,p.y); else ctx.lineTo(p.x,p.y);
  }
  ctx.closePath(); ctx.stroke(); ctx.setLineDash([]);
  ctx.restore();

  // draw car (centered on screen)
  const screen = worldToScreen(car.x, car.y, cam);
  ctx.save(); ctx.translate(screen.x, screen.y); ctx.rotate(car.angle);
  // shadow
  ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.beginPath(); ctx.ellipse(6, car.height*0.3, car.width*0.6, car.height*0.25, 0,0,Math.PI*2); ctx.fill();
  // hypercar
  drawHypercar(ctx, car.width, car.height);
  ctx.restore();

  // HUD
  const speedKmh = Math.round(car.speed * 40);
  document.getElementById('speed').textContent = 'Speed: ' + speedKmh + ' km/h';
}

function worldToScreen(wx, wy, cam) { return { x: W/2 + (wx - cam.x), y: H/2 + (wy - cam.y) }; }
function roundRect(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); ctx.fill(); }

function loop(){ update(); draw(); requestAnimationFrame(loop); }
loop();
