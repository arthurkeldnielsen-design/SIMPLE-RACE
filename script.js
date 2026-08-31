const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
let W = 0, H = 0;
function resize(){ W = canvas.width = window.innerWidth; H = canvas.height = window.innerHeight; }
window.addEventListener('resize', resize); resize();

// --- Track generation ---
function generateTrack(numPoints=800, spacing=8){
  const pts = [];
  let y = 0;
  for(let i=0;i<numPoints;i++){
    // combine sines for a realistic meandering centerline
    const t = i/numPoints;
    const x = Math.sin(t*8)*220 + Math.sin(t*2.1)*120 + Math.sin(t*13.3)*45;
    pts.push({x, y});
    y += spacing;
  }
  return pts;
}

const track = generateTrack();
const TRACK_WIDTH = 360; // world units

// helper: get interpolated center x at a fractional index (handles wrapping)
function sampleTrackAt(worldY){
  // worldY: distance along track axis (0..infinite), wrap by track length
  const totalLen = track[track.length-1].y;
  let y = worldY % totalLen;
  if(y<0) y += totalLen;
  // find segment
  let i = 0;
  while(i<track.length-1 && track[i+1].y < y) i++;
  const a = track[i];
  const b = track[(i+1)%track.length];
  const t = (y - a.y) / (b.y - a.y || 1);
  const x = a.x*(1-t) + b.x*t;
  return {x, idx:i, t};
}

// --- Car & camera ---
const car = {
  // lateral position relative to track center at fixed forward offset
  offsetX: 0,
  speed: 0,
  maxSpeed: 8,
  acc: 0.12,
  brake: 0.25,
  steerSpeed: 2.8,
  width: 34,
  height: 54
};
let cameraY = 20; // distance along track
const cameraForward = 80; // how far ahead we sample centerline for car position

const keys = {};
window.addEventListener('keydown', e=>{ keys[e.key.toLowerCase()] = true; if(e.key.toLowerCase()==='r') reset(); });
window.addEventListener('keyup', e=>{ keys[e.key.toLowerCase()] = false; });

function reset(){ car.offsetX = 0; car.speed = 0; cameraY = 20; }
reset();

// --- Utilities ---
function perp(ax,ay,bx,by){ // perpendicular vector (normalized) of AB
  const dx = bx-ax, dy = by-ay;
  const len = Math.hypot(dx,dy)||1;
  return {x: -dy/len, y: dx/len};
}

function drawQuad(p1,p2,p3,p4, fillStyle){ ctx.beginPath(); ctx.moveTo(p1.x,p1.y); ctx.lineTo(p2.x,p2.y); ctx.lineTo(p3.x,p3.y); ctx.lineTo(p4.x,p4.y); ctx.closePath(); ctx.fillStyle = fillStyle; ctx.fill(); }

// --- Main update/draw loop ---
function update(){
  // controls
  if(keys['arrowup']||keys['w']){ car.speed += car.acc; }
  else { car.speed -= 0.06; }
  if(keys['arrowdown']||keys['s']){ car.speed -= car.brake; }
  if(keys['arrowleft']||keys['a']){ car.offsetX -= car.steerSpeed * (1 - Math.min(car.speed/car.maxSpeed, 0.9)); }
  if(keys['arrowright']||keys['d']){ car.offsetX += car.steerSpeed * (1 - Math.min(car.speed/car.maxSpeed, 0.9)); }
  // clamp speed
  car.speed = Math.max( -2, Math.min(car.maxSpeed, car.speed));

  // move camera forward according to speed
  cameraY += car.speed;

  // collision detection with track edges (slow when off-road)
  const sample = sampleTrackAt(cameraY + cameraForward);
  const centerX = sample.x;
  const trackHalf = TRACK_WIDTH/2;
  const worldCarX = centerX + car.offsetX;
  const lateral = Math.abs(worldCarX - centerX);
  if(lateral > trackHalf - car.width*0.6){
    // on kerb/off-road
    car.speed *= 0.91; // heavy drag
  }

  // clamp car.offsetX to not go extremely off
  car.offsetX = Math.max(-1000, Math.min(1000, car.offsetX));
}

function worldToScreen(worldX, worldY, baseCameraY){
  // world coordinates: x in world units relative to centerline, y along track
  const dy = worldY - baseCameraY;
  // perspective factor: far points are higher on screen and smaller
  const perspective = 800 / (dy + 300); // tune
  const screenX = W/2 + (worldX) * perspective;
  const screenY = H - dy * perspective * 0.9;
  return {x: screenX, y: screenY, scale: perspective};
}

function draw(){
  // background
  ctx.fillStyle = '#4caf50'; // grass
  ctx.fillRect(0,0,W,H);

  // draw track segments from far to near
  const cameraBase = cameraY;
  const drawAhead = 900; // world units ahead to draw
  // we'll sample many points between camera and camera+drawAhead
  const step = 6; // world step
  const points = [];
  for(let sy = cameraBase + 5; sy < cameraBase + drawAhead; sy += step){
    const s = sampleTrackAt(sy);
    const worldCenterX = s.x;
    const screen = worldToScreen(worldCenterX - (sampleTrackAt(cameraBase).x), sy, cameraBase);
    const edgeHalf = TRACK_WIDTH/2 * screen.scale;
    // compute tangent for perpendicular
    const next = sampleTrackAt(sy+2);
    const dx = next.x - s.x;
    const dy = 2;
    const len = Math.hypot(dx,dy)||1;
    const nx = -dy/len, ny = dx/len;
    // left and right on screen
    const lx = screen.x + nx * edgeHalf;
    const ly = screen.y + ny * edgeHalf;
    const rx = screen.x - nx * edgeHalf;
    const ry = screen.y - ny * edgeHalf;
    points.push({sx:screen.x, sy:screen.y, lx,ly, rx,ry, worldX: worldCenterX, worldY: sy});
  }

  // draw road by quads
  for(let i = points.length-1; i>0; i--){
    const a = points[i];
    const b = points[i-1];
    // road
    drawQuad({x:a.lx,y:a.ly},{x:b.lx,y:b.ly},{x:b.rx,y:b.ry},{x:a.rx,y:a.ry}, '#2e2e2e');
    // kerbs: thin strip outside road
    const kerbWidth = 8;
    // left kerb polygon
    const l1x = a.lx + (a.lx - a.sx) * (kerbWidth/ (TRACK_WIDTH/2 * a.sx * 0 + 1));
    const l1y = a.ly + (a.ly - a.sy) * (kerbWidth/ (TRACK_WIDTH/2 * a.sx * 0 + 1));
    const l2x = b.lx + (b.lx - b.sx) * (kerbWidth/ (TRACK_WIDTH/2 * b.sx * 0 + 1));
    const l2y = b.ly + (b.ly - b.sy) * (kerbWidth/ (TRACK_WIDTH/2 * b.sx * 0 + 1));
    // right kerb polygon
    const r1x = a.rx + (a.rx - a.sx) * (kerbWidth/ (TRACK_WIDTH/2 * a.sx * 0 + 1));
    const r1y = a.ry + (a.ry - a.sy) * (kerbWidth/ (TRACK_WIDTH/2 * a.sx * 0 + 1));
    const r2x = b.rx + (b.rx - b.sx) * (kerbWidth/ (TRACK_WIDTH/2 * b.sx * 0 + 1));
    const r2y = b.ry + (b.ry - b.sy) * (kerbWidth/ (TRACK_WIDTH/2 * b.sx * 0 + 1));
    // we can compute simple kerb polygons by offsetting outward along normal
    // left kerb
    ctx.beginPath(); ctx.moveTo(a.lx,a.ly); ctx.lineTo(b.lx,b.ly); ctx.lineTo(l2x,l2y); ctx.lineTo(l1x,l1y); ctx.closePath();
    // alternate red/white based on worldY to create classic kerb look
    ctx.fillStyle = (Math.floor(a.worldY/20)%2===0)?'#e53935':'#ffffff'; ctx.fill();
    // right kerb
    ctx.beginPath(); ctx.moveTo(a.rx,a.ry); ctx.lineTo(b.rx,b.ry); ctx.lineTo(r2x,r2y); ctx.lineTo(r1x,r1y); ctx.closePath();
    ctx.fillStyle = (Math.floor(a.worldY/20)%2===0)?'#ffffff':'#e53935'; ctx.fill();

    // lane markings - center dashed
    if(i%6===0){
      ctx.beginPath(); ctx.moveTo((a.lx+a.rx)/2,(a.ly+a.ry)/2); ctx.lineTo((b.lx+b.rx)/2,(b.ly+b.ry)/2); ctx.strokeStyle = '#cfcfcf'; ctx.lineWidth = Math.max(1,2*(a.sy/(cameraBase+drawAhead))); ctx.setLineDash([8,14]); ctx.stroke(); ctx.setLineDash([]);
    }
  }

  // draw player's car at fixed screen Y near bottom
  const carScreenY = H - 130;
  const carScreenX = W/2 + car.offsetX * 600 / 300; // rough projection
  // draw shadow
  ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.beginPath(); ctx.ellipse(carScreenX, carScreenY + car.height*0.45, car.width*0.6, car.height*0.25, 0,0,Math.PI*2); ctx.fill();
  // car body
  ctx.save();
  ctx.translate(carScreenX, carScreenY);
  // tilt by steering
  const tilt = (car.offsetX/60);
  ctx.rotate(tilt);
  ctx.fillStyle = '#1976d2';
  roundRect(ctx, -car.width/2, -car.height/2, car.width, car.height, 6);
  ctx.fillStyle = '#0d47a1';
  ctx.fillRect(-car.width/2 + 6, -car.height/2 + 6, car.width-12, car.height-24);
  ctx.restore();

  // speed text
  document.getElementById('speed').textContent = 'Speed: ' + Math.round(car.speed*12) + ' km/h';
}

function roundRect(ctx, x, y, w, h, r){ ctx.beginPath(); ctx.moveTo(x+r,y); ctx.arcTo(x+w,y,x+w,y+h,r); ctx.arcTo(x+w,y+h,x,y+h,r); ctx.arcTo(x,y+h,x,y,r); ctx.arcTo(x,y,x+w,y,r); ctx.closePath(); ctx.fill(); }

function loop(){ update(); draw(); requestAnimationFrame(loop); }
loop();
