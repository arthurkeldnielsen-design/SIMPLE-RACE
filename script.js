/* Simple 2D top-down racer
 - Orthographic (no perspective)
 - Car is a rotating rectangle with simple forward/back acceleration and steering
 - Track is a closed polyline with road polygon and kerbs
 - Camera follows the car
 Controls: ArrowUp/ArrowDown accelerate/brake, ArrowLeft/ArrowRight steer, R to reset
*/

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
let W = 0, H = 0;
function resize(){ W = canvas.width = window.innerWidth; H = canvas.height = window.innerHeight; }
window.addEventListener('resize', resize); resize();

// --- Track generation (closed loop) ---
function generateTrackPoints(length = 1400, spacing = 10) {
  const pts = [];
  let y = 0;
  for (let i = 0; i < length; i++) {
    const t = i / length;
    // meandering centerline using simple sines
    const x = Math.sin(t * 6.5) * 300 + Math.sin(t * 2.1) * 120 + Math.sin(t * 13.3) * 50;
    pts.push({ x, y });
    y += spacing;
  }
  // close the loop by appending first few points shifted by total length
  // We'll treat the track as repetitive rather than geometric closure
  return pts;
}

const track = generateTrackPoints();
const ROAD_HALF = 180; // half width of the road in world units

// compute normals and left/right points for the road polygon
function buildRoadMesh(pts) {
  const left = [];
  const right = [];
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

// helper: find nearest centerline sample to a point (linear search, good enough for demo)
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

// --- Car ---
const car = {
  x: 0,
  y: 60,
  angle: -Math.PI / 2, // facing up the screen (negative y)
  speed: 0,
  maxSpeed: 6,
  accel: 0.12,
  brake: 0.25,
  friction: 0.985,
  turnRate: 0.035, // radians per frame at full normalized steer
  width: 30,
  height: 50
};

const keys = {};
window.addEventListener('keydown', e => { keys[e.key.toLowerCase()] = true; if (e.key.toLowerCase() === 'r') reset(); });
window.addEventListener('keyup', e => { keys[e.key.toLowerCase()] = false; });

function reset() {
  // place car near the start of the track
  car.x = track[8].x;
  car.y = track[8].y + 40;
  car.angle = Math.atan2(track[9].y - track[8].y, track[9].x - track[8].x);
  car.speed = 0;
}
reset();

// --- World to screen (camera follows car) ---
function worldToScreen(wx, wy, cam) {
  return { x: W / 2 + (wx - cam.x), y: H / 2 + (wy - cam.y) };
}

// --- Update physics ---
function update() {
  // controls
  if (keys['arrowup'] || keys['w']) car.speed += car.accel;
  else car.speed *= car.friction;
  if (keys['arrowdown'] || keys['s']) car.speed -= car.brake;

  // clamp speed
  car.speed = Math.max(-2, Math.min(car.maxSpeed, car.speed));

  // steering influences angle proportionally to current speed
  const steer = (keys['arrowleft'] || keys['a'] ? -1 : 0) + (keys['arrowright'] || keys['d'] ? 1 : 0);
  // when reversing, invert steering
  const steerSign = car.speed >= 0 ? 1 : -1;
  car.angle += steer * steerSign * car.turnRate * Math.min(1, Math.abs(car.speed) / car.maxSpeed);

  // integrate position
  car.x += Math.cos(car.angle) * car.speed;
  car.y += Math.sin(car.angle) * car.speed;

  // simple off-road (if too far from centerline, apply heavy drag)
  const nearest = nearestCenterlineSample(car.x, car.y);
  const center = track[nearest.i];
  // approximate lateral offset by distance to center sample
  const dx = car.x - center.x;
  const dy = car.y - center.y;
  const lateral = Math.hypot(dx, dy);
  if (lateral > ROAD_HALF - 12) {
    // on kerb or off-road
    car.speed *= 0.92; // heavy drag
  }
}

// --- Draw ---
function draw() {
  // camera
  const cam = { x: car.x, y: car.y };

  // background grass
  ctx.fillStyle = '#4caf50';
  ctx.fillRect(0, 0, W, H);

  // draw road polygon
  ctx.save();
  ctx.beginPath();
  // left side from start to end
  for (let i = 0; i < mesh.left.length; i++) {
    const p = worldToScreen(mesh.left[i].x, mesh.left[i].y, cam);
    if (i === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  }
  // right side back in reverse
  for (let i = mesh.right.length - 1; i >= 0; i--) {
    const p = worldToScreen(mesh.right[i].x, mesh.right[i].y, cam);
    ctx.lineTo(p.x, p.y);
  }
  ctx.closePath();
  ctx.fillStyle = '#2e2e2e';
  ctx.fill();

  // kerbs: draw thin strips along the edges
  const kerbWidth = 12;
  for (let side of ['left', 'right']) {
    for (let i = 0; i < track.length; i += 6) {
      const idx = i;
      const p = track[idx];
      // compute normal like in buildRoadMesh
      const b = track[(idx + 1) % track.length];
      const dx = b.x - p.x; const dy = b.y - p.y; const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len; const ny = dx / len;
      const baseX = side === 'left' ? p.x + nx * ROAD_HALF : p.x - nx * ROAD_HALF;
      const baseY = side === 'left' ? p.y + ny * ROAD_HALF : p.y - ny * ROAD_HALF;
      const outX = side === 'left' ? baseX + nx * kerbWidth : baseX - nx * kerbWidth;
      const outY = side === 'left' ? baseY + ny * kerbWidth : baseY - ny * kerbWidth;
      const s1 = worldToScreen(baseX, baseY, cam);
      const s2 = worldToScreen(outX, outY, cam);
      // alternate colors red/white
      ctx.beginPath();
      ctx.moveTo(s1.x - 1, s1.y - 1);
      ctx.lineTo(s2.x - 1, s2.y - 1);
      ctx.lineTo(s2.x + 1, s2.y + 1);
      ctx.lineTo(s1.x + 1, s1.y + 1);
      ctx.closePath();
      ctx.fillStyle = (Math.floor(i / 6) % 2 === 0) ? '#e53935' : '#ffffff';
      ctx.fill();
    }
  }

  // center dashed line
  ctx.strokeStyle = '#cccccc';
  ctx.lineWidth = 2;
  ctx.setLineDash([16, 16]);
  ctx.beginPath();
  for (let i = 0; i < track.length; i++) {
    const p = worldToScreen(track[i].x, track[i].y, cam);
    if (i === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  }
  ctx.closePath();
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.restore();

  // draw car (centered on screen)
  const screen = worldToScreen(car.x, car.y, cam);
  ctx.save();
  ctx.translate(screen.x, screen.y);
  ctx.rotate(car.angle);

  // shadow
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.beginPath(); ctx.ellipse(6, car.height * 0.3, car.width * 0.6, car.height * 0.25, 0, 0, Math.PI * 2); ctx.fill();

  // body
  ctx.fillStyle = '#1976d2';
  roundRect(ctx, -car.width / 2, -car.height / 2, car.width, car.height, 6);
  // windows
  ctx.fillStyle = '#90caf9'; ctx.fillRect(-car.width/2 + 6, -car.height/2 + 6, car.width-12, car.height*0.35);
  // wheels
  ctx.fillStyle = '#222'; ctx.fillRect(-car.width/2 - 6, -car.height/4, 6, car.height/2);
  ctx.fillRect(car.width/2, -car.height/4, 6, car.height/2);

  ctx.restore();

  // HUD
  const speedKmh = Math.round(car.speed * 40);
  document.getElementById('speed').textContent = 'Speed: ' + speedKmh + ' km/h';
}

function roundRect(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); ctx.fill(); }

function loop() { update(); draw(); requestAnimationFrame(loop); }
loop();
