// =============================================================
// PRIZE POOL  (managed by game master via Settings)
// Stored in localStorage so it persists between sessions.
// Each prize: { id, name, emoji, weight }
// Weight = relative probability (higher = more common)
// =============================================================
const DEFAULT_PRIZES = [
  { id:1,  name:"₱50 Gift Certificate",   emoji:"🎟️", weight:30 },
  { id:2,  name:"₱100 Gift Certificate",  emoji:"🎁", weight:20 },
  { id:3,  name:"₱200 Gift Certificate",  emoji:"💰", weight:12 },
  { id:4,  name:"₱500 Gift Certificate",  emoji:"🏆", weight:5  },
  { id:5,  name:"5% Discount Voucher",    emoji:"🏷️", weight:25 },
  { id:6,  name:"10% Discount Voucher",   emoji:"🔖", weight:15 },
  { id:7,  name:"Free Branded Tumbler",   emoji:"🥤", weight:10 },
  { id:8,  name:"Free Mystery Item",      emoji:"🎀", weight:8  },
  { id:9,  name:"Better luck next time!", emoji:"😅", weight:20 },
];

let prizes = loadPrizes();
let nextPrizeId = Math.max(...prizes.map(p => p.id)) + 1;

function loadPrizes() {
  try {
    const raw = localStorage.getItem("surfboard_prizes");
    if (raw) return JSON.parse(raw);
  } catch(e) {}
  return DEFAULT_PRIZES.map(p => ({...p}));
}

function savePrizes() {
  localStorage.setItem("surfboard_prizes", JSON.stringify(prizes));
}

// Weighted random pick
function randomPrize() {
  if (!prizes.length) return { name:"No prizes set!", emoji:"😬", weight:1, id:0 };
  const total = prizes.reduce((s, p) => s + (p.weight || 1), 0);
  let r = Math.random() * total;
  for (const p of prizes) {
    r -= (p.weight || 1);
    if (r <= 0) return p;
  }
  return prizes[prizes.length - 1];
}

// =============================================================
// SUPABASE STUBS
// =============================================================
const SUPABASE_URL      = "https://YOUR_PROJECT.supabase.co";
const SUPABASE_ANON_KEY = "YOUR_ANON_KEY";

// =============================================================
// BOARD DEFINITIONS  — purely visual, no prize tied to them
// =============================================================
const BOARD_COLORS = [
  ["#e74c3c","#fff","#e74c3c"],
  ["#3498db","#fff","#f1c40f"],
  ["#2ecc71","#fff","#2ecc71"],
  ["#9b59b6","#ffe082","#9b59b6"],
  ["#e67e22","#fff","#1abc9c"],
  ["#1abc9c","#fff","#e74c3c"],
  ["#e91e8c","#fff","#e91e8c"],
  ["#f39c12","#fff","#f39c12"],
  ["#16a085","#ffe082","#16a085"],
  ["#8e44ad","#fff","#f39c12"],
];

const BOARD_COUNT = 10;

// =============================================================
// CANVAS
// =============================================================
const canvas = document.getElementById("game-canvas");
const ctx    = canvas.getContext("2d");
let W, H;

function resize() {
  W = Math.min(window.innerWidth - 32, 760);
  H = Math.round(W * 0.62);
  canvas.width  = W;
  canvas.height = H;
  initScene();
}
window.addEventListener("resize", resize);

// =============================================================
// WAVE SYSTEM
// =============================================================
const WAVE_LAYERS = [
  { amp:.038, freq:.012, speed:.008, phase:0,   alpha:1.00, colorTop:"#1a7abf", colorBot:"#0d5a8f" },
  { amp:.030, freq:.018, speed:.013, phase:1.2, alpha:.75,  colorTop:"#2196f3", colorBot:"#1565c0" },
  { amp:.022, freq:.025, speed:.019, phase:2.5, alpha:.55,  colorTop:"#42a5f5", colorBot:"#1e88e5" },
  { amp:.016, freq:.035, speed:.027, phase:.8,  alpha:.40,  colorTop:"#90caf9", colorBot:"#64b5f6" },
];

let foamLines = [];

function initFoam() {
  foamLines = [];
  for (let i = 0; i < 6; i++) foamLines.push(spawnFoam(true));
}

function spawnFoam(randomX = false) {
  const dir = Math.random() < .5 ? 1 : -1;
  return {
    x: randomX ? Math.random() * W : (dir > 0 ? -W * .1 : W * 1.1),
    y: .25 + Math.random() * .55,
    width: .08 + Math.random() * .18,
    speed: .0003 + Math.random() * .0006,
    dir,
    alpha: .15 + Math.random() * .25,
    life: 0,
    maxLife: 180 + Math.random() * 200,
  };
}

// =============================================================
// BOARDS
// =============================================================
let boards = [];
let isAnimating = false;
let picks = [];

function makeBoardEntity(index) {
  const goRight   = index % 3 !== 2;
  const startX    = goRight ? -W * .15 - index * W * .12 : W + W * .15 + index * W * .12;
  const yFrac     = .20 + (index / (BOARD_COUNT - 1)) * .60;
  const baseAngle = goRight ? -15 + (index % 4) * 9 : 180 + 10 - (index % 4) * 8;
  const speed     = (0.0008 + (index % 5) * .00018) * (goRight ? 1 : -1);

  return {
    id:      index + 1,
    colors:  BOARD_COLORS[index % BOARD_COLORS.length],
    x: startX, y: yFrac * H,
    goRight, speed, baseAngle, angle: baseAngle,
    bobAmp:    4  + Math.random() * 5,
    bobFreq:   .04 + Math.random() * .03,
    bobPhase:  Math.random() * Math.PI * 2,
    wobbleAmp: 3  + Math.random() * 3,
    wobbleFreq:.03 + Math.random() * .02,
    wobblePhase:Math.random() * Math.PI * 2,
    hoverScale:1, hoverVel:0, hovered:false, glowPulse:0,
    picking:false, pickT:0, pickStartX:0, pickStartY:0,
    hidden:false, _resetTimer:null,
    bw: W * .095, bh: W * .028,
  };
}

function initScene() {
  boards = Array.from({ length: BOARD_COUNT }, (_, i) => makeBoardEntity(i));
  initFoam();
}

// =============================================================
// MOUSE / TOUCH
// =============================================================
let mouseX = -9999, mouseY = -9999;

canvas.addEventListener("mousemove", e => {
  const r = canvas.getBoundingClientRect();
  mouseX = e.clientX - r.left;
  mouseY = e.clientY - r.top;
});
canvas.addEventListener("mouseleave", () => { mouseX = -9999; mouseY = -9999; });
canvas.addEventListener("click", onCanvasClick);
canvas.addEventListener("touchstart", e => {
  const r = canvas.getBoundingClientRect();
  mouseX = e.touches[0].clientX - r.left;
  mouseY = e.touches[0].clientY - r.top;
  onCanvasClick();
}, { passive: true });

function onCanvasClick() {
  if (isAnimating) return;
  const b = hoveredBoard();
  if (b) triggerPick(b);
}

function hoveredBoard() {
  for (let i = boards.length - 1; i >= 0; i--) {
    const b = boards[i];
    if (b.hidden || b.picking) continue;
    if (hitTestBoard(b, mouseX, mouseY)) return b;
  }
  return null;
}

function hitTestBoard(b, mx, my) {
  const rad = (b.angle * Math.PI) / 180;
  const dx  = mx - b.x, dy = my - b.y;
  const lx  =  dx * Math.cos(rad) + dy * Math.sin(rad);
  const ly  = -dx * Math.sin(rad) + dy * Math.cos(rad);
  return Math.abs(lx) < b.bw * b.hoverScale * .5 + 12 &&
         Math.abs(ly) < b.bh * b.hoverScale * .5 + 12;
}

// =============================================================
// PICK LOGIC
// =============================================================
function triggerPick(b) {
  isAnimating   = true;
  b.picking     = true;
  b.pickT       = 0;
  b.pickStartX  = b.x;
  b.pickStartY  = b.y;

  const prize = randomPrize(); // randomized here!

  setTimeout(() => {
    showResult(prize);
    recordPick(b, prize);
  }, 500);
}

// =============================================================
// PHYSICS
// =============================================================
let t = 0;
const T_SPRING = .14, DAMP = .70, HOVER_SCALE = 1.18;

function update() {
  t++;
  WAVE_LAYERS.forEach(l => { l.phase += l.speed; });

  foamLines.forEach((f, i) => {
    f.x += f.speed * W * f.dir;
    f.life++;
    if (f.life > f.maxLife || f.x < -W * .2 || f.x > W * 1.2)
      foamLines[i] = spawnFoam(false);
  });

  const hov = hoveredBoard();

  boards.forEach(b => {
    if (b.hidden) return;

    if (!b.picking) {
      b.x += b.speed * W;
      const margin = b.bw * 2;
      if (b.goRight  && b.x >  W + margin) b.x = -margin;
      if (!b.goRight && b.x < -margin)     b.x =  W + margin;
      b.y    += Math.sin(t * b.bobFreq    + b.bobPhase)    * b.bobAmp    * .04;
      b.angle = b.baseAngle + Math.sin(t * b.wobbleFreq + b.wobblePhase) * b.wobbleAmp;
    }

    b.hovered = (hov === b);
    const target = b.hovered ? HOVER_SCALE : 1;
    const force  = (target - b.hoverScale) * T_SPRING;
    b.hoverVel   = (b.hoverVel + force) * DAMP;
    b.hoverScale += b.hoverVel;

    b.glowPulse = b.hovered
      ? Math.sin(t * .12) * .5 + .5
      : Math.max(0, b.glowPulse - .06);

    if (b.picking) {
      b.pickT = Math.min(1, b.pickT + .04);
      const ease = 1 - Math.pow(1 - b.pickT, 3);
      b.x = b.pickStartX + (b.goRight ? 1 : -1) * ease * W * .3;
      b.y = b.pickStartY - ease * H * 1.3;
      b.angle = b.baseAngle + (b.goRight ? 25 : -25) * ease;
      b.hoverScale = 1 + ease * .3;
      if (b.pickT >= 1) {
        b.hidden = true; b.picking = false;
        if (!b._resetTimer) {
          b._resetTimer = setTimeout(() => {
            b.x = b.goRight ? -b.bw * 3 : W + b.bw * 3;
            b.y = b.pickStartY;
            b.hidden = false; b.pickT = 0;
            b.hoverScale = 1; b.hoverVel = 0;
            b._resetTimer = null;
            isAnimating   = false;
          }, 2500);
        }
      }
    }
  });
}

// =============================================================
// DRAW
// =============================================================
function draw() {
  ctx.clearRect(0, 0, W, H);
  drawSky();
  drawOceanBase();
  drawWaves();
  drawFoam();
  drawBoards();
  canvas.style.cursor = hoveredBoard() ? "pointer" : "default";
}

function drawSky() {
  const g = ctx.createLinearGradient(0, 0, 0, H * .38);
  g.addColorStop(0, "#ff7043"); g.addColorStop(.3, "#ffb74d");
  g.addColorStop(.7,"#87ceeb"); g.addColorStop(1,  "#42a5f5");
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H * .38);

  // Sun
  const sx = W * .72, sy = H * .10;
  const sg = ctx.createRadialGradient(sx, sy, 0, sx, sy, W * .08);
  sg.addColorStop(0,"rgba(255,240,120,1)"); sg.addColorStop(.5,"rgba(255,200,80,.7)"); sg.addColorStop(1,"rgba(255,160,60,0)");
  ctx.fillStyle = sg; ctx.beginPath(); ctx.arc(sx, sy, W * .08, 0, Math.PI*2); ctx.fill();

  // Sun shimmer on water
  const rg = ctx.createLinearGradient(W*.5,H*.35,W*.85,H*.62);
  rg.addColorStop(0,"rgba(255,220,100,0)"); rg.addColorStop(.4,"rgba(255,220,100,.2)"); rg.addColorStop(1,"rgba(255,220,100,0)");
  ctx.fillStyle = rg;
  ctx.beginPath(); ctx.ellipse(W*.72,H*.52,W*.16,H*.25,0,0,Math.PI*2); ctx.fill();
}

function drawOceanBase() {
  const g = ctx.createLinearGradient(0, H*.30, 0, H);
  g.addColorStop(0,"#1e6fa5"); g.addColorStop(.4,"#155e8a"); g.addColorStop(1,"#0a3d62");
  ctx.fillStyle = g; ctx.fillRect(0, H*.30, W, H*.70);
}

function waveY(l, x) { return l.amp * H * Math.sin(l.freq * x + l.phase); }

function drawWaves() {
  WAVE_LAYERS.forEach((l, li) => {
    const base = H * (.30 + li * .12);
    ctx.save(); ctx.globalAlpha = l.alpha;
    ctx.beginPath(); ctx.moveTo(0, base + waveY(l, 0));
    for (let x = 0; x <= W; x += 3) ctx.lineTo(x, base + waveY(l, x));
    ctx.lineTo(W, H); ctx.lineTo(0, H); ctx.closePath();
    const g = ctx.createLinearGradient(0, base - l.amp*H, 0, base + l.amp*H + H*.08);
    g.addColorStop(0, l.colorTop); g.addColorStop(1, l.colorBot);
    ctx.fillStyle = g; ctx.fill();
    ctx.beginPath(); ctx.moveTo(0, base + waveY(l, 0));
    for (let x = 0; x <= W; x += 3) ctx.lineTo(x, base + waveY(l, x));
    ctx.strokeStyle = `rgba(255,255,255,${.35*l.alpha})`; ctx.lineWidth = 1.5+li*.3; ctx.stroke();
    ctx.restore();
  });
}

function drawFoam() {
  foamLines.forEach(f => {
    const fy = f.y * H, fw = f.width * W;
    const life = f.life / f.maxLife;
    const a = f.alpha * (1 - Math.pow(life - .5, 4) * 16);
    ctx.save(); ctx.globalAlpha = Math.max(0, a);
    ctx.strokeStyle = "#fff"; ctx.lineWidth = 1.8; ctx.lineCap = "round";
    ctx.beginPath();
    for (let i = 0; i <= 20; i++) {
      const xi = f.x - fw/2 + fw*i/20;
      const yi = fy + Math.sin(i*.8 + t*.05) * 2.5;
      i===0 ? ctx.moveTo(xi,yi) : ctx.lineTo(xi,yi);
    }
    ctx.stroke(); ctx.restore();
  });
}

function drawBoards() {
  boards.forEach(b => { if (!b.hidden) drawBoard(b); });
}

function drawBoard(b) {
  const bw = b.bw * b.hoverScale;
  const bh = b.bh * b.hoverScale;
  const rad = (b.angle * Math.PI) / 180;

  ctx.save();
  ctx.translate(b.x, b.y);
  ctx.rotate(rad);

  if (b.glowPulse > .05) {
    ctx.shadowColor = b.colors[0];
    ctx.shadowBlur  = 18 + b.glowPulse * 14;
  }

  // Main fill
  ctx.beginPath(); surfboardPath(ctx, bw, bh);
  const g = ctx.createLinearGradient(-bw/2, 0, bw/2, 0);
  g.addColorStop(0, b.colors[0]); g.addColorStop(.38, b.colors[1]);
  g.addColorStop(.62, b.colors[1]); g.addColorStop(1, b.colors[2]);
  ctx.fillStyle = g; ctx.fill();

  // Deck shine
  ctx.shadowBlur = 0;
  ctx.beginPath(); surfboardPath(ctx, bw, bh);
  const sg = ctx.createLinearGradient(0, -bh/2, 0, bh/2);
  sg.addColorStop(0,"rgba(255,255,255,.55)"); sg.addColorStop(.4,"rgba(255,255,255,.15)"); sg.addColorStop(1,"rgba(0,0,0,.08)");
  ctx.fillStyle = sg; ctx.fill();

  // Rail
  ctx.beginPath(); surfboardPath(ctx, bw, bh);
  ctx.strokeStyle = "rgba(255,255,255,.5)"; ctx.lineWidth = 1.2; ctx.stroke();

  // Stringer
  ctx.beginPath(); ctx.moveTo(-bw*.45,0); ctx.lineTo(bw*.45,0);
  ctx.strokeStyle = "rgba(255,255,255,.25)"; ctx.lineWidth = .8; ctx.stroke();

  // Fin
  drawFin(ctx, bw, bh, b.colors[0]);

  // Question mark (mystery vibe — no prize label)
  drawMystery(ctx, bw, bh, b.hovered);

  ctx.restore();

  if (!b.picking) drawRipple(b);
}

function surfboardPath(ctx, bw, bh) {
  const hw = bw/2, hh = bh/2;
  ctx.beginPath();
  ctx.moveTo(-hw, 0);
  ctx.bezierCurveTo(-hw*.85,-hh*.85,-hw*.3,-hh, 0,-hh);
  ctx.bezierCurveTo( hw*.3,-hh, hw*.8,-hh*.7, hw*.9,0);
  ctx.bezierCurveTo( hw*.8, hh*.7, hw*.3, hh, 0, hh);
  ctx.bezierCurveTo(-hw*.3, hh,-hw*.85, hh*.85,-hw,0);
  ctx.closePath();
}

function drawFin(ctx, bw, bh, color) {
  ctx.save(); ctx.translate(bw*.38, bh*.35);
  ctx.beginPath(); ctx.moveTo(0,0);
  ctx.bezierCurveTo(-bw*.06,bh*.6, bw*.08,bh*.8, bw*.1,0);
  ctx.closePath();
  ctx.fillStyle = darken(color,30); ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,.3)"; ctx.lineWidth = .8; ctx.stroke();
  ctx.restore();
}

function drawMystery(ctx, bw, bh, hovered) {
  // Show a "?" on the board — subtle when idle, bright when hovered
  const fs = Math.max(7, bh * .7);
  ctx.font = `900 ${fs}px 'Nunito', sans-serif`;
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.globalAlpha = hovered ? 1 : .55;
  ctx.shadowColor = "rgba(0,0,0,.5)"; ctx.shadowBlur = 4;
  ctx.fillStyle = "rgba(255,255,255,0.9)";
  ctx.fillText("?", bw * .04, 0);
  ctx.shadowBlur = 0; ctx.globalAlpha = 1;
}

function drawRipple(b) {
  const pulse = Math.sin(t * .08 + b.bobPhase) * .5 + .5;
  ctx.save();
  ctx.globalAlpha = .16 + pulse * .1;
  ctx.beginPath();
  ctx.ellipse(b.x, b.y+b.bh*.3, b.bw*b.hoverScale*.7, b.bh*.4, (b.angle*Math.PI/180), 0, Math.PI*2);
  ctx.strokeStyle = "#fff"; ctx.lineWidth = 1.2; ctx.stroke();
  ctx.globalAlpha = .08 + pulse * .05;
  ctx.beginPath();
  ctx.ellipse(b.x, b.y+b.bh*.3, b.bw*b.hoverScale*.95, b.bh*.55, (b.angle*Math.PI/180), 0, Math.PI*2);
  ctx.stroke();
  ctx.restore();
}

// =============================================================
// COLOR UTILS
// =============================================================
function darken(hex, amt) {
  const n = parseInt(hex.replace("#",""),16);
  return `rgb(${Math.max(0,(n>>16)-amt)},${Math.max(0,((n>>8)&0xff)-amt)},${Math.max(0,(n&0xff)-amt)})`;
}

// =============================================================
// RESULT MODAL
// =============================================================
function showResult(prize) {
  const isLose = prize.name.toLowerCase().includes("luck") || prize.name.toLowerCase().includes("again");
  document.getElementById("wave-icon").textContent     = isLose ? prize.emoji || "😅" : prize.emoji || "🏄";
  document.getElementById("result-title").textContent  = isLose ? "Wipeout!" : "Gnarly Score!";
  document.getElementById("prize-badge").textContent   = prize.name;
  document.getElementById("prize-badge").style.color       = isLose ? "#ff6b6b" : "#ffe082";
  document.getElementById("prize-badge").style.borderColor = isLose ? "#ff6b6b" : "#ffe082";
  document.getElementById("prize-badge").style.fontSize    = prize.name.length > 20 ? "1.5rem" : "2.2rem";
  document.getElementById("result-subtitle").textContent   = isLose
    ? "No prize this time — paddle back and try again!"
    : "Claim your prize at the counter. Cowabunga! 🤙";
  spawnConfetti(isLose ? 5 : 26);
  document.getElementById("result-modal").classList.add("active");
}

function closeResult() {
  document.getElementById("result-modal").classList.remove("active");
  document.getElementById("confetti-wrap").innerHTML = "";
}

function spawnConfetti(count) {
  const wrap = document.getElementById("confetti-wrap");
  wrap.innerHTML = "";
  const colors = ["#ffe082","#ff6b35","#42a5f5","#2ecc71","#9b59b6","#e91e63","#fff"];
  for (let i = 0; i < count; i++) {
    const p = document.createElement("div");
    p.className = "confetti-piece";
    p.style.cssText = `left:${Math.random()*100}%;
      background:${colors[~~(Math.random()*colors.length)]};
      animation-delay:${Math.random()*.5}s;
      animation-duration:${.65+Math.random()*.55}s;
      width:${5+Math.random()*7}px;height:${5+Math.random()*7}px;`;
    p.style.setProperty("--dx", (Math.random()*90-45)+"px");
    wrap.appendChild(p);
  }
}

// =============================================================
// LOG
// =============================================================
function recordPick(board, prize) {
  picks.unshift({
    board_id:  board.id,
    boardColor:board.colors[0],
    prize:     prize.name,
    emoji:     prize.emoji || "🎁",
    picked_at: new Date().toISOString(),
  });
  renderLog();
  // insertPickToSupabase(picks[0]);
}

function renderLog() {
  const list = document.getElementById("log-list");
  if (!picks.length) { list.innerHTML = '<div class="log-empty">No catches yet — hang ten!</div>'; return; }
  list.innerHTML = picks.slice(0,30).map(p => `
    <div class="log-entry">
      <span class="log-dot" style="background:${p.boardColor}"></span>
      <span class="log-name">${p.emoji} ${esc(p.prize)}</span>
      <span class="log-time">${fmtTime(p.picked_at)}</span>
    </div>
  `).join("");
}

function esc(s){ return String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;"); }
function fmtTime(iso){ return new Date(iso).toLocaleTimeString("en-PH",{hour:"2-digit",minute:"2-digit"}); }

// =============================================================
// SETTINGS PANEL — prize CRUD
// =============================================================
function openSettings() {
  renderPrizeList();
  document.getElementById("settings-overlay").classList.add("active");
}

function closeSettings() {
  document.getElementById("settings-overlay").classList.remove("active");
}

function renderPrizeList() {
  const list = document.getElementById("prize-list");
  if (!prizes.length) {
    list.innerHTML = '<div class="prizes-empty">No prizes yet. Add one below!</div>';
    return;
  }
  list.innerHTML = prizes.map(p => buildPrizeRow(p)).join("");
}

function buildPrizeRow(p) {
  return `
    <div class="prize-row" id="prize-row-${p.id}">
      <span class="prize-emoji">${p.emoji || "🎁"}</span>
      <div class="prize-info">
        <div class="prize-row-name">${esc(p.name)}</div>
        <div class="prize-row-weight">Weight: ${p.weight}</div>
      </div>
      <div class="prize-actions">
        <button class="btn-icon btn-edit" onclick="startEdit(${p.id})" title="Edit">✏️</button>
        <button class="btn-icon btn-del"  onclick="deletePrize(${p.id})" title="Delete">🗑️</button>
      </div>
    </div>`;
}

function buildEditRow(p) {
  return `
    <div class="prize-row" id="prize-row-${p.id}">
      <div class="prize-edit-wrap">
        <input id="edit-name-${p.id}"   type="text"   value="${esc(p.name)}"  placeholder="Prize name" maxlength="40"/>
        <div style="display:flex;gap:6px">
          <input id="edit-emoji-${p.id}"  type="text"   value="${p.emoji||''}" placeholder="Emoji" maxlength="4" style="width:60px"/>
          <input id="edit-weight-${p.id}" type="number" value="${p.weight}"    placeholder="Weight" min="1" max="100" class="prize-edit-weight"/>
        </div>
      </div>
      <div class="prize-actions">
        <button class="btn-icon btn-save"   onclick="saveEdit(${p.id})"    title="Save">✅</button>
        <button class="btn-icon btn-cancel" onclick="cancelEdit(${p.id})"  title="Cancel">❌</button>
      </div>
    </div>`;
}

function startEdit(id) {
  const p = prizes.find(x => x.id === id);
  if (!p) return;
  const row = document.getElementById(`prize-row-${id}`);
  if (row) row.outerHTML = buildEditRow(p);
  document.getElementById(`edit-name-${id}`)?.focus();
}

function cancelEdit(id) {
  const p = prizes.find(x => x.id === id);
  if (!p) return;
  const row = document.getElementById(`prize-row-${id}`);
  if (row) row.outerHTML = buildPrizeRow(p);
}

function saveEdit(id) {
  const name   = document.getElementById(`edit-name-${id}`)?.value.trim();
  const emoji  = document.getElementById(`edit-emoji-${id}`)?.value.trim();
  const weight = parseInt(document.getElementById(`edit-weight-${id}`)?.value) || 10;
  if (!name) { alert("Prize name can't be empty!"); return; }
  const p = prizes.find(x => x.id === id);
  if (!p) return;
  p.name   = name;
  p.emoji  = emoji || "🎁";
  p.weight = Math.max(1, Math.min(100, weight));
  savePrizes();
  const row = document.getElementById(`prize-row-${id}`);
  if (row) row.outerHTML = buildPrizeRow(p);
}

function deletePrize(id) {
  if (!confirm("Delete this prize?")) return;
  prizes = prizes.filter(p => p.id !== id);
  savePrizes();
  renderPrizeList();
}

function addPrize() {
  const name   = document.getElementById("new-prize-name")?.value.trim();
  const emoji  = document.getElementById("new-prize-emoji")?.value.trim();
  const weight = parseInt(document.getElementById("new-prize-weight")?.value) || 10;
  if (!name) {
    document.getElementById("new-prize-name").style.borderColor = "#e74c3c";
    document.getElementById("new-prize-name").focus();
    return;
  }
  document.getElementById("new-prize-name").style.borderColor = "";
  prizes.push({
    id: nextPrizeId++,
    name,
    emoji: emoji || "🎁",
    weight: Math.max(1, Math.min(100, weight)),
  });
  savePrizes();
  document.getElementById("new-prize-name").value  = "";
  document.getElementById("new-prize-emoji").value = "";
  document.getElementById("new-prize-weight").value = "10";
  renderPrizeList();
}

// Enter key on add inputs
["new-prize-name","new-prize-emoji","new-prize-weight"].forEach(id => {
  document.getElementById(id)?.addEventListener("keydown", e => {
    if (e.key === "Enter") addPrize();
  });
});

// =============================================================
// SUPABASE STUB
// =============================================================
async function insertPickToSupabase(entry) {
  try {
    await fetch(`${SUPABASE_URL}/rest/v1/board_picks`, {
      method:"POST",
      headers:{ "Content-Type":"application/json","apikey":SUPABASE_ANON_KEY,"Authorization":`Bearer ${SUPABASE_ANON_KEY}`,"Prefer":"return=minimal" },
      body: JSON.stringify({ board_id:entry.board_id, prize:entry.prize, picked_at:entry.picked_at }),
    });
  } catch(e){ console.error("Supabase:",e); }
}

// =============================================================
// GAME LOOP
// =============================================================
function loop() { update(); draw(); requestAnimationFrame(loop); }

window.addEventListener("DOMContentLoaded", () => { resize(); loop(); });
window.addEventListener("resize", resize);
