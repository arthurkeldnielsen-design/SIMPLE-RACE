/* main.js - simple top-down scrolling racing demo */
(() => {
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  let DPR = window.devicePixelRatio || 1;

  function resize() {
    const rect = canvas.getBoundingClientRect();
    canvas.width = Math.floor(rect.width * DPR);
    canvas.height = Math.floor(rect.height * DPR);
    ctx.setTransform(DPR,0,0,DPR,0,0);
  }

  // initialize size
  canvas.style.width = '820px';
  canvas.style.height = '720px';
  resize();
  window.addEventListener('resize', () => { resize(); });

  // Track generation parameters (a stylized 'Le Sarthe' feel)
  const trackLength = 8000; // pixels
  const trackWidth = 220;
  const centerX = canvas.width / DPR / 2;
  const segments = 800; // number of points along track

  // Create offscreen canvas for the long track
  const trackCanvas = document.createElement('canvas');
  trackCanvas.width = canvas.width; // same width
  trackCanvas.height = Math.max(trackLength, canvas.height * DPR);
  const tctx = trackCanvas.getContext('2d');

  // generate centerline points
  const pts = [];
  for (let i = 0; i <= segments; i++){
    const t = i / segments;
    const y = Math.floor(t * trackLength);
    // combine sine waves for interesting curves (long slow curves + short chicanes)
    const longCurve = Math.sin(t * Math.PI * 2 * 1.2) * 260;
    const midCurve = Math.sin(t * Math.PI * 2 * 4.7) * 90;
    const shortCurve = Math.sin(t * Math.PI * 2 * 11) * 30;
    const jitter = (Math.random()-0.5) * 10;
    const x = centerX + longCurve + midCurve + shortCurve + jitter;
    pts.push({x,y});
  }

  // helper: compute tangent angle at a point
  function angleAt(i){
    const a = pts[Math.max(0, Math.min(pts.length-1, i-1))];
    const b = pts[Math.max(0, Math.min(pts.length-1, i+1))];
    return Math.atan2(b.y - a.y, b.x - a.x);
  }

  // draw track onto offscreen canvas
  function drawTrack(){
    // grass
    tctx.fillStyle = '#2e7b2e';
    tctx.fillRect(0,0,trackCanvas.width, trackCanvas.height);

    // render road as polygon by sweeping left/right of centerline
    tctx.beginPath();
    for (let i = 0; i < pts.length; i++){
      const p = pts[i];
      const a = angleAt(i);
      const nx = Math.cos(a + Math.PI/2);
      const ny = Math.sin(a + Math.PI/2);
      const rx = p.x + nx * (trackWidth/2 + 4);
      const ry = p.y + ny * (trackWidth/2 + 4);
      if (i===0) tctx.moveTo(rx, ry); else tctx.lineTo(rx, ry);
    }
    for (let i = pts.length-1; i >= 0; i--){
      const p = pts[i];
      const a = angleAt(i);
      const nx = Math.cos(a + Math.PI/2);
      const ny = Math.sin(a + Math.PI/2);
      const lx = p.x - nx * (trackWidth/2 + 4);
      const ly = p.y - ny * (trackWidth/2 + 4);
      tctx.lineTo(lx, ly);
    }
    tctx.closePath();
    // road border shadow
    tctx.fillStyle = '#222';
    tctx.fill();

    // inner road
    tctx.beginPath();
    for (let i = 0; i < pts.length; i++){
      const p = pts[i];
      const a = angleAt(i);
      const nx = Math.cos(a + Math.PI/2);
      const ny = Math.sin(a + Math.PI/2);
      const rx = p.x + nx * (trackWidth/2);
      const ry = p.y + ny * (trackWidth/2);
      if (i===0) tctx.moveTo(rx, ry); else tctx.lineTo(rx, ry);
    }
    for (let i = pts.length-1; i >= 0; i--){
      const p = pts[i];
      const a = angleAt(i);
      const nx = Math.cos(a + Math.PI/2);
      const ny = Math.sin(a + Math.PI/2);
      const lx = p.x - nx * (trackWidth/2);
      const ly = p.y - ny * (trackWidth/2);
      tctx.lineTo(lx, ly);
    }
    tctx.closePath();
    tctx.fillStyle = '#5b5b5b';
    tctx.fill();

    // lane markings (center dashed)
    tctx.strokeStyle = '#e9e9e9';
    tctx.lineWidth = 3;
    tctx.setLineDash([20,24]);
    tctx.beginPath();
    for (let i = 0; i < pts.length; i++){
      const p = pts[i];
      if (i === 0) tctx.moveTo(p.x, p.y);
      else tctx.lineTo(p.x, p.y);
    }
    tctx.stroke();
    tctx.setLineDash([]);

    // add some sand/gravel runoff stripes near edges
    for (let i = 0; i < pts.length; i+=30){
      const p = pts[i];
      const a = angleAt(i);
      const nx = Math.cos(a + Math.PI/2);
      const ny = Math.sin(a + Math.PI/2);
      const leftx = p.x + nx * (trackWidth/2 + 6);
      const lefty = p.y + ny * (trackWidth/2 + 6);
      tctx.fillStyle = '#c9a86b';
      tctx.fillRect(leftx-6, lefty-6, 12, 12);
      const rightx = p.x - nx * (trackWidth/2 + 6);
      const righty = p.y - ny * (trackWidth/2 + 6);
      tctx.fillRect(rightx-6, righty-6, 12, 12);
    }
  }

  drawTrack();

  // player car state
  const player = {
    x: pts[0].x, // world x
    y: 180, // world y relative to camera (we'll keep player at fixed screen y)
    worldY: 0, // progress along track
    speed: 0,
    maxSpeed: 7.5,
    acc: 0.12,
    decel: 0.25,
    steerSpeed: 3.6, // lateral px per frame when steering
    width: 26,
    height: 48,
    angle: 0
  };

  // camera / scroll
  let cameraY = 0; // world Y offset (how far we've moved along the track)

  // input
  const keys = { left:false, right:false, up:false, down:false };
  window.addEventListener('keydown', e => {
    if (e.key === 'ArrowLeft') keys.left = true;
    if (e.key === 'ArrowRight') keys.right = true;
    if (e.key === 'ArrowUp') keys.up = true;
    if (e.key === 'ArrowDown') keys.down = true;
  });
  window.addEventListener('keyup', e => {
    if (e.key === 'ArrowLeft') keys.left = false;
    if (e.key === 'ArrowRight') keys.right = false;
    if (e.key === 'ArrowUp') keys.up = false;
    if (e.key === 'ArrowDown') keys.down = false;
  });

  function worldToCanvasX(x){
    return x; // trackCanvas and main canvas share same coordinate space horizontally
  }

  // sample pixel from trackCanvas to check if on road (simple collision / speed modifier)
  function isOnRoad(worldX, worldY){
    // clamp
    const sx = Math.floor(worldX);
    const sy = Math.floor(worldY);
    if (sx < 0 || sx >= trackCanvas.width || sy < 0 || sy >= trackCanvas.height) return false;
    const p = tctx.getImageData(sx, sy, 1, 1).data;
    // road color was #5b5b5b -> approx [91,91,91]
    // border shadow was #222 and grass #2e7b2e; we'll treat gray road as road
    return (p[0] > 60 && p[0] < 130 && p[1] > 60 && p[1] < 130 && p[2] > 60 && p[2] < 130);
  }

  // game loop
  const screenCarY = canvas.height / DPR * 0.72; // player y on screen
  let last = performance.now();
  function step(now){
    const dt = Math.min(40, now - last) / 16.666; // roughly in frames
    last = now;

    // acceleration
    if (keys.up) {
      player.speed = Math.min(player.maxSpeed, player.speed + player.acc * dt);
    } else {
      // natural slow
      player.speed = Math.max(0, player.speed - 0.02 * dt);
    }
    if (keys.down) player.speed = Math.max(0, player.speed - player.decel * dt);

    // steering changes player.x
    if (keys.left) {
      player.x -= player.steerSpeed * (1 - (player.speed / player.maxSpeed) * 0.6) * dt;
      player.angle = Math.max(-0.35, player.angle - 0.08 * dt);
    } else if (keys.right) {
      player.x += player.steerSpeed * (1 - (player.speed / player.maxSpeed) * 0.6) * dt;
      player.angle = Math.min(0.35, player.angle + 0.08 * dt);
    } else {
      // straighten
      player.angle *= 0.85;
    }

    // clamp lateral to canvas
    player.x = Math.max(60, Math.min(trackCanvas.width - 60, player.x));

    // progress forward (camera moves)
    cameraY += player.speed * dt * 2.2; // factor to make more sense visually
    // advance player's worldY to match camera (so sampling for collisions uses world coords)
    player.worldY = cameraY + (screenCarY);

    // road grip check
    const onRoad = isOnRoad(Math.floor(player.x), Math.floor(player.worldY));
    if (!onRoad) {
      // off-road penalty
      player.speed = Math.max(0, player.speed - 0.08 * dt);
    }

    // draw visible portion from trackCanvas
    // clear
    ctx.clearRect(0,0, canvas.width / DPR, canvas.height / DPR);

    // draw portion of trackCanvas: copy area [0, cameraY ... width x canvas.height]
    const srcY = Math.floor(cameraY);
    ctx.drawImage(trackCanvas, 0, srcY, trackCanvas.width, canvas.height / DPR, 0, 0, canvas.width / DPR, canvas.height / DPR);

    // draw player's car (a simple rotated rectangle) at screenCarY
    ctx.save();
    ctx.translate(player.x, screenCarY);
    ctx.rotate(player.angle);
    // car shadow
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.fillRect(-player.width/2, player.height*0.4, player.width, 6);
    // body
    ctx.fillStyle = onRoad ? '#c62828' : '#a04040';
    roundRect(ctx, -player.width/2, -player.height/2, player.width, player.height, 4, true, false);
    // windshield
    ctx.fillStyle = '#d8f3ff';
    ctx.fillRect(-8, -player.height/2 + 4, 16, 10);
    // simple wheels
    ctx.fillStyle = '#222';
    ctx.fillRect(-player.width/2 -2, -player.height/2 + 6, 4, 12);
    ctx.fillRect(player.width/2 -2, -player.height/2 + 6, 4, 12);
    ctx.fillRect(-player.width/2 -2, player.height/2 - 18, 4, 12);
    ctx.fillRect(player.width/2 -2, player.height/2 - 18, 4, 12);
    ctx.restore();

    // HUD
    document.getElementById('speed').textContent = 'Speed: ' + Math.round(player.speed * 60);

    requestAnimationFrame(step);
  }

  function roundRect(ctx, x, y, w, h, r, fill, stroke) {
    if (typeof r === 'undefined') r = 5;
    if (typeof r === 'number') r = {tl: r, tr: r, br: r, bl: r};
    ctx.beginPath();
    ctx.moveTo(x + r.tl, y);
    ctx.lineTo(x + w - r.tr, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r.tr);
    ctx.lineTo(x + w, y + h - r.br);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r.br, y + h);
    ctx.lineTo(x + r.bl, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r.bl);
    ctx.lineTo(x, y + r.tl);
    ctx.quadraticCurveTo(x, y, x + r.tl, y);
    ctx.closePath();
    if (fill) ctx.fill();
    if (stroke) ctx.stroke();
  }

  // Start animation
  requestAnimationFrame(step);
})();
