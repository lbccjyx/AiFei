// Bead Express — World: regions, clock, HUD, board
// Loaded as a classic script; shared globals are declared in js/core.js.
'use strict';

/* ------------------------------------------------------------------------
   Region generation
   ------------------------------------------------------------------------ */

function pickSeeds(cols, rows, count) {
  const candidates = [];
  for (let key = 0; key < cols * rows; key += 1) {
    if (Math.floor(key / cols) < rows - 1) candidates.push(key);
  }

  for (const minDistance of [3, 2]) {
    const pool = shuffle(candidates.slice());
    const chosen = [];
    for (const key of pool) {
      const row = Math.floor(key / cols);
      const column = key % cols;
      const isFar = chosen.every(seed => {
        const seedRow = Math.floor(seed / cols);
        const seedColumn = seed % cols;
        return Math.abs(seedRow - row) + Math.abs(seedColumn - column) >= minDistance;
      });
      if (isFar) chosen.push(key);
      if (chosen.length === count) return chosen;
    }
  }

  return null;
}

function growRegions(cols, rows, count, seeds, targets) {
  if (!seeds || seeds.length < count) return null;

  const total = cols * rows;
  const owner = new Array(total).fill(-1);
  const sizes = new Array(count).fill(0);
  const frontiers = Array.from({ length: count }, () => new Set());

  seeds.forEach((seed, index) => {
    owner[seed] = index;
    sizes[index] = 1;
    neighborKeys(seed, cols, rows).forEach(key => {
      if (owner[key] === -1) frontiers[index].add(key);
    });
  });

  let filled = count;

  while (filled < total) {
    let chosen = -1;
    let bestDeficit = -Infinity;

    for (let index = 0; index < count; index += 1) {
      if (!frontiers[index].size) continue;
      const deficit = targets[index] - sizes[index] + Math.random() * 0.7;
      if (deficit > bestDeficit) {
        bestDeficit = deficit;
        chosen = index;
      }
    }

    if (chosen < 0) break;

    const candidates = [...frontiers[chosen]].filter(key => owner[key] === -1);
    if (!candidates.length) {
      frontiers[chosen].clear();
      continue;
    }

    let pick = candidates[0];
    let pickScore = -Infinity;
    for (const key of candidates) {
      let same = 0;
      for (const neighbor of neighborKeys(key, cols, rows)) {
        if (owner[neighbor] === chosen) same += 1;
      }
      const score = same * 0.8 + Math.random() * 3;
      if (score > pickScore) {
        pickScore = score;
        pick = key;
      }
    }

    owner[pick] = chosen;
    sizes[chosen] += 1;
    filled += 1;
    frontiers[chosen].delete(pick);

    for (const neighbor of neighborKeys(pick, cols, rows)) {
      if (owner[neighbor] === -1) frontiers[chosen].add(neighbor);
    }
  }

  if (owner.some(value => value < 0)) return null;
  return { owner, sizes };
}

function computeAdjacency(owner, cols, rows, count) {
  const adjacency = Array.from({ length: count }, () => new Set());
  for (let key = 0; key < owner.length; key += 1) {
    const row = Math.floor(key / cols);
    const column = key % cols;
    if (column < cols - 1) {
      const right = key + 1;
      if (owner[key] !== owner[right]) {
        adjacency[owner[key]].add(owner[right]);
        adjacency[owner[right]].add(owner[key]);
      }
    }
    if (row < rows - 1) {
      const below = key + cols;
      if (owner[key] !== owner[below]) {
        adjacency[owner[key]].add(owner[below]);
        adjacency[owner[below]].add(owner[key]);
      }
    }
  }
  return adjacency;
}

function reachableColors(adjacency, bottomColors, count) {
  const visited = new Set(bottomColors);
  const queue = [...bottomColors];
  while (queue.length) {
    const color = queue.pop();
    for (const neighbor of adjacency[color]) {
      if (!visited.has(neighbor)) {
        visited.add(neighbor);
        queue.push(neighbor);
      }
    }
  }
  return visited.size === count;
}

function fallbackTopology(cols, rows, count) {
  const columnSlices = [];
  let start = 0;
  for (let column = 0; column < 4; column += 1) {
    const end = column === 3 ? cols : Math.floor(((column + 1) * cols) / 4);
    columnSlices.push([start, end]);
    start = end;
  }
  const rowSlices = [[0, Math.floor(rows / 2)], [Math.floor(rows / 2), rows]];
  const owner = new Array(cols * rows);
  const sizes = new Array(count).fill(0);

  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < cols; column += 1) {
      const blockRow = row < rowSlices[1][0] ? 0 : 1;
      let blockColumn = 0;
      for (let slice = 0; slice < columnSlices.length; slice += 1) {
        if (column >= columnSlices[slice][0] && column < columnSlices[slice][1]) {
          blockColumn = slice;
          break;
        }
      }
      const region = blockRow * 4 + blockColumn;
      owner[row * cols + column] = region;
      sizes[region] += 1;
    }
  }

  const bottomColors = new Set(owner.slice((rows - 1) * cols));
  const adjacency = computeAdjacency(owner, cols, rows, count);
  return { owner, sizes, adjacency, bottomColors };
}

function regionLimits(total) {
  const average = total / COLOR_COUNT;
  const min = total >= MIN_REGION_SIZE * COLOR_COUNT
    ? MIN_REGION_SIZE
    : Math.max(2, Math.floor(average * 0.6));
  const max = Math.max(MAX_REGION_SIZE, Math.ceil(average * 1.8));
  return { min, max };
}

function generateTopology(cols, rows) {
  const total = cols * rows;
  const limits = regionLimits(total);

  for (let attempt = 0; attempt < 420; attempt += 1) {
    const targets = shuffle(distribute(total, COLOR_COUNT));
    const seeds = pickSeeds(cols, rows, COLOR_COUNT);
    if (!seeds) continue;

    const generated = growRegions(cols, rows, COLOR_COUNT, seeds, targets);
    if (!generated) continue;

    const minSize = Math.min(...generated.sizes);
    const maxSize = Math.max(...generated.sizes);
    if (minSize < limits.min || maxSize > limits.max) continue;

    const bottomColors = new Set(generated.owner.slice((rows - 1) * cols));
    if (bottomColors.size < 3 || bottomColors.size > 5) continue;

    const adjacency = computeAdjacency(generated.owner, cols, rows, COLOR_COUNT);
    if (!reachableColors(adjacency, bottomColors, COLOR_COUNT)) continue;

    return {
      owner: generated.owner,
      sizes: generated.sizes,
      adjacency,
      bottomColors
    };
  }

  return fallbackTopology(cols, rows, COLOR_COUNT);
}

const PICTURE_COLORS = {
  W: 0, P: 1, B: 2, K: 3, G: 4, C: 5, O: 6, E: 7, R: 8, Y: 9, N: 10, T: 11
};

function pictureTopology(map) {
  const rows = map.length;
  const cols = map[0].length;
  const owner = new Array(cols * rows);
  const sizes = new Array(COLOR_COUNT).fill(0);

  map.forEach((line, row) => {
    if (line.length !== cols) throw new Error(`Picture row ${row} has ${line.length} columns, expected ${cols}`);
    [...line].forEach((key, col) => {
      const colorIndex = PICTURE_COLORS[key];
      if (colorIndex === undefined) throw new Error(`Unknown picture color "${key}" at ${row},${col}`);
      owner[row * cols + col] = colorIndex;
      sizes[colorIndex] += 1;
    });
  });

  const bottomColors = new Set(owner.slice((rows - 1) * cols));
  const adjacency = computeAdjacency(owner, cols, rows, COLOR_COUNT);
  return { owner, sizes, adjacency, bottomColors, cols, rows };
}

function configuredLevel(level) {
  if (level.map) return level;
  const rawCols = Math.round(Number(BOARD_CONFIG.cols)) || 0;
  const rawRows = Math.round(Number(BOARD_CONFIG.rows)) || 0;
  const cols = rawCols > 0 ? clamp(rawCols, 4, 60) : level.cols;
  const rows = rawRows > 0 ? clamp(rawRows, 4, 60) : level.rows;
  return cols === level.cols && rows === level.rows ? level : { ...level, cols, rows };
}

function generateLevel(level) {
  const topology = level.map ? pictureTopology(level.map) : generateTopology(level.cols, level.rows);
  const regions = COLORS.map((color, index) => ({
    colorIndex: index,
    color,
    cells: [],
    neighbors: new Set(topology.adjacency[index]),
    total: topology.sizes[index],
    remaining: topology.sizes[index],
    cleared: false
  }));

  topology.owner.forEach((colorIndex, key) => {
    regions[colorIndex].cells.push(key);
  });

  return {
    owner: topology.owner,
    regions,
    bottomColors: topology.bottomColors,
    adjacency: topology.adjacency,
    total: level.cols * level.rows
  };
}

function createCars(regions) {
  const cars = [];
  const chunkSize = 50;

  regions.forEach((region, index) => {
    const color = COLORS[index];
    const total = region.total;
    if (total <= 0) return;

    const chunks = Math.ceil(total / chunkSize);
    for (let part = 0; part < chunks; part += 1) {
      const capacity = Math.min(chunkSize, total - part * chunkSize);
      cars.push({
        id: `car-${color.id}-${part + 1}`,
        colorIndex: index,
        color,
        capacity,
        people: capacity,
        loaded: 0,
        slot: -1,
        waiting: false,
        activeWorkers: new Set(),
        colorComplete: false,
        completed: false,
        departing: false
      });
    }
  });

  return cars;
}

/* ------------------------------------------------------------------------
   Clock
   ------------------------------------------------------------------------ */

function currentElapsed() {
  return clock.base + (clock.running && clock.startedAt !== null
    ? performance.now() - clock.startedAt
    : 0);
}

function updateTime(forceValue) {
  const elapsed = typeof forceValue === 'number' ? forceValue : currentElapsed();
  dom.hudTime.textContent = formatTime(elapsed);
}

function startClock() {
  clock.base = 0;
  clock.startedAt = performance.now();
  clock.running = true;
  updateTime(0);
}

function pauseClock() {
  if (!clock.running) return;
  clock.base += performance.now() - clock.startedAt;
  clock.startedAt = null;
  clock.running = false;
  updateTime();
}

function resumeClock() {
  if (clock.running) return;
  clock.startedAt = performance.now();
  clock.running = true;
}

function resetClock() {
  clock.base = 0;
  clock.startedAt = null;
  clock.running = false;
  updateTime(0);
}

/* ------------------------------------------------------------------------
   HUD / rendering
   ------------------------------------------------------------------------ */

function updateSoundButton() {
  dom.soundButton.dataset.sound = sound.enabled ? 'on' : 'off';
  dom.soundButton.classList.toggle('is-muted', !sound.enabled);
  dom.soundButton.setAttribute('aria-label', sound.enabled ? '关闭音效' : '打开音效');
  dom.soundButton.title = sound.enabled ? '关闭音效' : '打开音效';
}

function setScore(value, pop = false) {
  state.score = Math.max(0, Math.round(value));
  dom.hudScore.textContent = formatNumber(state.score);
  if (pop) {
    dom.hudScore.classList.remove('is-popping');
    void dom.hudScore.offsetWidth;
    dom.hudScore.classList.add('is-popping');
    window.setTimeout(() => dom.hudScore.classList.remove('is-popping'), 260);
  }
}

function updateRemaining() {
  dom.hudRemaining.textContent = formatNumber(state.remaining);
  dom.board.setAttribute('aria-label', `彩珠墙，剩余 ${state.remaining} 颗彩珠`);
}

function updateRegionStats() {
  dom.regionCleared.textContent = state.clearedRegions;
  dom.regionTotal.textContent = COLOR_COUNT;
}

function updateHud() {
  const level = state.level;
  const code = String(state.levelIndex + 1).padStart(2, '0');
  dom.hudLevel.textContent = code;
  dom.stationCode.textContent = code;
  dom.stationName.textContent = level.name;
  dom.veinCode.textContent = code;
  dom.veinRegions.textContent = String(COLOR_COUNT).padStart(2, '0');
  dom.regionTotal.textContent = COLOR_COUNT;
  updateRemaining();
  updateRegionStats();
  updateTime(0);
  setScore(0, false);
}

function isMovable(cell) {
  if (!cell || cell.removed) return false;
  if (cell.r === state.level.rows - 1) return true;
  return neighborKeys(cell.key, state.level.cols, state.level.rows).some(key => {
    const neighbor = state.cells[key];
    return neighbor && neighbor.removed;
  });
}

function movableCellsForColor(colorIndex) {
  const region = state.regions[colorIndex];
  if (!region) return [];
  return region.cells
    .map(key => state.cells[key])
    .filter(cell => cell && !cell.removed && isMovable(cell));
}

function availableTargetsForColor(colorIndex) {
  return movableCellsForColor(colorIndex).filter(cell => !cell.targetedBy);
}

function buildBoard(owner) {
  dom.board.innerHTML = '';
  state.cells = [];

  owner.forEach((colorIndex, key) => {
    const row = Math.floor(key / state.level.cols);
    const column = key % state.level.cols;
    const color = COLORS[colorIndex];
    const cellElement = document.createElement('div');
    cellElement.className = 'cell';
    cellElement.dataset.key = String(key);
    cellElement.dataset.r = String(row);
    cellElement.dataset.c = String(column);
    cellElement.style.setProperty('--r', row);
    cellElement.style.setProperty('--c', column);
    cellElement.setAttribute('aria-hidden', 'true');

    const socket = document.createElement('span');
    socket.className = 'socket';
    socket.setAttribute('aria-hidden', 'true');
    cellElement.append(socket);

    const bead = document.createElement('span');
    bead.className = 'bead is-front';
    bead.dataset.color = color.id;
    bead.style.setProperty('--b', color.hex);
    bead.style.setProperty('--b-hi', color.hi);
    bead.style.setProperty('--b-lo', color.lo);
    bead.setAttribute('aria-hidden', 'true');
    cellElement.append(bead);

    const cell = {
      key,
      r: row,
      c: column,
      colorIndex,
      removed: false,
      targetedBy: null,
      el: cellElement,
      bead
    };
    state.cells[key] = cell;
    dom.board.append(cellElement);
  });

  updateRemaining();
  state.movableCells = new Set();
  updateBoardState(false);
}

/* WORKERS_QUEUE_RENDERING */

const wait = ms => new Promise(resolve => window.setTimeout(resolve, ms));

function carriageMarkup(color) {
  const { hex, hi, lo } = color;
  return `
    <svg viewBox="0 0 48 26" fill="none" shape-rendering="crispEdges" aria-hidden="true" focusable="false">
      <rect x="3" y="3" width="42" height="3" fill="${lo}"/>
      <rect x="4" y="4" width="40" height="1" fill="${hi}"/>
      <rect x="2" y="7" width="44" height="14" fill="#05070b"/>
      <rect x="3" y="8" width="42" height="12" fill="${hex}"/>
      <rect x="3" y="8" width="42" height="2" fill="${hi}" opacity="0.55"/>
      <rect x="3" y="18" width="42" height="2" fill="${lo}"/>
      <rect x="7" y="11" width="8" height="5" fill="#080b10"/>
      <rect x="8" y="12" width="5" height="2" fill="${hi}" opacity="0.5"/>
      <rect x="19" y="11" width="8" height="5" fill="#080b10"/>
      <rect x="20" y="12" width="5" height="2" fill="${hi}" opacity="0.36"/>
      <rect x="31" y="11" width="6" height="5" fill="#080b10"/>
      <rect x="34" y="10" width="6" height="10" fill="${lo}"/>
      <rect x="35" y="11" width="4" height="5" fill="#080b10"/>
      <rect x="1" y="11" width="2" height="3" fill="#f5c542"/>
      <rect x="9" y="20" width="7" height="4" fill="#070a0f"/>
      <rect x="11" y="21" width="3" height="2" fill="#6b768a"/>
      <rect x="32" y="20" width="7" height="4" fill="#070a0f"/>
      <rect x="34" y="21" width="3" height="2" fill="#6b768a"/>
    </svg>
  `;
}

let workerSpriteId = 0;

function workerMarkup(color) {
  const accent = color?.hex || '#a9714b';
  const accentHi = color?.id === 'black' ? '#f1e2c4' : (color?.hi || '#d6a077');
  const maskId = `worker-mask-${workerSpriteId++}`;
  const edgeId = `worker-edge-${workerSpriteId++}`;
  return `
    <svg viewBox="0 0 96 122" fill="none" aria-hidden="true" focusable="false">
      <defs>
        <mask id="${maskId}" maskUnits="userSpaceOnUse" x="0" y="0" width="96" height="122" style="mask-type:alpha">
          <image href="${WORKER_MASK}" x="0" y="0" width="96" height="122"/>
        </mask>
        <mask id="${edgeId}" maskUnits="userSpaceOnUse" x="0" y="0" width="96" height="122" style="mask-type:alpha">
          <image href="${WORKER_OUTLINE}" x="0" y="0" width="96" height="122"/>
        </mask>
      </defs>
      <rect x="0" y="0" width="96" height="122" fill="${accentHi}" mask="url(#${edgeId})"/>
      <rect x="0" y="0" width="96" height="122" fill="${accent}" mask="url(#${maskId})"/>
      <image href="${WORKER_FEATURES}" x="0" y="0" width="96" height="122" preserveAspectRatio="xMidYMid meet"/>
    </svg>
  `;
}

function updateBoardState(animate = true) {
  const previous = state.movableCells;
  const nextMovable = new Set();

  state.cells.forEach(cell => {
    if (!cell || cell.removed) return;
    const movable = isMovable(cell);
    cell.el.classList.toggle('is-blocked', !movable);
    if (movable) {
      nextMovable.add(cell.key);
      if (animate && !previous.has(cell.key)) {
        const delay = ((cell.r + cell.c) % 6) * 18;
        cell.el.style.setProperty('--unlock-delay', `${delay}ms`);
        cell.el.classList.remove('is-unlocked');
        void cell.el.offsetWidth;
        cell.el.classList.add('is-unlocked');
        window.setTimeout(() => cell.el.classList.remove('is-unlocked'), 420 + delay);
      }
    }
  });

  state.movableCells = nextMovable;
  state.movableColors = new Set();
  nextMovable.forEach(key => {
    const cell = state.cells[key];
    if (cell) state.movableColors.add(cell.colorIndex);
  });

  updateAutoStatus();
}

