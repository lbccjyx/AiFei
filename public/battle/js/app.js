// App wiring for Commander Mode: setup, fixed-timestep loop, battlefield HUD,
// the command panel, and the player's clicks on the field.

import { createBattle, step, teamStats, TIME_LIMIT } from './sim.js';
import { randomSeed } from './rng.js';
import { HOSTS, hostCompanies } from './gen.js';
import { heraldryShapes } from './heraldry.js';
import { Renderer } from './render.js';
import { SoundEngine } from './audio.js';
import { Commander, CORPS, CORPS_META, ORDERS, CORPS_ORDERS, corpsOf } from './commander.js';

const STEP = 1 / 60;
const MAX_STEPS_PER_FRAME = 240;
const SPEEDS = [0.5, 1, 2, 4];
const SIDE_HUE = { blue: 208, red: 352 };
const ORDER_KEYS = ['advance', 'charge', 'hold', 'withdraw', 'follow', 'focus', 'flank'];
const CORPS_ICON = { infantry: 'spear', archers: 'bow', cavalry: 'horse' };

const $ = (id) => document.getElementById(id);
const el = {
  canvas: $('view'), hud: $('hud'), teams: $('teams'), field: $('field'), clock: $('clock'),
  feed: $('feed'), command: $('command'), corps: $('corps'), orders: $('orders'), hint: $('cmd-hint'),
  banner: $('banner'), bannerStats: $('banner-stats'), bannerLine: $('banner-line'),
  pause: $('btn-pause'), speed: $('btn-speed'), sound: $('btn-sound'), next: $('btn-next'),
  setup: $('setup'), sidePick: $('side-pick'), hostPick: $('host-pick'), mustered: $('mustered'), start: $('start'),
  again: $('btn-again'), camp: $('btn-camp'),
  touchbar: $('touchbar'), touchStatus: $('touch-status'), touchClear: $('touch-clear'),
  marquee: $('marquee'),
};

// Phones and tablets command by gesture: no panel, box-select then tap. Desktop keeps
// the command panel. ?touch forces the gesture layer (used by the headless checks).
const params = new URLSearchParams(location.search);
const coarse = window.matchMedia('(pointer: coarse)').matches ||
  (navigator.maxTouchPoints > 0 && window.innerWidth < 820) ||
  params.has('touch');
if (coarse) document.body.classList.add('touch');

const renderer = new Renderer(el.canvas);
const sound = new SoundEngine();

const game = {
  state: null,
  cmd: null,
  side: 'blue',
  host: 'battle',
  paused: false,
  speedIndex: 1,
  endTimer: 0,
  over: false,
};

let acc = 0;
let hudTimer = 0;
let logSeen = 0;
let last = performance.now();

// --- helpers -----------------------------------------------------------------

function hex(seed) {
  return seed.toString(16).padStart(8, '0');
}
function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}
function mmss(t) {
  const s = Math.floor(t);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}
function useIcon(button, name) {
  button.querySelector('use').setAttribute('href', `#i-${name}`);
}

function shieldSvg(team, where = 'h') {
  const her = team.heraldry;
  const id = `clip-${where}-${team.index}`;
  const polys = heraldryShapes(her.pattern)
    .map((poly) => `<polygon points="${poly.map(([u, v]) => `${u * 20 + 2},${v * 24 + 2}`).join(' ')}" fill="${her.metal}"/>`)
    .join('');
  const outline = 'M2 2h20v10c0 7-5 11.5-10 14C7 23.5 2 19 2 12z';
  return `<svg class="shield" viewBox="0 0 24 28" aria-hidden="true">
    <clipPath id="${id}"><path d="${outline}"/></clipPath>
    <g clip-path="url(#${id})"><rect width="24" height="28" fill="${her.field}"/>${polys}</g>
    <path d="${outline}" fill="none" stroke="rgba(0,0,0,0.6)" stroke-width="1.2"/></svg>`;
}

// --- setup screen --------------------------------------------------------------

function renderSetup() {
  el.hostPick.innerHTML = Object.entries(HOSTS).map(([key, host]) => `
    <button data-host="${key}" aria-pressed="${key === game.host}">
      <b>${escapeHtml(host.name)}</b>
      <small>${escapeHtml(host.blurb)}</small>
    </button>`).join('');
  syncSetup();
}

function syncSetup() {
  for (const b of el.sidePick.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.side === game.side));
  for (const b of el.hostPick.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.host === game.host));
  const counts = {};
  for (const c of hostCompanies(game.host)) counts[c.type] = (counts[c.type] ?? 0) + c.count;
  const parts = [
    `<span>步兵 <i>${(counts.spear ?? 0) + (counts.sword ?? 0)}</i></span>`,
    `<span>弓箭手 <i>${counts.archer ?? 0}</i></span>`,
    `<span>骑兵 <i>${counts.cavalry ?? 0}</i></span>`,
  ];
  el.mustered.innerHTML = `<span>你的军团</span>${parts.join('')}<span>· 敌方相同</span>`;
}

function showSetup() {
  game.paused = true;
  el.setup.hidden = false;
  el.command.hidden = true;
  el.touchbar.hidden = true;
  el.banner.hidden = true;
  renderer.topInset = 60;
  renderer.bottomInset = 60;
  renderer.resize();
}

// --- starting a battle ---------------------------------------------------------

// The army the bead mine sent over, if any. Cleared in the mine, spent here.
function readCampaign() {
  try {
    const raw = sessionStorage.getItem('gb.army.v1');
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (!data || !Array.isArray(data.companies) || !data.companies.length) return null;
    if (!data.garrison || !Array.isArray(data.garrison.companies)) return null;
    return data;
  } catch {
    return null;
  }
}

function startBattle({ seed = randomSeed(), side = game.side, host = game.host, campaign = game.campaign ?? null } = {}) {
  game.side = side;
  game.host = host;
  game.campaign = campaign;
  // No "restart this battle" in a campaign: the only way on is back through the mine.
  el.next.hidden = !!campaign;
  const playerCompanies = campaign ? campaign.companies : hostCompanies(host);
  const enemyCompanies = campaign ? campaign.garrison.companies : hostCompanies(host);
  const blue = { hue: SIDE_HUE.blue, doctrine: 'Combined Arms', companies: playerCompanies };
  const red = { hue: SIDE_HUE.red, doctrine: 'Combined Arms', companies: enemyCompanies };
  const playerTeam = side === 'red' ? 1 : 0;
  // Portrait screens get a battle that runs up and down the screen, with the player's
  // host at the bottom, so both armies fit above the command panel.
  const portrait = window.innerHeight > window.innerWidth * 1.15;
  const angle0 = portrait
    ? (playerTeam === 0 ? Math.PI / 2 : -Math.PI / 2)
    : Math.PI;

  const state = createBattle(seed, {
    gen: { teams: [blue, red], angle0, dist: portrait ? 300 : undefined },
    playerTeam,
  });

  game.state = state;
  game.cmd = new Commander(state);
  game.over = false;
  game.endTimer = 0;
  game.tip = coarse ? '框选你的军团 · 它们不会自行行动' : '';
  acc = 0;
  logSeen = 0;

  renderer.playerTeam = playerTeam;
  renderer.selected = null;
  renderer.hover = null;
  renderer.reset(state);

  el.setup.hidden = true;
  el.banner.hidden = true;
  el.command.hidden = coarse;
  el.touchbar.hidden = true;
  el.feed.replaceChildren();
  el.field.textContent = campaign
    ? `第 ${campaign.level + 1} 关 · ${campaign.levelName}`
    : `Battle of ${state.place}`;

  buildTeams();
  buildCommand();
  layout();
  setPaused(false);
  refreshCommand();
  updateHud();
  history.replaceState(null, '', `#seed=${hex(seed)}&side=${side}&host=${host}`);
}

// --- HUD -----------------------------------------------------------------------

function buildTeams() {
  const st = game.state;
  el.teams.innerHTML = st.teams.map((t) => `
    <div class="team${t.index === st.playerTeam ? ' you' : ''}" style="--c:${t.color}" data-team="${t.index}">
      <div class="name">${shieldSvg(t)}<span>${escapeHtml(t.name)}</span><em class="tag">${t.index === st.playerTeam ? '你' : 'AI'}</em></div>
      <div class="sub"><span>${escapeHtml(t.doctrine)}</span><span class="count"></span></div>
      <div class="bar"><i></i></div>
    </div>`).join('');
}

function updateHud() {
  const st = game.state;
  if (!st) return;
  const stats = teamStats(st);
  for (const s of stats) {
    const node = el.teams.querySelector(`[data-team="${s.team.index}"]`);
    if (!node) continue;
    node.querySelector('.count').textContent = `${s.alive}/${s.total} 人`;
    node.querySelector('.bar > i').style.width = `${(s.strength * 100).toFixed(1)}%`;
    node.classList.toggle('out', s.alive === 0);
  }
  const left = Math.max(0, TIME_LIMIT - Math.floor(st.time));
  el.clock.textContent = mmss(st.time) + (left < 40 && !st.over ? ` · 夜幕 ${left}s` : '');

  while (logSeen < st.log.length) {
    const e = st.log[logSeen++];
    if (e.type === 'rout') pushFeed(`${e.name} 溃散`, e.team);
    else if (e.type === 'destroyed') pushFeed(`${e.name} 全军覆没`, e.team);
  }
}

function pushFeed(text, teamIndex) {
  if (!game.state) return;
  const li = document.createElement('li');
  li.style.setProperty('--c', game.state.teams[teamIndex].color);
  const v = document.createElement('span');
  v.className = 'v';
  v.textContent = text;
  li.append(v);
  el.feed.append(li);
  while (el.feed.children.length > 5) el.feed.firstElementChild.remove();
}

// --- command panel ---------------------------------------------------------------

function buildCommand() {
  el.corps.innerHTML = CORPS.map((c) => `
    <button class="corps-card" data-corps="${c}" aria-pressed="false">
      <svg class="icon" aria-hidden="true"><use href="#i-${CORPS_ICON[c]}"/></svg>
      <span class="c-body">
        <span class="c-name">${CORPS_META[c].label}<em>${CORPS_META[c].en}</em></span>
        <span class="c-order">自由作战</span>
      </span>
      <span class="c-men">0</span>
    </button>`).join('');

  el.orders.innerHTML = ORDER_KEYS.map((k) => `
    <button class="order" data-order="${k}" aria-pressed="false">
      <b>${ORDERS[k].label}</b><small>${ORDERS[k].en}</small>
    </button>`).join('');
}

// Live readout for a company that is pressing an attack on a named enemy company.
// Archers out of bow range get the distance spelled out, so "集火" never looks inert.
function focusStatus(cmd) {
  const st = game.state;
  if (!st) return '';
  const reg = cmd.selectedRegiments().find((r) => r.order.targetId != null);
  if (!reg) return '';
  const target = st.regiments[reg.order.targetId];
  if (!target || target.alive === 0) return '';
  const label = ORDERS[reg.order.type]?.label ?? '集火';
  // A block fighting hand to hand cannot loose volleys, whatever the order says.
  if (reg.type === 'archer' && reg.engaged > 0.25) return `${label} → ${target.name} · 近战中`;
  const range = reg.design.ranged?.range;
  if (range) {
    const dist = Math.hypot(target.cx - reg.cx, target.cy - reg.cy);
    if (dist > range) return `${label} → ${target.name} · 超出射程 ${Math.round(dist)}/${Math.round(range)}`;
  }
  return `${label} → ${target.name}`;
}

function refreshCommand() {
  const cmd = game.cmd;
  if (!cmd) return;
  cmd.prune();
  const selected = cmd.selectedRegiments();
  for (const card of el.corps.querySelectorAll('.corps-card')) {
    const s = cmd.status(card.dataset.corps);
    card.setAttribute('aria-pressed', String(s.selected));
    card.disabled = !s.alive;
    card.querySelector('.c-order').textContent = s.breaking ? '溃散' : s.label;
    card.querySelector('.c-men').textContent = s.men;
    card.title = `${CORPS_META[s.corps].label} · ${s.men}/${s.total} 人`;
  }
  const allowed = new Set();
  for (const r of selected) for (const k of CORPS_ORDERS[corpsOf(r.type)]) allowed.add(k);
  for (const btn of el.orders.querySelectorAll('.order')) {
    const k = btn.dataset.order;
    btn.disabled = !selected.length || !allowed.has(k);
    btn.setAttribute('aria-pressed', String(cmd.armed === k));
  }
  const label = selected.length ? cmd.describeSelection() : '';
  el.hint.textContent = focusStatus(cmd) || cmd.lastMessage ||
    (selected.length ? `${label}：选择命令` : '你的军团不会自行行动 · 点选后下令');
  el.hint.classList.toggle('armed', !!cmd.armed);
  renderer.selected = cmd.selected;
  renderer.armed = cmd.armed;
  refreshTouchbar(cmd, selected);
}

// Phone equivalent of the command panel: one line, bottom left, plus a clear button.
function refreshTouchbar(cmd, selected) {
  if (!coarse) {
    el.touchbar.hidden = true;
    return;
  }
  if (!selected.length) {
    // Until the first selection, say out loud that this army will not move by itself.
    if (game.tip) {
      el.touchbar.hidden = false;
      el.touchStatus.textContent = game.tip;
    } else {
      el.touchbar.hidden = true;
    }
    return;
  }
  game.tip = '';
  const men = selected.reduce((n, r) => n + r.alive, 0);
  const order = selected[0].order.type;
  const fs = focusStatus(cmd);
  // One line on a phone: the order in progress matters more than the head-count.
  let text;
  if (fs) text = fs;
  else if (order !== 'free') text = `${ORDERS[order]?.label ?? ''} · ${men} 人`;
  else text = `${cmd.describeSelection()} ${men} 人`;
  el.touchbar.hidden = false;
  el.touchStatus.textContent = text;
}

// --- field input: desktop clicks, or touch gestures --------------------------------

let press = null; // an in-flight touch: tap, or press-and-hold to box-select

function drawMarquee(x0, y0, x1, y1) {
  el.marquee.hidden = false;
  el.marquee.style.left = `${Math.min(x0, x1)}px`;
  el.marquee.style.top = `${Math.min(y0, y1)}px`;
  el.marquee.style.width = `${Math.abs(x1 - x0)}px`;
  el.marquee.style.height = `${Math.abs(y1 - y0)}px`;
}

// Everything the box touches belongs to the army: one man of a company is enough.
function boxSelect(x0, y0, x1, y1) {
  const st = game.state;
  const cmd = game.cmd;
  const a = renderer.screenToWorld(x0, y0);
  const b = renderer.screenToWorld(x1, y1);
  const left = Math.min(a.x, b.x), right = Math.max(a.x, b.x);
  const top = Math.min(a.y, b.y), bottom = Math.max(a.y, b.y);
  const ids = [];
  for (const reg of st.regiments) {
    if (reg.team !== st.playerTeam || !reg.alive || reg.routed) continue;
    if (reg.soldiers.some((s) => s.alive && s.x >= left && s.x <= right && s.y >= top && s.y <= bottom)) ids.push(reg.id);
  }
  if (ids.length) {
    cmd.selectIds(ids);
    sound.command();
  } else {
    cmd.clearSelection();
  }
}

const tapAt = (x, y) => {
  const st = game.state;
  const cmd = game.cmd;
  const reg = renderer.pick(st, x, y);
  if (reg && reg.alive > 0 && reg.team === st.playerTeam) {
    // Tapping a selected company keeps the group; tapping a new one picks its corps.
    if (!cmd.isSelected(reg)) cmd.select(corpsOf(reg.type));
    return;
  }
  if (reg && reg.alive > 0) {
    if (cmd.selected.size) {
      cmd.attack(reg);
      sound.command();
    }
    return;
  }
  if (cmd.selected.size) {
    const p = renderer.screenToWorld(x, y);
    if (cmd.moveTo(p.x, p.y).ok) sound.command();
  }
};

// One place to end a touch gesture, whichever event reports it.
function finishPress(x, y) {
  if (!press) return;
  clearTimeout(press.timer);
  const p = press;
  press = null;
  el.marquee.hidden = true;
  const ex = Number.isFinite(x) ? x : p.x;
  const ey = Number.isFinite(y) ? y : p.y;
  const w = Math.abs(ex - p.x0), h = Math.abs(ey - p.y0);
  if (p.marquee && (w > 12 || h > 12)) boxSelect(p.x0, p.y0, ex, ey);
  else if (p.moved <= 14) tapAt(ex, ey);
  refreshCommand();
}

el.canvas.addEventListener('contextmenu', (e) => e.preventDefault());

el.canvas.addEventListener('pointerdown', (e) => {
  const st = game.state;
  if (!st || st.over) return;
  sound.unlock();
  wakeUi();

  if (coarse) {
    if (press) return; // one finger at a time
    press = { x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, moved: 0, marquee: false, timer: 0 };
    el.canvas.setPointerCapture?.(e.pointerId);
    press.timer = setTimeout(() => {
      if (!press) return;
      press.marquee = true;
      drawMarquee(press.x0, press.y0, press.x, press.y);
    }, 170);
    return;
  }

  const reg = renderer.pick(st, e.clientX, e.clientY);
  const cmd = game.cmd;

  if (cmd.armed) {
    if (!reg) {
      cmd.lastMessage = '点一个军团作为目标';
      refreshCommand();
      return;
    }
    const res = cmd.aim(reg);
    if (res.ok) {
      sound.command();
      pushFeed(cmd.lastMessage, st.playerTeam);
    }
    cmd.lastMessage = res.message ?? cmd.lastMessage;
    refreshCommand();
    return;
  }

  if (reg && reg.team === st.playerTeam && reg.alive > 0) {
    const corps = corpsOf(reg.type);
    if (cmd.status(corps).selected) cmd.clearSelection();
    else cmd.select(corps);
  } else {
    cmd.clearSelection();
  }
  refreshCommand();
});

el.canvas.addEventListener('pointermove', (e) => {
  const st = game.state;
  if (!st) return;
  if (coarse) {
    if (!press) return;
    press.x = e.clientX;
    press.y = e.clientY;
    press.moved = Math.max(press.moved, Math.hypot(press.x - press.x0, press.y - press.y0));
    if (press.marquee) drawMarquee(press.x0, press.y0, press.x, press.y);
    return;
  }
  const reg = renderer.pick(st, e.clientX, e.clientY);
  renderer.hover = reg && reg.alive ? reg : null;
  const friendly = reg && reg.team === st.playerTeam;
  el.canvas.style.cursor = game.cmd?.armed ? (reg ? 'crosshair' : 'default') : friendly ? 'pointer' : 'default';
});

el.canvas.addEventListener('pointerup', (e) => {
  if (!coarse) return;
  finishPress(e.clientX, e.clientY);
});

// Some touch stacks end the gesture with touchend without a pointerup; treat it as the
// same release rather than dropping the player's order on the floor.
el.canvas.addEventListener('touchend', (e) => {
  if (!coarse || !press) return;
  const t = e.changedTouches?.[0];
  finishPress(t ? t.clientX : press.x, t ? t.clientY : press.y);
}, { passive: true });

el.canvas.addEventListener('pointercancel', () => {
  if (!press) return;
  clearTimeout(press.timer);
  press = null;
  el.marquee.hidden = true;
});

el.canvas.addEventListener('pointerleave', () => {
  renderer.hover = null;
  el.canvas.style.cursor = 'default';
});

el.touchClear.addEventListener('click', () => {
  if (!game.cmd) return;
  game.cmd.clearSelection();
  refreshCommand();
});

el.corps.addEventListener('click', (e) => {
  const card = e.target.closest('.corps-card');
  if (!card || !game.cmd) return;
  const corps = card.dataset.corps;
  if (game.cmd.status(corps).selected) game.cmd.clearSelection();
  else game.cmd.select(corps);
  game.cmd.lastMessage = '';
  refreshCommand();
});

el.orders.addEventListener('click', (e) => {
  const btn = e.target.closest('.order');
  if (!btn || !game.cmd || btn.disabled) return;
  const res = game.cmd.order(btn.dataset.order);
  if (res.armed) sound.command();
  else if (res.ok) {
    sound.command();
    pushFeed(game.cmd.lastMessage, game.state.playerTeam);
  }
  refreshCommand();
});

// --- loop --------------------------------------------------------------------------

function frame(now) {
  const realDt = Math.min(0.1, (now - last) / 1000);
  last = now;
  const st = game.state;
  let simDt = 0;

  if (st && !game.paused && !game.over) {
    acc += realDt * SPEEDS[game.speedIndex];
    let steps = 0;
    while (acc >= STEP && steps < MAX_STEPS_PER_FRAME) {
      step(st, STEP);
      sound.ingest(st.events, renderer);
      renderer.ingest(st.events);
      acc -= STEP;
      simDt += STEP;
      steps++;
      if (st.over) break;
    }
    if (steps === MAX_STEPS_PER_FRAME) acc = 0;
    if (game.cmd) game.cmd.tick(realDt);

    if (st.over && !game.over) {
      game.over = true;
      game.endTimer = 0;
      sound.fanfare(st.winner?.index === st.playerTeam);
    }
  }

  if (st && game.over) {
    game.endTimer += realDt;
    if (game.endTimer > 1.1 && el.banner.hidden) showResult();
  }

  if (st) {
    renderer.cameraLocked = !!press;
    renderer.update(st, simDt, realDt);
    renderer.draw(st);
  }

  hudTimer -= realDt;
  if (hudTimer <= 0 && st) {
    updateHud();
    if (game.cmd && !game.over) refreshCommand();
    hudTimer = 0.25;
  }
  requestAnimationFrame(frame);
}

// --- results -----------------------------------------------------------------------

function showResult() {
  const st = game.state;
  const stats = teamStats(st);
  const you = stats[st.playerTeam];
  const them = stats[1 - st.playerTeam];
  const standing = (t) => t.total - t.fallen - t.fled;
  const win = st.winner?.index === st.playerTeam;
  const draw = !st.winner;
  const sheets = el.banner.querySelectorAll('.kicker, .title, .sub');
  sheets[0].textContent = st.timeout ? 'NIGHTFALL · 夜幕降临' : win ? 'VICTORY · 胜利' : draw ? 'DRAWN BATTLE' : 'DEFEAT · 战败';
  sheets[1].textContent = win ? '你守住了战场' : draw ? '两军俱疲' : '你的军团崩溃了';
  sheets[1].style.setProperty('--c', win ? '#e8c26a' : '#d9534f');
  sheets[2].textContent = `${st.place} · 战至 ${mmss(st.time)}`;
  el.bannerStats.innerHTML = `
    <div class="stat"><span>你的幸存</span><b>${standing(you)}</b></div>
    <div class="stat"><span>敌军幸存</span><b>${standing(them)}</b></div>
    <div class="stat"><span>你的伤亡</span><b>${you.fallen + you.fled}</b></div>
    <div class="stat"><span>敌军伤亡</span><b>${them.fallen + them.fled}</b></div>`;

  const c = game.campaign;
  if (c) {
    const mine = c.companies.reduce((n, x) => n + x.count, 0);
    const guard = c.garrison.companies.reduce((n, x) => n + x.count, 0);
    el.bannerLine.hidden = false;
    el.bannerLine.innerHTML =
      `${c.reason === 'stuck' ? '珠墙被堵死' : '珠墙清空'} · 清掉 <b>${c.beadsCleared}</b>/${c.beadsTotal} 颗彩珠 · ` +
      `转化 <b>${mine}</b> 人 · 守军 <b>${guard}</b> 人`;
    // A campaign battle never leaves you on the field: win to march on to the next
    // level's wall, lose and you go back and dig this one out again.
    if (win) {
      el.again.textContent = c.level < 3 ? '下一关' : '再玩一次';
      el.camp.textContent = '重挖本关';
      el.camp.hidden = false;
    } else {
      el.again.textContent = '重挖本关';
      el.camp.hidden = true;
    }
  } else {
    el.bannerLine.hidden = true;
    el.again.textContent = '再战一场';
    el.camp.textContent = '返回营地';
    el.camp.hidden = false;
  }

  el.banner.hidden = false;
  el.command.hidden = true;
  el.touchbar.hidden = true;
  setPaused(true);
}

// Leaving the battlefield always goes back to the mine, and the army that was fought
// with is spent: the wall has to be dug out again.
function leaveCampaign(url) {
  try {
    sessionStorage.removeItem('gb.army.v1');
  } catch { /* storage unavailable */ }
  location.href = url;
}

// Campaign buttons: both always leave the field. Win and the next level's wall is
// waiting; lose and the same wall gets dug out again.
function campaignContinue() {
  const c = game.campaign;
  const win = game.state.winner?.index === game.state.playerTeam;
  const level = win ? Math.min(c.level + 2, 4) : c.level + 1; // the mine takes 1-based levels
  leaveCampaign(`mine/index.html?level=${level}&skipintro=1`);
}

// --- controls ----------------------------------------------------------------------

function setPaused(p) {
  game.paused = p;
  sound.setPaused(p);
  useIcon(el.pause, p ? 'play' : 'pause');
  el.pause.setAttribute('aria-pressed', String(p));
  el.pause.setAttribute('aria-label', p ? '继续' : '暂停');
}

el.pause.addEventListener('click', () => { if (game.state) setPaused(!game.paused); });
el.speed.addEventListener('click', () => {
  game.speedIndex = (game.speedIndex + 1) % SPEEDS.length;
  el.speed.textContent = `${SPEEDS[game.speedIndex]}×`;
});
el.sound.addEventListener('click', () => {
  sound.setEnabled(!sound.enabled);
  useIcon(el.sound, sound.enabled ? 'sound' : 'sound-off');
  el.sound.setAttribute('aria-pressed', String(!sound.enabled));
});
el.next.addEventListener('click', () => {
  if (game.state && !game.campaign) startBattle({ seed: randomSeed() });
});
el.again.addEventListener('click', () => {
  if (game.campaign) {
    campaignContinue();
    return;
  }
  startBattle({ seed: randomSeed() });
});
el.camp.addEventListener('click', () => {
  if (game.campaign) {
    leaveCampaign(`mine/index.html?level=${game.campaign.level + 1}&skipintro=1`);
    return;
  }
  el.banner.hidden = true;
  showSetup();
});

el.sidePick.addEventListener('click', (e) => {
  const b = e.target.closest('button[data-side]');
  if (!b) return;
  game.side = b.dataset.side;
  syncSetup();
});
el.hostPick.addEventListener('click', (e) => {
  const b = e.target.closest('button[data-host]');
  if (!b) return;
  game.host = b.dataset.host;
  syncSetup();
});
el.start.addEventListener('click', () => {
  sound.unlock();
  startBattle({ seed: randomSeed(), campaign: null });
});

window.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const st = game.state;
  if (!st || !el.setup.hidden || game.over) return;
  switch (e.key) {
    case ' ': setPaused(!game.paused); break;
    case '+': case '=': game.speedIndex = Math.min(SPEEDS.length - 1, game.speedIndex + 1); el.speed.textContent = `${SPEEDS[game.speedIndex]}×`; break;
    case '-': case '_': game.speedIndex = Math.max(0, game.speedIndex - 1); el.speed.textContent = `${SPEEDS[game.speedIndex]}×`; break;
    case '1': selectCorps('infantry'); break;
    case '2': selectCorps('archers'); break;
    case '3': selectCorps('cavalry'); break;
    case 'Escape': if (game.cmd) { game.cmd.cancel(); refreshCommand(); } break;
    case 'n': case 'N': if (!game.campaign) startBattle({ seed: randomSeed() }); break;
    default: return;
  }
  e.preventDefault();
  wakeUi();
});

function selectCorps(corps) {
  if (!game.cmd) return;
  if (game.cmd.status(corps).selected) game.cmd.clearSelection();
  else game.cmd.select(corps);
  game.cmd.lastMessage = '';
  refreshCommand();
}

// --- layout / chrome -----------------------------------------------------------------

function layout() {
  const hudTop = el.teams.getBoundingClientRect().bottom;
  renderer.topInset = Math.max(56, hudTop + 6);
  if (coarse) {
    // No command panel on a phone: the only thing at the bottom is the status pill.
    renderer.bottomInset = 74;
  } else {
    const cmdTop = el.command.hidden ? window.innerHeight : el.command.getBoundingClientRect().top;
    renderer.bottomInset = Math.max(40, window.innerHeight - cmdTop + 8);
  }
  renderer.resize();
  el.hud.style.setProperty('--cmd', `${renderer.bottomInset}px`);
}

let idleTimer = null;
function wakeUi() {
  el.hud.classList.remove('idle');
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => el.hud.classList.add('idle'), 5000);
}

window.addEventListener('resize', layout);
window.addEventListener('hashchange', () => {
  const boot = parseHash();
  if (boot.seed !== null && game.state && boot.seed !== game.state.seed) startBattle(boot);
});

function parseHash(hash = location.hash) {
  const m = hash.match(/seed=([0-9a-f]+)/i);
  if (!m) return { seed: null };
  const side = /side=(blue|red)/.exec(hash)?.[1];
  const host = /host=(skirmish|battle|host)/.exec(hash)?.[1];
  return { seed: parseInt(m[1], 16) >>> 0, side, host };
}

// Audio only starts from a gesture: any pointerdown/keydown unlocks it.
for (const type of ['pointerdown', 'keydown']) window.addEventListener(type, () => sound.unlock(), { capture: true });

useIcon(el.sound, sound.enabled ? 'sound' : 'sound-off');
el.sound.setAttribute('aria-pressed', String(!sound.enabled));
el.speed.textContent = `${SPEEDS[game.speedIndex]}×`;
renderSetup();
wakeUi();

const boot = parseHash();
const campaign = readCampaign();
if (campaign) {
  startBattle({ campaign });
} else if (boot.seed !== null) {
  startBattle({ seed: boot.seed, side: boot.side ?? 'blue', host: boot.host ?? 'battle' });
} else {
  showSetup();
}

requestAnimationFrame(frame);

// Debug handle for headless checks: open the page with ?debug to use it.
if (new URLSearchParams(location.search).has('debug')) {
  window.__commander = { game, renderer, sound, startBattle, refreshCommand, el, step, STEP };
}
