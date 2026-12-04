// Bead mine → battlefield bridge.
//
// When a run ends — walled in, or the whole wall cleared — the beads each colour broke
// become that colour's company. Before the page changes, a muster screen shows the army
// being assembled; the player presses 出征 to take it to the field.
'use strict';

(function () {
  const ARMY_KEY = 'gb.army.v1';
  const MEN_PER_BEAD = 0.15;
  const MIN_ARMY = 40;

  // 12 bead colours → 4 companies of foot, horse and bow.
  const COLOR_TYPE = {
    white: 'spear', gray: 'spear', brown: 'spear',
    orange: 'sword', pink: 'sword', purple: 'sword',
    blue: 'archer', cyan: 'archer', green: 'archer',
    black: 'cavalry', yellow: 'cavalry', teal: 'cavalry'
  };
  const TYPE_ORDER = ['spear', 'sword', 'archer', 'cavalry'];
  const TYPE_LABEL = { spear: '长矛兵', sword: '剑盾兵', archer: '弓箭手', cavalry: '骑兵' };
  const COLS = { spear: 9, sword: 8, archer: 10, cavalry: 5 };

  // One garrison per level, rising as the walls get harder. A good run clears about
  // 60–70% of the wall, which is roughly 100–140 men, so these are real fights.
  const GARRISON = [
    { name: '温泉守备队', companies: [{ type: 'spear', count: 45 }, { type: 'sword', count: 25 }, { type: 'archer', count: 20 }, { type: 'cavalry', count: 10 }] },
    { name: '太空猫巡逻队', companies: [{ type: 'spear', count: 52 }, { type: 'sword', count: 29 }, { type: 'archer', count: 23 }, { type: 'cavalry', count: 11 }] },
    { name: '鲨鱼湾雇佣兵', companies: [{ type: 'spear', count: 59 }, { type: 'sword', count: 32 }, { type: 'archer', count: 26 }, { type: 'cavalry', count: 13 }] },
    { name: '兔子花园卫队', companies: [{ type: 'spear', count: 65 }, { type: 'sword', count: 36 }, { type: 'archer', count: 29 }, { type: 'cavalry', count: 15 }] },
    // Levels 5–7 are the small test walls (324 beads), so their garrisons stay small too.
    { name: '彩虹靶场', companies: [{ type: 'spear', count: 19 }, { type: 'sword', count: 10 }, { type: 'archer', count: 8 }, { type: 'cavalry', count: 5 }] },
    { name: '彩带哨所', companies: [{ type: 'spear', count: 21 }, { type: 'sword', count: 11 }, { type: 'archer', count: 9 }, { type: 'cavalry', count: 5 }] },
    { name: '拼豆营地', companies: [{ type: 'spear', count: 23 }, { type: 'sword', count: 12 }, { type: 'archer', count: 10 }, { type: 'cavalry', count: 5 }] }
  ];

  function companiesFromRun() {
    const men = {};
    let cleared = 0;
    for (const car of state.cars) {
      if (!car.loaded) continue;
      cleared += car.loaded;
      const type = COLOR_TYPE[car.color.id] ?? 'spear';
      men[type] = (men[type] ?? 0) + car.loaded;
    }
    const companies = [];
    let total = 0;
    for (const type of TYPE_ORDER) {
      const count = Math.round((men[type] ?? 0) * MEN_PER_BEAD);
      if (count < 2) continue;
      companies.push({ type, count, cols: COLS[type] });
      total += count;
    }
    // A run that got walled in on the first car still marches out with something.
    if (total > 0 && total < MIN_ARMY) {
      const k = MIN_ARMY / total;
      for (const c of companies) c.count = Math.max(4, Math.round(c.count * k));
    }
    if (!companies.length) companies.push({ type: 'spear', count: MIN_ARMY, cols: 8 });
    return { companies, cleared };
  }

  function colourTally() {
    // One colour can be split across several cars, so add them up per colour.
    const by = new Map();
    for (const car of state.cars) {
      if (!car.loaded) continue;
      const cur = by.get(car.color.id) ?? { id: car.color.id, name: car.color.name, hex: car.color.hex, count: 0 };
      cur.count += car.loaded;
      by.set(car.color.id, cur);
    }
    return [...by.values()].sort((a, b) => b.count - a.count);
  }

  function buildPayload(reason) {
    const { companies, cleared } = companiesFromRun();
    const level = state.levelIndex;
    return {
      reason,
      level,
      levelName: state.level.name,
      beadsCleared: cleared,
      beadsTotal: state.total,
      score: state.score,
      companies,
      garrison: GARRISON[level] ?? GARRISON[GARRISON.length - 1],
      byColor: colourTally(),
      at: Date.now()
    };
  }

  function save(payload) {
    try {
      sessionStorage.setItem(ARMY_KEY, JSON.stringify(payload));
    } catch (err) {
      // Storage can be blocked or full; the battle can still be entered.
    }
  }

  function launch(reason) {
    let payload;
    try {
      payload = buildPayload(reason);
    } catch (err) {
      payload = null;
    }
    if (payload) save(payload);
    const debug = new URLSearchParams(location.search).has('debug') ? '&debug' : '';
    location.href = `../index.html?army=1${debug}`;
  }

  // --- the muster screen ----------------------------------------------------------

  const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  let mustered = false;

  const reducedMotion = () =>
    typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // The miners come back out of the wall and form up by company — one knot of men under
  // its own pennant, labelled — so the roster that follows is already standing there.
  function rally(payload, done) {
    const layer = document.getElementById('worker-layer');
    const board = document.getElementById('board');
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      window.removeEventListener('pointerdown', finish, true);
      done();
    };
    if (!layer || !board || typeof workerMarkup !== 'function') {
      finish();
      return;
    }
    // A tap anywhere skips the muster and shows the sheet at once.
    window.addEventListener('pointerdown', finish, true);

    // One frame, so the board has its final measured size (auto=… jumps in early).
    requestAnimationFrame(() => {
      const r = board.getBoundingClientRect();
      if (r.width < 40) {
        finish();
        return;
      }
      const reduced = reducedMotion();
      // The run is over: quiet the parking row and the queue so the squad reads clearly.
      document.body.classList.add('muster-stage');
      const cx = r.left + r.width / 2;
      // Form up on the sand below the wall, never on the beads themselves.
      const cy = Math.min(r.bottom + 48, window.innerHeight - 150);
      const groups = payload.companies.length ? payload.companies : [{ type: 'spear', count: 40 }];
      const n = Math.min(4, groups.length);
      const gap = Math.min(88, (r.width - 26) / n);
      const colorsOf = (type) => payload.byColor.filter((c) => COLOR_TYPE[c.id] === type);
      const nodes = [];

      for (let gi = 0; gi < n; gi++) {
        const co = groups[gi];
        const gx = cx + (gi - (n - 1) / 2) * gap;
        const cols = colorsOf(co.type);
        const tint = cols[0]?.hex ?? '#e0a325';

        for (let k = 0; k < 4; k++) {
          const el = document.createElement('div');
          el.className = 'worker muster-worker';
          const col = cols.length ? cols[k % cols.length] : { hex: tint };
          el.innerHTML = `<div class="worker__sprite"><div class="worker__figure">${workerMarkup(col)}</div></div>`;
          el.style.left = '-17px';
          el.style.top = '-44px';
          el.style.transform = `translate(${r.left + 8 + ((gi * r.width) / n)}, ${r.bottom + 26 + (k % 2) * 10}px)`;
          layer.append(el);
          nodes.push(el);

          const tx = gx + (k % 2 ? 11 : -11);
          const ty = cy + Math.floor(k / 2) * 17;
          window.setTimeout(() => {
            if (!reduced) {
              el.classList.add('is-walking');
              el.style.transition = 'transform 0.85s cubic-bezier(0.2, 0.7, 0.3, 1)';
            }
            el.style.transform = `translate(${tx}px, ${ty}px)`;
            if (!reduced) window.setTimeout(() => el.classList.remove('is-walking'), 880);
          }, reduced ? 0 : 60 + gi * 70 + k * 26);
        }

        const flag = document.createElement('div');
        flag.className = 'muster-flag';
        flag.style.setProperty('--flag', tint);
        flag.style.height = '44px';
        flag.style.transform = `translate(${gx - 42}px, ${cy - 40}px)`;
        layer.append(flag);
        nodes.push(flag);

        const label = document.createElement('div');
        label.className = 'muster-squad-label';
        label.textContent = TYPE_LABEL[co.type] ?? co.type;
        label.style.left = `${gx}px`;
        label.style.top = `${cy + 8}px`;
        layer.append(label);
        nodes.push(label);
        window.setTimeout(() => {
          flag.classList.add('is-up');
          label.classList.add('is-up');
        }, reduced ? 0 : 720 + gi * 90);
      }

      const caption = document.createElement('div');
      caption.className = 'muster-caption';
      caption.textContent = '集结部队';
      caption.style.left = `${cx}px`;
      caption.style.top = `${cy + 34}px`;
      layer.append(caption);
      nodes.push(caption);
      window.setTimeout(() => caption.classList.add('is-up'), reduced ? 0 : 260);

      window.setTimeout(finish, reduced ? 1400 : 2700);
    });
  }

  function chipMarkup(col) {
    return `<span class="muster__chip"><i style="--c:${col.hex}"></i><b>${escapeHtml(col.name)}</b><span>${col.count}颗</span></span>`;
  }

  function sheetMarkup(payload) {
    const byCompany = {};
    for (const col of payload.byColor) {
      const type = COLOR_TYPE[col.id] ?? 'spear';
      (byCompany[type] ??= []).push(col);
    }
    const total = payload.companies.reduce((n, c) => n + c.count, 0);
    const guard = payload.garrison.companies.reduce((n, c) => n + c.count, 0);
    const clearedLabel = payload.reason === 'clear' ? '珠墙清空' : '珠墙被堵死';

    const rows = payload.companies.map((c, i) => `
      <li class="muster__co" style="animation-delay:${i * 60}ms">
        <span class="muster__co-name">${TYPE_LABEL[c.type] ?? c.type}</span>
        <span class="muster__co-men">${c.count}<small>人</small></span>
        <span class="muster__chips">${(byCompany[c.type] ?? []).map(chipMarkup).join('')}</span>
      </li>`).join('');

    return `
      <p class="muster__kicker">MUSTER · 集结部队</p>
      <h2 class="muster__title">${clearedLabel}</h2>
      <p class="muster__sub">第 ${payload.level + 1} 关 · ${escapeHtml(payload.levelName)} · 清掉 ${payload.beadsCleared}/${payload.beadsTotal} 颗彩珠</p>
      <ul class="muster__companies">${rows}</ul>
      <div class="muster__tally"><span>你带</span><b>${total} 人</b></div>
      <p class="muster__enemy">守军 · ${escapeHtml(payload.garrison.name)} ${guard} 人</p>
      <div class="muster__actions">
        <button class="muster__go" type="button">出 征</button>
        <button class="muster__redo" type="button">重挖本关</button>
      </div>`;
  }

  function closeMuster() {
    document.body.classList.remove('muster-stage');
    const node = document.querySelector('.muster');
    if (node) node.remove();
    for (const el of document.querySelectorAll('.muster-worker, .muster-flag, .muster-squad-label, .muster-caption')) el.remove();
    mustered = false;
  }

  function restartLevel() {
    closeMuster();
    if (typeof initLevel === 'function' && typeof beginRun === 'function') {
      initLevel(state.levelIndex);
      beginRun();
    } else {
      location.reload();
    }
  }

  function openMuster(reason) {
    if (mustered) return;
    mustered = true;
    if (typeof pauseClock === 'function') pauseClock();

    let payload;
    try {
      payload = buildPayload(reason);
    } catch (err) {
      launch(reason);
      return;
    }

    const show = () => {
      document.body.classList.remove('muster-stage');
      const wrap = document.createElement('div');
      wrap.className = 'muster';
      wrap.setAttribute('role', 'dialog');
      wrap.setAttribute('aria-modal', 'true');
      wrap.innerHTML = `<div class="muster__sheet">${sheetMarkup(payload)}</div>`;
      document.body.append(wrap);

      wrap.querySelector('.muster__go').addEventListener('click', () => launch(reason));
      wrap.querySelector('.muster__redo').addEventListener('click', restartLevel);
      const go = wrap.querySelector('.muster__go');
      if (go) window.setTimeout(() => go.focus({ preventScroll: true }), 60);
    };

    // The squad forms up first, then the roster drops over it. (A tap skips ahead.)
    rally(payload, show);
  }

  window.gbToBattle = openMuster;
  window.gbMuster = openMuster;
  window.gbArmyKey = ARMY_KEY;

  // Test hook: ?auto=third | full | <number of beads> skips the mining and jumps
  // straight to the muster with that many beads counted as cleared.
  (function autoFinish() {
    const auto = new URLSearchParams(location.search).get('auto');
    if (!auto || typeof state === 'undefined' || !Array.isArray(state.cars) || !state.cars.length) return;
    const cars = state.cars;
    if (auto === 'full') {
      for (const car of cars) car.loaded = car.capacity;
      openMuster('clear');
      return;
    }
    if (auto === 'third') {
      // A third of every colour, so the army keeps its historical colour mix.
      for (const car of cars) car.loaded = Math.round(car.capacity / 3);
      openMuster('stuck');
      return;
    }
    let left = Number(auto);
    if (!Number.isFinite(left) || left <= 0) return;
    // An exact bead count: hand them out a bead at a time, round-robin over the cars.
    for (const car of cars) car.loaded = 0;
    let guard = 0;
    while (left > 0 && guard++ < 100000) {
      let any = false;
      for (const car of cars) {
        if (left <= 0) break;
        if (car.loaded < car.capacity) {
          car.loaded += 1;
          left -= 1;
          any = true;
        }
      }
      if (!any) break;
    }
    openMuster(left > 0 ? 'clear' : 'stuck');
  })();
})();
