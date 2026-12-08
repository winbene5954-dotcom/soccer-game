/* KICKOFF! Pocket Soccer — an original arcade soccer game.
   Top-down 5v5 on a canvas. No external assets, no network.
   Controls: WASD/arrows move · click = run to spot · SPACE shoot · X pass · P pause · R restart · M sound */
"use strict";

const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
const W = 960, H = 600;
const GOAL_H = 150, GOAL_D = 26;                 // goal mouth height / depth
const GOAL_Y0 = (H - GOAL_H) / 2, GOAL_Y1 = (H + GOAL_H) / 2;
const PITCH = { x: 48, y: 40, w: W - 96, h: H - 80 };
const params = new URLSearchParams(location.search);
const MATCH_LEN = Math.max(10, parseInt(params.get("duration") || "120", 10)); // seconds

const $ = (id) => document.getElementById(id);
const els = {
  score: $("score"), clock: $("clock"), menu: $("menu"), goalBanner: $("goalBanner"),
  goalText: $("goalText"), pauseMenu: $("pauseMenu"), fulltime: $("fulltime"),
  ftTitle: $("ftTitle"), ftScore: $("ftScore"), ftVerdict: $("ftVerdict"), ftStats: $("ftStats"),
};

/* ---------------- audio (synthesised, no files) ---------------- */
let audioCtx = null, soundOn = true;
function beep(freq, dur, type, vol, when = 0) {
  if (!soundOn) return;
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const t = audioCtx.currentTime + when;
    const o = audioCtx.createOscillator(), g = audioCtx.createGain();
    o.type = type || "square"; o.frequency.value = freq;
    g.gain.setValueAtTime(vol || 0.08, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(audioCtx.destination);
    o.start(t); o.stop(t + dur);
  } catch (e) { /* audio unavailable — game still works */ }
}
const sfx = {
  kick: () => beep(180, 0.07, "square", 0.07),
  pass: () => beep(320, 0.06, "sine", 0.06),
  bounce: () => beep(120, 0.05, "triangle", 0.05),
  goal: () => { [523, 659, 784, 1047].forEach((f, i) => beep(f, 0.22, "square", 0.09, i * 0.11)); },
  whistle: (n = 1) => { for (let i = 0; i < n; i++) beep(2200, 0.16, "square", 0.06, i * 0.22); },
};

/* ---------------- state ---------------- */
const DIFF = {
  easy:   { aiSpeed: 2.35, aiShotErr: 46, aiReact: 26 },
  normal: { aiSpeed: 2.75, aiShotErr: 32, aiReact: 16 },
  hard:   { aiSpeed: 3.10, aiShotErr: 20, aiReact: 9 },
};
let difficulty = "normal";
let state = "menu";           // menu | playing | paused | goal | fulltime
let timeLeft = MATCH_LEN;
let score = { blue: 0, red: 0 };
let stats = { blueShots: 0, redShots: 0, bluePoss: 0, redPoss: 0 };
let goalTimer = 0, lastScorer = null;
let controlled = null;        // the blue player the human drives
let keys = {};
let mouse = { x: W / 2, y: H / 2 };
let moveTarget = null;
let particles = [];
let kickCooldown = 0;

function makeTeam(side, color, dark) {
  // side: "blue" attacks right (+x), "red" attacks left (-x). 5 players: GK, 2 DEF, 2 ATT.
  const dir = side === "blue" ? 1 : -1;
  const gx = side === "blue" ? PITCH.x + 26 : PITCH.x + PITCH.w - 26;
  const ax = side === "blue" ? PITCH.x + PITCH.w - 90 : PITCH.x + 90;
  const spots = [
    { role: "GK",  x: gx, y: H / 2 },
    { role: "DEF", x: side === "blue" ? PITCH.x + 210 : PITCH.x + PITCH.w - 210, y: H * 0.30 },
    { role: "DEF", x: side === "blue" ? PITCH.x + 210 : PITCH.x + PITCH.w - 210, y: H * 0.70 },
    { role: "ATT", x: ax, y: H * 0.35 },
    { role: "ATT", x: ax, y: H * 0.65 },
  ];
  return spots.map((s, i) => ({
    id: side + i, team: side, role: s.role, color, dark,
    x: s.x, y: s.y, hx: s.x, hy: s.y, vx: 0, vy: 0,
    r: 15, speed: s.role === "GK" ? 3.1 : (side === "blue" ? 3.3 : DIFF[difficulty].aiSpeed),
    hasBall: false, kickWait: 0,
  }));
}

let blue, red, ball;
function resetPositions(kickoffTeam) {
  blue = makeTeam("blue", "#2f7bff", "#174a9e");
  red = makeTeam("red", "#ff4d4d", "#a11f1f");
  ball = { x: W / 2, y: H / 2, vx: 0, vy: 0, r: 9 };
  // kickoff: one attacker stands on the ball
  const taker = (kickoffTeam === "blue" ? blue : red).find((p) => p.role === "ATT");
  taker.x = W / 2 + (kickoffTeam === "blue" ? -26 : 26); taker.y = H / 2;
  taker.hasBall = true;
  ball.x = taker.x; ball.y = taker.y;
  controlled = blue.reduce((a, b) => (dist(a, ball) < dist(b, ball) ? a : b));
  moveTarget = null; particles = [];
}
resetPositions("blue");

function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }
function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
function fmt(t) { const m = Math.floor(t / 60), s = Math.floor(t % 60); return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`; }

/* ---------------- input ---------------- */
window.addEventListener("keydown", (e) => {
  if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", " "].includes(e.key)) e.preventDefault();
  keys[e.key.toLowerCase()] = true;
  if (e.key === " " && state === "playing") shoot();
  if (e.key.toLowerCase() === "x" && state === "playing") passBall();
  if (e.key.toLowerCase() === "p" && (state === "playing" || state === "paused")) togglePause();
  if (e.key.toLowerCase() === "r" && state !== "menu") startMatch();
  if (e.key.toLowerCase() === "m") { soundOn = !soundOn; }
});
window.addEventListener("keyup", (e) => { keys[e.key.toLowerCase()] = false; });
canvas.addEventListener("mousemove", (e) => {
  const r = canvas.getBoundingClientRect();
  mouse.x = (e.clientX - r.left) * (W / r.width);
  mouse.y = (e.clientY - r.top) * (H / r.height);
});
canvas.addEventListener("click", (e) => {
  if (state !== "playing" || !controlled) return;
  const r = canvas.getBoundingClientRect();
  moveTarget = { x: (e.clientX - r.left) * (W / r.width), y: (e.clientY - r.top) * (H / r.height) };
});
document.querySelectorAll(".diff").forEach((b) => b.addEventListener("click", () => {
  document.querySelectorAll(".diff").forEach((x) => x.classList.remove("selected"));
  b.classList.add("selected");
  difficulty = b.dataset.diff;
}));
$("startBtn").addEventListener("click", startMatch);
$("resumeBtn").addEventListener("click", togglePause);
$("restartBtn2").addEventListener("click", startMatch);
$("againBtn").addEventListener("click", startMatch);

function startMatch() {
  score = { blue: 0, red: 0 };
  stats = { blueShots: 0, redShots: 0, bluePoss: 0, redPoss: 0 };
  timeLeft = MATCH_LEN;
  resetPositions("blue");
  state = "playing";
  els.menu.classList.add("hidden"); els.fulltime.classList.add("hidden");
  els.pauseMenu.classList.add("hidden"); els.goalBanner.classList.add("hidden");
  updateHUD();
  sfx.whistle(1);
}
function togglePause() {
  if (state === "playing") { state = "paused"; els.pauseMenu.classList.remove("hidden"); }
  else if (state === "paused") { state = "playing"; els.pauseMenu.classList.add("hidden"); }
}
function endMatch() {
  state = "fulltime";
  sfx.whistle(3);
  els.ftScore.textContent = `${score.blue} – ${score.red}`;
  const win = score.blue > score.red, draw = score.blue === score.red;
  els.ftVerdict.textContent = win ? "🏆 BLUE FC WINS!" : draw ? "🤝 IT'S A DRAW!" : "😤 RED UTD WINS — REMATCH?";
  const poss = stats.bluePoss + stats.redPoss || 1;
  els.ftStats.innerHTML =
    `Shots — Blue ${stats.blueShots} · Red ${stats.redShots}<br>` +
    `Possession — Blue ${Math.round(100 * stats.bluePoss / poss)}% · Red ${Math.round(100 * stats.redPoss / poss)}%<br>` +
    `Difficulty: ${difficulty.toUpperCase()} · Match length ${fmt(MATCH_LEN)}`;
  els.fulltime.classList.remove("hidden");
}

/* ---------------- actions ---------------- */
function shoot() {
  if (!controlled || kickCooldown > 0) return;
  const goalY = clamp(mouse.y, GOAL_Y0 + 14, GOAL_Y1 - 14);
  const dx = PITCH.x + PITCH.w - controlled.x, dy = goalY - controlled.y;
  const d = Math.hypot(dx, dy) || 1;
  const power = 11.5;
  ball.vx = (dx / d) * power; ball.vy = (dy / d) * power;
  controlled.hasBall = false; controlled.kickWait = 18;
  stats.blueShots++; kickCooldown = 14;
  sfx.kick();
}
function passBall() {
  if (!controlled || kickCooldown > 0) return;
  let best = null, bestScore = -1;
  for (const t of blue) {
    if (t === controlled) continue;
    // prefer teammates ahead (towards red goal) and open (far from red players)
    const fwd = (t.x - controlled.x) / PITCH.w;
    const nearestRed = Math.min(...red.map((r) => dist(t, r)));
    const s = fwd * 1.4 + nearestRed / 400 + (t.role === "ATT" ? 0.3 : 0);
    if (s > bestScore) { bestScore = s; best = t; }
  }
  if (!best) return;
  const dx = best.x - controlled.x, dy = best.y - controlled.y;
  const d = Math.hypot(dx, dy) || 1;
  ball.vx = (dx / d) * 7.5; ball.vy = (dy / d) * 7.5;
  controlled.hasBall = false; controlled.kickWait = 14;
  kickCooldown = 12; sfx.pass();
}
function celebrate(team) {
  state = "goal";
  goalTimer = 150; // ~2.5s at 60fps
  lastScorer = team;
  els.goalText.textContent = team === "blue"
    ? `BLUE FC scores! ${score.blue} – ${score.red}` : `RED UTD scores! ${score.blue} – ${score.red}`;
  els.goalBanner.classList.remove("hidden");
  for (let i = 0; i < 90; i++) {
    particles.push({
      x: W / 2 + (Math.random() - 0.5) * 300, y: H / 2 + (Math.random() - 0.5) * 120,
      vx: (Math.random() - 0.5) * 6, vy: -Math.random() * 5 - 1,
      c: ["#ffc93c", "#2f7bff", "#ff4d4d", "#7ee787", "#ffffff"][i % 5],
      life: 70 + Math.random() * 40,
    });
  }
  sfx.goal();
}

/* ---------------- AI ---------------- */
let aiTick = 0;
function aiMove(p, tx, ty, speedMul = 1) {
  const dx = tx - p.x, dy = ty - p.y, d = Math.hypot(dx, dy);
  if (d < 4) return;
  const s = p.speed * speedMul;
  p.vx = (dx / d) * s; p.vy = (dy / d) * s;
}
function aiThink() {
  aiTick++;
  const d = DIFF[difficulty];
  const ballOwner = [...blue, ...red].find((p) => p.hasBall);
  const redHas = ballOwner && ballOwner.team === "red";
  for (const p of red) {
    if (p.kickWait > 0) { p.kickWait--; }
    const homeX = p.hx, homeY = p.hy;
    if (p.role === "GK") {
      // track the ball along the goal line, rush out only if it is very close
      const tY = clamp(ball.y, GOAL_Y0 + 10, GOAL_Y1 - 10);
      if (ball.x > PITCH.x + PITCH.w - 190 && Math.abs(ball.y - H / 2) < 130) aiMove(p, ball.x - 20, ball.y);
      else aiMove(p, homeX, tY, 1.15);
      continue;
    }
    if (redHas && ballOwner === p) {
      // dribble towards the blue goal, shoot when close
      const gx = PITCH.x, gy = clamp(p.y + (Math.random() - 0.5) * 30, GOAL_Y0 + 12, GOAL_Y1 - 12);
      aiMove(p, gx + 60, p.y < H / 2 ? p.y + 30 : p.y - 30);
      if (p.x < PITCH.x + 300) {
        const err = (Math.random() - 0.5) * d.aiShotErr * 2;
        const dx = gx - p.x, dy = (H / 2 + err) - p.y, dd = Math.hypot(dx, dy) || 1;
        ball.vx = (dx / dd) * 11; ball.vy = (dy / dd) * 11;
        p.hasBall = false; p.kickWait = 20; stats.redShots++;
        sfx.kick();
      }
    } else if (redHas) {
      // support run: spread upfield
      aiMove(p, homeX + 120, homeY, 0.7);
    } else if (aiTick % d.aiReact === 0 || p.chase) {
      // chase the ball with the nearest red, others fall back to shape
      const nearest = red.filter((q) => q.role !== "GK")
        .reduce((a, b) => (dist(a, ball) < dist(b, ball) ? a : b));
      if (p === nearest) { p.chase = true; aiMove(p, ball.x, ball.y); }
      else { p.chase = false; aiMove(p, homeX, homeY, 0.8); }
    } else if (p.chase) {
      aiMove(p, ball.x, ball.y);
    } else {
      aiMove(p, homeX, homeY, 0.8);
    }
  }
  // blue GK: same tracking logic, no AI thinking needed
  const gk = blue.find((p) => p.role === "GK");
  if (gk) {
    const tY = clamp(ball.y, GOAL_Y0 + 10, GOAL_Y1 - 10);
    if (ball.x < PITCH.x + 190 && Math.abs(ball.y - H / 2) < 130) aiMove(gk, ball.x + 20, ball.y);
    else aiMove(gk, gk.hx, tY, 1.15);
  }
}

/* ---------------- update ---------------- */
function update(dt) {
  if (state === "goal") {
    goalTimer -= dt * 60;
    updateParticles();
    if (goalTimer <= 0) {
      els.goalBanner.classList.add("hidden");
      resetPositions(lastScorer === "blue" ? "red" : "blue");
      state = "playing";
    }
    return;
  }
  if (state !== "playing") return;

  timeLeft -= dt;
  if (timeLeft <= 0) { timeLeft = 0; updateHUD(); endMatch(); return; }
  if (timeLeft <= 10) els.clock.classList.add("low"); else els.clock.classList.remove("low");
  if (kickCooldown > 0) kickCooldown--;

  // --- human control ---
  if (controlled) {
    let mx = 0, my = 0;
    if (keys["a"] || keys["arrowleft"]) mx -= 1;
    if (keys["d"] || keys["arrowright"]) mx += 1;
    if (keys["w"] || keys["arrowup"]) my -= 1;
    if (keys["s"] || keys["arrowdown"]) my += 1;
    if (mx || my) { moveTarget = null; }
    else if (moveTarget) {
      const dx = moveTarget.x - controlled.x, dy = moveTarget.y - controlled.y;
      if (Math.hypot(dx, dy) > 8) { mx = dx / Math.hypot(dx, dy); my = dy / Math.hypot(dx, dy); }
      else moveTarget = null;
    }
    const m = Math.hypot(mx, my) || 1;
    const sp = controlled.hasBall ? controlled.speed * 0.92 : controlled.speed;
    controlled.vx = (mx / m) * sp; controlled.vy = (my / m) * sp;
  }

  // --- off-ball blue players drift back to shape ---
  for (const p of blue) {
    if (p === controlled || p.role === "GK") continue;
    if (p.kickWait > 0) p.kickWait--;
    const owner = [...blue, ...red].find((q) => q.hasBall);
    if (owner && owner.team === "blue") aiMove(p, p.hx + 90, p.hy, 0.75); // push up in attack
    else aiMove(p, p.hx, p.hy, 0.8);
  }
  aiThink();

  // --- integrate players ---
  for (const p of [...blue, ...red]) {
    p.x = clamp(p.x + p.vx, PITCH.x + 10, PITCH.x + PITCH.w - 10);
    p.y = clamp(p.y + p.vy, PITCH.y + 10, PITCH.y + PITCH.h - 10);
    p.vx *= 0.75; p.vy *= 0.75; // snappy arcade stop
  }

  // --- ball: owner dribbles, else physics ---
  const owner = [...blue, ...red].find((p) => p.hasBall);
  if (owner) {
    ball.x = owner.x + (owner.team === "blue" ? 16 : -16);
    ball.y = owner.y + 4;
    ball.vx = 0; ball.vy = 0;
    if (owner.team === "blue") stats.bluePoss += dt; else stats.redPoss += dt;
  } else {
    ball.x += ball.vx; ball.y += ball.vy;
    ball.vx *= 0.985; ball.vy *= 0.985;
    if (Math.hypot(ball.vx, ball.vy) < 0.15) { ball.vx = 0; ball.vy = 0; }
  }

  // --- ball vs walls (bounce off top/bottom, goals at the ends) ---
  if (ball.y < PITCH.y + ball.r) { ball.y = PITCH.y + ball.r; ball.vy = Math.abs(ball.vy) * 0.7; sfx.bounce(); }
  if (ball.y > PITCH.y + PITCH.h - ball.r) { ball.y = PITCH.y + PITCH.h - ball.r; ball.vy = -Math.abs(ball.vy) * 0.7; sfx.bounce(); }

  // --- goals ---
  if (ball.x < PITCH.x - 4 && ball.y > GOAL_Y0 && ball.y < GOAL_Y1) { score.red++; updateHUD(); celebrate("red"); return; }
  if (ball.x > PITCH.x + PITCH.w + 4 && ball.y > GOAL_Y0 && ball.y < GOAL_Y1) { score.blue++; updateHUD(); celebrate("blue"); return; }
  if (ball.x < PITCH.x + ball.r && !(ball.y > GOAL_Y0 && ball.y < GOAL_Y1)) { ball.x = PITCH.x + ball.r; ball.vx = Math.abs(ball.vx) * 0.7; sfx.bounce(); }
  if (ball.x > PITCH.x + PITCH.w - ball.r && !(ball.y > GOAL_Y0 && ball.y < GOAL_Y1)) { ball.x = PITCH.x + PITCH.w - ball.r; ball.vx = -Math.abs(ball.vx) * 0.7; sfx.bounce(); }

  // --- player vs ball: steal / dribble / tackle ---
  if (!owner) {
    for (const p of [...blue, ...red]) {
      if (p.kickWait > 0) continue;
      if (dist(p, ball) < p.r + ball.r + 2) {
        // loose ball: nearest player takes it if it is slow enough, else deflect
        if (Math.hypot(ball.vx, ball.vy) < 5.5) { p.hasBall = true; }
        else { ball.vx += (ball.x - p.x) * 0.06; ball.vy += (ball.y - p.y) * 0.06; }
        break;
      }
    }
  } else {
    // opponents can tackle the carrier
    for (const p of [...blue, ...red]) {
      if (p === owner || p.kickWait > 0) continue;
      if (dist(p, owner) < p.r + owner.r - 2) {
        owner.hasBall = false;
        ball.x = owner.x; ball.y = owner.y;
        ball.vx = (owner.x - p.x) * 0.35; ball.vy = (owner.y - p.y) * 0.35;
        p.kickWait = 16; owner.kickWait = 16;
        sfx.kick();
        break;
      }
    }
  }

  // --- auto-switch control to the blue closest to the ball ---
  if (state === "playing") {
    const best = blue.filter((p) => p.role !== "GK")
      .reduce((a, b) => (dist(a, ball) < dist(b, ball) ? a : b));
    if (best !== controlled) controlled = best;
  }
  updateParticles();
  updateHUD();
}

function updateParticles() {
  for (const pt of particles) { pt.x += pt.vx; pt.y += pt.vy; pt.vy += 0.12; pt.life--; }
  particles = particles.filter((pt) => pt.life > 0);
}

function updateHUD() {
  els.score.textContent = `${score.blue} – ${score.red}`;
  els.clock.textContent = fmt(Math.max(0, timeLeft));
}

/* ---------------- draw ---------------- */
function draw() {
  // pitch stripes
  for (let i = 0; i < 8; i++) {
    ctx.fillStyle = i % 2 ? "#2a8f47" : "#31994f";
    ctx.fillRect(PITCH.x + (i * PITCH.w) / 8, PITCH.y, PITCH.w / 8, PITCH.h);
  }
  ctx.strokeStyle = "rgba(255,255,255,.85)"; ctx.lineWidth = 3;
  ctx.strokeRect(PITCH.x, PITCH.y, PITCH.w, PITCH.h);
  ctx.beginPath(); ctx.moveTo(W / 2, PITCH.y); ctx.lineTo(W / 2, PITCH.y + PITCH.h); ctx.stroke();
  ctx.beginPath(); ctx.arc(W / 2, H / 2, 70, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = "#fff";
  ctx.beginPath(); ctx.arc(W / 2, H / 2, 5, 0, Math.PI * 2); ctx.fill();
  // penalty boxes
  ctx.strokeRect(PITCH.x, H / 2 - 105, 110, 210);
  ctx.strokeRect(PITCH.x + PITCH.w - 110, H / 2 - 105, 110, 210);
  ctx.strokeRect(PITCH.x, H / 2 - 60, 52, 120);
  ctx.strokeRect(PITCH.x + PITCH.w - 52, H / 2 - 60, 52, 120);
  // goals
  ctx.fillStyle = "#e8e8e8";
  ctx.fillRect(PITCH.x - GOAL_D, GOAL_Y0, GOAL_D, GOAL_H);
  ctx.fillRect(PITCH.x + PITCH.w, GOAL_Y0, GOAL_D, GOAL_H);
  ctx.strokeStyle = "#fff";
  ctx.strokeRect(PITCH.x - GOAL_D, GOAL_Y0, GOAL_D, GOAL_H);
  ctx.strokeRect(PITCH.x + PITCH.w, GOAL_Y0, GOAL_D, GOAL_H);
  ctx.strokeStyle = "rgba(0,0,0,.18)"; ctx.lineWidth = 1;
  for (let y = GOAL_Y0 + 12; y < GOAL_Y1; y += 14) {
    ctx.beginPath(); ctx.moveTo(PITCH.x - GOAL_D, y); ctx.lineTo(PITCH.x, y); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(PITCH.x + PITCH.w, y); ctx.lineTo(PITCH.x + PITCH.w + GOAL_D, y); ctx.stroke();
  }
  // move target marker
  if (moveTarget && state === "playing") {
    ctx.strokeStyle = "#ffc93c"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(moveTarget.x, moveTarget.y, 10, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(moveTarget.x - 14, moveTarget.y); ctx.lineTo(moveTarget.x + 14, moveTarget.y);
    ctx.moveTo(moveTarget.x, moveTarget.y - 14); ctx.lineTo(moveTarget.x, moveTarget.y + 14); ctx.stroke();
  }
  // players
  for (const p of [...red, ...blue]) {
    ctx.beginPath(); ctx.arc(p.x, p.y + 4, p.r, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(0,0,0,.25)"; ctx.fill();
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
    ctx.fillStyle = p.color; ctx.fill();
    ctx.lineWidth = 2.5; ctx.strokeStyle = p.dark; ctx.stroke();
    if (p === controlled && state === "playing") {
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r + 6, 0, Math.PI * 2);
      ctx.strokeStyle = "#ffc93c"; ctx.lineWidth = 3; ctx.stroke();
    }
    ctx.fillStyle = "#fff"; ctx.font = "bold 12px sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(p.role === "GK" ? "GK" : p.id.replace("blue", "B").replace("red", "R"), p.x, p.y + 0.5);
  }
  // ball
  ctx.beginPath(); ctx.arc(ball.x, ball.y + 3, ball.r, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(0,0,0,.3)"; ctx.fill();
  ctx.beginPath(); ctx.arc(ball.x, ball.y, ball.r, 0, Math.PI * 2);
  ctx.fillStyle = "#fff"; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = "#222"; ctx.stroke();
  ctx.fillStyle = "#222";
  ctx.beginPath(); ctx.arc(ball.x - 2, ball.y - 2, 2.5, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(ball.x + 3, ball.y + 3, 2, 0, Math.PI * 2); ctx.fill();
  // confetti
  for (const pt of particles) {
    ctx.fillStyle = pt.c;
    ctx.fillRect(pt.x, pt.y, 6, 6);
  }
  // idle attract mode: gentle ball bob on the menu
  if (state === "menu") {
    ctx.fillStyle = "rgba(0,0,0,.25)";
    ctx.fillRect(0, 0, W, H);
  }
}

/* ---------------- main loop ---------------- */
let last = performance.now();
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  update(dt);
  draw();
  requestAnimationFrame(loop);
}
updateHUD();
requestAnimationFrame(loop);

/* Test/debug hooks (used by the automated play-test; harmless in play) */
window.__game = {
  get state() { return state; },
  get score() { return { ...score }; },
  get timeLeft() { return timeLeft; },
  get ball() { return { ...ball }; },
  get controlled() { return controlled ? { x: controlled.x, y: controlled.y, team: controlled.team } : null; },
  start: startMatch,
  goal(team) { if (state === "playing") { score[team]++; updateHUD(); celebrate(team); } },
  endMatch() { if (state === "playing") { timeLeft = 0; updateHUD(); endMatch(); } },
  setBall(x, y, vx, vy) {
    const owner = [...blue, ...red].find((p) => p.hasBall);
    if (owner) owner.hasBall = false;
    ball.x = x; ball.y = y; ball.vx = vx || 0; ball.vy = vy || 0;
  },
};
