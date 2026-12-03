// Bead mine → battlefield bridge.
//
// When a run ends — walled in, or the whole wall cleared — the beads each colour broke
// become that colour's company, the level's garrison takes the field, and the result
// sheet waits until the battle is over.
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
  const COLS = { spear: 9, sword: 8, archer: 10, cavalry: 5 };

  // One garrison per level, rising as the walls get harder. A good run clears about
  // 60–70% of the wall, which is roughly 120–140 men, so these are real fights.
  const GARRISON = [
    { name: '温泉守备队', companies: [{ type: 'spear', count: 45 }, { type: 'sword', count: 25 }, { type: 'archer', count: 20 }, { type: 'cavalry', count: 10 }] },
    { name: '太空猫巡逻队', companies: [{ type: 'spear', count: 52 }, { type: 'sword', count: 29 }, { type: 'archer', count: 23 }, { type: 'cavalry', count: 11 }] },
    { name: '鲨鱼湾雇佣兵', companies: [{ type: 'spear', count: 59 }, { type: 'sword', count: 32 }, { type: 'archer', count: 26 }, { type: 'cavalry', count: 13 }] },
    { name: '兔子花园卫队', companies: [{ type: 'spear', count: 65 }, { type: 'sword', count: 36 }, { type: 'archer', count: 29 }, { type: 'cavalry', count: 15 }] }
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
      if (count < 4) continue;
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
    const byColor = [];
    for (const car of state.cars) {
      if (!car.loaded) continue;
      byColor.push({ name: car.color.name, hex: car.color.hex, count: car.loaded });
    }
    return byColor.sort((a, b) => b.count - a.count);
  }

  window.gbToBattle = function (reason) {
    const { companies, cleared } = companiesFromRun();
    const level = state.levelIndex;
    const garrison = GARRISON[level] ?? GARRISON[GARRISON.length - 1];
    const payload = {
      reason,
      level,
      levelName: state.level.name,
      beadsCleared: cleared,
      beadsTotal: state.total,
      score: state.score,
      companies,
      garrison,
      byColor: colourTally(),
      at: Date.now()
    };
    try {
      sessionStorage.setItem(ARMY_KEY, JSON.stringify(payload));
    } catch (err) {
      // Storage can be blocked or full; the battle can still be entered.
    }
    const debug = new URLSearchParams(location.search).has('debug') ? '&debug' : '';
    location.href = `../index.html?army=1${debug}`;
  };

  window.gbArmyKey = ARMY_KEY;
})();
