/* Bendy track generation for SIMPLE-RACE
 - Generates a closed loop centerline using radial base circle + multi-frequency perturbations
 - Produces more varied, bendy tracks instead of mostly-straight lines
 - Rest of game logic (car physics, rendering) unchanged
*/

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
let W = 0, H = 0;
function resize(){ W = canvas.width = window.innerWidth; H = canvas.height = window.innerHeight; }
window.addEventListener('resize', resize); resize();

// --- Bendy closed-loop track generation ---
function generateBendyTrack(points = 800, baseRadius = 900) {
  // use combined sines on the radius to create smooth bumps and bends
  const pts = [];
  const freqTerms = [1, 2.3, 5.7, 9.1];
  const ampTerms = [0, 0.22, 0.075, 0.03]; // relative amplitude multipliers
  // small random offsets per term to avoid perfect symmetry
  const phase = freqTerms.map(() => Math.random() * Math.PI * 2);

  for (let i = 0; i < points; i++) {
    const t = i / points; // 0..1
    const angle = t * Math.PI * 2;
    // radial variation composed of several sine components
    let r = baseRadius;
    for (let k = 0; k < freqTerms.length; k++){
      r += Math.sin(angle * freqTerms[k] + phase[k]) * (baseRadius * ampTerms[k]);
    }
    // tiny per-point jitter for organic feeling
    r += (Math.sin(i * 0.7 + phase[0]) * 6) + (Math.cos(i * 1.3 + phase[1]) * 4);
    const x = Math.cos(angle) * r;
    const y = Math.sin(angle) * r;
    pts.push({x, y});
  }

  // smooth the centerline using a simple moving average to avoid sharp corners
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
  width: 30,
  height: 50
};

const keys = {};
window.addEventListener('keydown', e => { keys[e.key.toLowerCase()] = true; if (e.key.toLowerCase() === 'r') reset(); });
window.addEventListener('keyup', e => { keys[e.key.toLowerCase()] = false; });

function placeCarAtStart(){
  // place car on track near a gentle section (choose index 0)
  car.x = track[0].x;
  car.y = track[0].y + 50;
  const n1 = track[1];
  car.angle = Math.atan2(n1.y - track[0].y, n1.x - track[0].x);
  car.speed = 0;
}
placeCarAtStart();

// world->screen (camera centered on car)
function worldToScreen(wx, wy, cam) {
  return { x: W/2 + (wx - cam.x), y: H/2 + (wy - cam.y) };
}

// --- Update physics ---
function update() {
  // controls
  if (keys['arrowup'] || keys['w']) car.speed += car.accel;
  else car.speed *= car.friction;
  if (keys['arrowdown'] || keys['s']) car.speed -= car.brake;
  car.speed = Math.max(-3, Math.min(car.maxSpeed, car.speed));

  // steering
  const steer = (keys['arrowleft']||keys['a'] ? -1 : 0) + (keys['arrowright']||keys['d'] ? 1 : 0);
  const steerSign = car.speed >= 0 ? 1 : -1;
  // reduce turn at low speed slightly to avoid twitch
  const speedFactor = Math.min(1, Math.abs(car.speed) / car.maxSpeed);
  car.angle += steer * steerSign * car.turnRate * (0.3 + 0.7 * speedFactor);

  // move
  car.x += Math.cos(car.angle) * car.speed;
  car.y += Math.sin(car.angle) * car.speed;

  // off-road penalty
  const nearest = nearestCenterlineSample(car.x, car.y);
  const center = track[nearest.i];
  const lateral = Math.hypot(car.x - center.x, car.y - center.y);
  if (lateral > ROAD_HALF - 12) car.speed *= 0.90;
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

  // car
  const screen = worldToScreen(car.x, car.y, cam);
  ctx.save(); ctx.translate(screen.x, screen.y); ctx.rotate(car.angle);
  ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.beginPath(); ctx.ellipse(6, car.height*0.3, car.width*0.6, car.height*0.25, 0,0,Math.PI*2); ctx.fill();
  ctx.fillStyle = '#1976d2'; roundRect(ctx, -car.width/2, -car.height/2, car.width, car.height, 6);
  ctx.fillStyle = '#90caf9'; ctx.fillRect(-car.width/2 + 6, -car.height/2 + 6, car.width-12, car.height*0.35);
  ctx.fillStyle = '#222'; ctx.fillRect(-car.width/2 - 6, -car.height/4, 6, car.height/2); ctx.fillRect(car.width/2, -car.height/4, 6, car.height/2);
  ctx.restore();

  // HUD
  const speedKmh = Math.round(car.speed * 40);
  document.getElementById('speed').textContent = 'Speed: ' + speedKmh + ' km/h';
}

function roundRect(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); ctx.fill(); }

function loop(){ update(); draw(); requestAnimationFrame(loop); }
loop();
