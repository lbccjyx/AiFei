// Bead Express — Play: queue, carriages, soldiers, auto tick
// Loaded as a classic script; shared globals are declared in js/core.js.
'use strict';

function updateAutoStatus() {
  if (!dom.autoStatus || !dom.autoStatusText) return;
  const active = state.slots.filter(car => car && !car.completed && !car.departing);
  const workers = state.workers.size;
  const waiting = active.filter(car => {
    return !car.colorComplete && car.activeWorkers.size === 0 &&
      availableTargetsForColor(car.colorIndex).length === 0;
  }).length;
  const idle = Math.max(0, active.length - workers - waiting);

  let text = '等待派车';
  if (active.length) {
    if (workers && waiting) text = `${workers} 名小兵出动 · ${waiting} 节等待`;
    else if (workers) text = `${workers} 名小兵出动`;
    else if (waiting) text = `${waiting} 节等待空位`;
    else text = `${idle} 节空闲候车`;
  }

  dom.autoStatusText.textContent = text;
  dom.autoStatus.classList.toggle('is-live', workers > 0);
  dom.autoStatus.classList.toggle('is-waiting', waiting > 0);
}

function queuePosition(car) {
  for (let row = 0; row < state.queue.length; row += 1) {
    const col = state.queue[row].indexOf(car);
    if (col >= 0) return { row, col };
  }
  return null;
}

function queueRemaining() {
  return state.queue.reduce((sum, row) => sum + row.filter(Boolean).length, 0);
}

function selectableQueueCars() {
  return state.queue.slice(0, QUEUE_SELECT_ROWS).flat().filter(Boolean);
}

let colorHintBeads = [];
let colorHintTimer = 0;

function clearColorHint() {
  colorHintBeads.forEach(bead => {
    bead.classList.remove('is-color-hint');
    bead.style.removeProperty('--hint-delay');
  });
  colorHintBeads = [];
  window.clearTimeout(colorHintTimer);
  colorHintTimer = 0;
}

function highlightQueueColor(car) {
  clearColorHint();
  if (!car || !dom.board) return;
  colorHintBeads = [...dom.board.querySelectorAll(`.bead[data-color="${car.color.id}"]`)];
  colorHintBeads.forEach((bead, index) => {
    bead.style.setProperty('--hint-delay', `${Math.min(index * 6, 120)}ms`);
    bead.classList.add('is-color-hint');
  });
  colorHintTimer = window.setTimeout(clearColorHint, 1600);
}

function releaseColorHint() {
  window.clearTimeout(colorHintTimer);
  colorHintTimer = window.setTimeout(clearColorHint, 1100);
}

function bindQueuePreview(card, car) {
  card.addEventListener('pointerdown', event => {
    if (event.button && event.button !== 0) return;
    highlightQueueColor(car);
  });
  card.addEventListener('pointerup', releaseColorHint);
  card.addEventListener('pointercancel', clearColorHint);
  card.addEventListener('pointerleave', event => {
    if (event.buttons) clearColorHint();
  });
  card.addEventListener('contextmenu', event => event.preventDefault());
  card.addEventListener('keydown', event => {
    if (event.key === 'Enter' || event.key === ' ') highlightQueueColor(car);
  });
  card.addEventListener('keyup', releaseColorHint);
  card.addEventListener('blur', clearColorHint);
}

function removeQueuedCar(car) {
  const position = queuePosition(car);
  if (!position) return false;
  const rows = state.queue;
  for (let row = position.row; row < rows.length - 1; row += 1) {
    rows[row][position.col] = rows[row + 1][position.col];
  }
  rows[rows.length - 1][position.col] = null;
  return true;
}

function renderQueue() {
  if (!dom.queueList) return;
  dom.queueList.innerHTML = '';

  state.queue.slice(0, QUEUE_VISIBLE_ROWS).forEach((row, rowIndex) => {
    row.forEach((car, colIndex) => {
      if (!car) {
        const hole = document.createElement('div');
        hole.className = 'queue-card queue-card--empty';
        hole.setAttribute('aria-hidden', 'true');
        dom.queueList.append(hole);
        return;
      }

      const selectable = rowIndex < QUEUE_SELECT_ROWS;
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'queue-card';
      card.dataset.carId = car.id;
      card.dataset.color = car.color.id;
      card.dataset.colorIndex = String(car.colorIndex);
      card.dataset.row = String(rowIndex);
      card.dataset.col = String(colIndex);
      card.style.setProperty('--accent', car.color.hex);
      card.style.setProperty('--accent-hi', car.color.hi);
      card.style.setProperty('--accent-lo', car.color.lo);
      card.setAttribute(
        'aria-label',
        `${rowIndex + 1}排${colIndex + 1}列，${car.color.name}车厢，${car.capacity} 名工人${selectable ? '，点击派车' : '，不可选'}`      );
      card.innerHTML = `
        <span class="queue-card__roof" aria-hidden="true"></span>
        <span class="queue-card__name">${car.color.name}</span>
        <span class="queue-card__unit">工人</span>
        <span class="queue-card__count">${car.capacity}</span>
      `;

      if (!selectable) {
        card.disabled = true;
        card.classList.add('is-locked');
        card.setAttribute('aria-disabled', 'true');
      } else {
        card.addEventListener('click', () => dispatchCar(car));
        bindQueuePreview(card, car);
      }
      if (state.queueNewIds.has(car.id)) card.classList.add('is-new');
      dom.queueList.append(card);
    });
  });

  state.queueNewIds.clear();
  const remaining = queueRemaining();
  dom.queueCount.textContent = `${remaining}/${state.queueTotal}`;

  if (!remaining) {
    dom.queueHidden.classList.add('is-empty');
    dom.queueHidden.innerHTML = '<span>队列已空</span>';
  } else {
    const visibleCount = state.queue
      .slice(0, QUEUE_VISIBLE_ROWS)
      .reduce((sum, row) => sum + row.filter(Boolean).length, 0);
    const hidden = Math.max(0, remaining - visibleCount);
    dom.queueHidden.classList.remove('is-empty');
    dom.queueHidden.innerHTML = hidden > 0
      ? `<i></i><i></i><i></i><span>+${hidden} 待发</span>`
      : '<span>全部在列</span>';
  }
}

function dispatchCar(car) {
  if (state.phase !== 'playing' || !dom.modal.hidden) return;
  const position = queuePosition(car);
  if (!car || !position || position.row >= QUEUE_SELECT_ROWS || car.completed || car.slot >= 0) return;

  const slotIndex = state.slots.indexOf(null);
  if (slotIndex < 0) {
    showToast('4 个车位都满了 · 等车厢离站后再派');
    return;
  }

  const oldSelectable = new Set(selectableQueueCars().map(item => item.id));
  removeQueuedCar(car);
  state.slots[slotIndex] = car;
  car.slot = slotIndex;
  car.waiting = false;
  car.colorComplete = false;
  car.activeWorkers.clear();
  state.dispatched += 1;
  state.newCarIds.add(car.id);

  selectableQueueCars().forEach(item => {
    if (!oldSelectable.has(item.id)) state.queueNewIds.add(item.id);
  });

  renderQueue();
  renderSlot(slotIndex);
  updateAutoStatus();
  sound.placeCar();
  showToast(`「<strong>${car.color.name}</strong>」车厢入位`, 1500);
}

function updateCarElement(car, element) {
  if (!element) return;
  const people = Math.max(0, Number.isFinite(car.people) ? car.people : car.capacity);
  const percent = car.capacity > 0 ? clamp((people / car.capacity) * 100, 0, 100) : 0;
  const count = element.querySelector('.car__count');
  const bar = element.querySelector('.car__bar');
  const status = element.querySelector('.car__status');

  if (count) count.innerHTML = `${people}<small>人</small>`;
  if (bar) bar.style.setProperty('--p', `${percent}%`);

  let label = '待命';
  const activeCount = car.activeWorkers.size;
  if (car.completed || car.departing) label = '离站';
  else if (car.colorComplete) label = '已完成';
  else if (activeCount > 0) label = `${activeCount} 名小兵`;
  else if (car.waiting) label = '等待空位';

  if (status) status.textContent = label;
  element.classList.toggle('is-waiting', !activeCount && !car.colorComplete && car.waiting);
  element.classList.toggle('is-working', activeCount > 0);
  element.classList.toggle('is-full', car.loaded >= car.capacity);
  element.classList.toggle('is-departing', car.departing);
  element.setAttribute(
    'aria-label',
    `${car.color.name}车厢，剩余 ${people} 名工人，已搬 ${car.loaded}/${car.capacity}，${label}`
  );
}

function createCarElement(car, animate) {
  const element = document.createElement('div');
  element.className = 'car';
  element.dataset.carId = car.id;
  element.dataset.color = car.color.id;
  element.style.setProperty('--accent', car.color.hex);
  element.style.setProperty('--accent-hi', car.color.hi);
  element.style.setProperty('--accent-lo', car.color.lo);
  element.style.setProperty('--car-ink', car.color.ink);
  element.style.setProperty(
    '--car-shadow',
    car.color.ink === '#FFFFFF' ? 'rgba(42, 26, 12, 0.88)' : 'rgba(255, 255, 255, 0.35)'
  );
  if (animate) element.classList.add('is-new');

  element.innerHTML = `
    <div class="car__top">
      <span class="car__sprite">${carriageMarkup(car.color)}</span>
      <span class="car__meta">
        <span class="car__name">${car.color.name}</span>
        <span class="car__count">${car.capacity}<small>人</small></span>
      </span>
    </div>
    <div class="car__bottom"><span class="car__status">待命</span></div>
    <div class="car__bar" aria-hidden="true"><i></i></div>
  `;

  updateCarElement(car, element);
  state.carElements.set(car.id, element);
  return element;
}

function createEmptySlot() {
  const empty = document.createElement('div');
  empty.className = 'slot-empty';
  empty.setAttribute('aria-hidden', 'true');
  empty.innerHTML = `
    <span class="slot-empty__plus">+</span>
    <span class="slot-empty__title">空车位</span>
    <span class="slot-empty__hint">点击派车</span>
  `;
  return empty;
}

function renderSlots(animateAll = false) {
  dom.slots.innerHTML = '';
  state.carElements.clear();

  state.slots.forEach(car => {
    if (car) {
      const element = createCarElement(car, animateAll || state.newCarIds.has(car.id));
      dom.slots.append(element);
    } else {
      dom.slots.append(createEmptySlot());
    }
  });

  state.newCarIds.clear();
}

function renderSlot(index) {
  const car = state.slots[index];
  const current = dom.slots.children[index];
  const next = car
    ? createCarElement(car, state.newCarIds.has(car.id))
    : createEmptySlot();
  if (current) current.replaceWith(next);
  else dom.slots.append(next);
  if (car) state.newCarIds.delete(car.id);
}

function bumpCar(car) {
  const element = state.carElements.get(car.id);
  if (!element) return;
  element.classList.remove('is-bump');
  void element.offsetWidth;
  element.classList.add('is-bump');
  window.setTimeout(() => element.classList.remove('is-bump'), 180);
}

function chooseMovableCell(colorIndex) {
  const cells = availableTargetsForColor(colorIndex);
  if (!cells.length) return null;
  cells.sort((a, b) => (b.r - a.r) || (a.c - b.c));
  return cells[0];
}

function pathFromBottom(startKey) {
  const cols = state.level.cols;
  const rows = state.level.rows;
  const queue = [startKey];
  const previous = new Map([[startKey, -1]]);
  let end = -1;

  for (let head = 0; head < queue.length; head += 1) {
    const key = queue[head];
    const row = Math.floor(key / cols);
    if (row === rows - 1) {
      end = key;
      break;
    }
    for (const next of neighborKeys(key, cols, rows)) {
      const cell = state.cells[next];
      if (!cell || !cell.removed || previous.has(next)) continue;
      previous.set(next, key);
      queue.push(next);
    }
  }

  if (end < 0) return null;
  const path = [];
  let cursor = end;
  while (cursor !== -1) {
    path.push(cursor);
    cursor = previous.get(cursor);
  }
  return path;
}

function cellCenter(cell) {
  const rect = cell.el.getBoundingClientRect();
  if (rect.width > 0 && rect.height > 0) {
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  }

  // Removed cells are display:none, so their rect collapses to 0×0.
  // Reconstruct the center from the board grid instead of reading the hidden node.
  const boardRect = dom.board.getBoundingClientRect();
  const cellW = boardRect.width / state.level.cols;
  const cellH = boardRect.height / state.level.rows;
  return {
    x: boardRect.left + (cell.c + 0.5) * cellW,
    y: boardRect.top + (cell.r + 0.5) * cellH
  };
}

function dedupePoints(points) {
  return points.filter((point, index) => {
    if (!point) return false;
    if (index === 0) return true;
    const previous = points[index - 1];
    return Math.hypot(point.x - previous.x, point.y - previous.y) > 1.5;
  });
}

function pointsDuration(points) {
  let total = 0;
  for (let index = 1; index < points.length; index += 1) {
    total += Math.hypot(
      points[index].x - points[index - 1].x,
      points[index].y - points[index - 1].y
    );
  }
  return total;
}

function workerExitPoint(car) {
  const carElement = state.carElements.get(car.id);
  if (!carElement) return null;

  const sprite = carElement.querySelector('.car__sprite');
  const spriteRect = sprite?.getBoundingClientRect();
  const hasSprite = Boolean(spriteRect && spriteRect.width > 1 && spriteRect.height > 1);
  const sourceRect = hasSprite ? spriteRect : carElement.getBoundingClientRect();
  if (!sourceRect || sourceRect.width < 1 || sourceRect.height < 1) return null;

  // The soldier always leaves from the carriage sitting in a parking slot.
  // On very small screens the tiny train sprite is hidden, so use the card.
  return hasSprite
    ? {
        x: sourceRect.left + sourceRect.width * 0.72,
        y: sourceRect.top + sourceRect.height * 0.7
      }
    : {
        x: sourceRect.left + sourceRect.width * 0.5,
        y: sourceRect.top + sourceRect.height * 0.62
      };
}

function buildWorkerRoute(car, cell) {
  const boardRect = dom.board.getBoundingClientRect();
  const targetRect = cell.el.getBoundingClientRect();
  const target = { x: targetRect.left + targetRect.width / 2, y: targetRect.top + targetRect.height / 2 };
  const rows = state.level.rows;
  const bottomTarget = cell.r === rows - 1;
  let stand;
  let standKey = null;
  let routeKeys = [];
  let entranceX = target.x;

  if (bottomTarget) {
    stand = { x: target.x, y: boardRect.bottom + targetRect.height * 0.42 };
  } else {
    const neighbors = neighborKeys(cell.key, state.level.cols, rows)
      .map(key => state.cells[key])
      .filter(neighbor => neighbor && neighbor.removed);

    let best = null;
    neighbors.forEach(neighbor => {
      const path = pathFromBottom(neighbor.key);
      if (path && (!best || path.length < best.path.length)) {
        best = { path, neighbor };
      }
    });

    if (!best) return null;
    routeKeys = best.path;
    standKey = best.neighbor.key;
    stand = cellCenter(best.neighbor);
    entranceX = cellCenter(state.cells[routeKeys[0]]).x;
  }

  const start = workerExitPoint(car);
  if (!start) return null;

  const stageY = boardRect.bottom + 16;
  const points = [
    start,
    { x: start.x, y: stageY },
    { x: entranceX, y: stageY }
  ];

  if (bottomTarget) {
    points.push(stand);
  } else {
    routeKeys.forEach(key => {
      const routeCell = state.cells[key];
      if (routeCell) points.push(cellCenter(routeCell));
    });
  }

  const cleanPoints = dedupePoints(points);
  const distance = pointsDuration(cleanPoints);
  return {
    points: cleanPoints,
    stand,
    standKey,
    bottomTarget,
    target,
    distance,
    walkDuration: clamp(900 + distance * 1.15, 1100, 2800),
    flipped: target.x < stand.x
  };
}

function buildExitPoints(route) {
  const boardRect = dom.board.getBoundingClientRect();
  const tail = { x: route.stand.x, y: boardRect.bottom + 26 };

  if (!route.bottomTarget && route.standKey !== null) {
    const path = pathFromBottom(route.standKey);
    if (path) {
      return dedupePoints(
        path
          .slice()
          .reverse()
          .map(key => cellCenter(state.cells[key]))
          .concat(tail)
      );
    }
  }

  return dedupePoints([route.stand, tail]);
}

async function animateAlong(worker, points, duration) {
  if (points.length < 2) return;
  duration = Math.max(60, duration / Math.max(1, state.speedMultiplier || 1));
  if (reducedMotion()) {
    const last = points[points.length - 1];
    worker.style.transform = `translate(${last.x}px, ${last.y}px)`;
    return;
  }

  const total = pointsDuration(points) || 1;
  let covered = 0;
  const keyframes = points.map((point, index) => {
    if (index > 0) {
      covered += Math.hypot(point.x - points[index - 1].x, point.y - points[index - 1].y);
    }
    return {
      transform: `translate(${point.x}px, ${point.y}px)`,
      offset: clamp(covered / total, 0, 1)
    };
  });

  const animation = worker.animate(keyframes, {
    duration,
    easing: 'linear',
    fill: 'forwards'
  });
  await animation.finished.catch(() => {});
  if (worker.isConnected) {
    const last = points[points.length - 1];
    worker.style.transform = `translate(${last.x}px, ${last.y}px)`;
    animation.cancel();
  }
}

function shatterBead(rect, color) {
  if (reducedMotion()) return;
  const colors = [color.hex, color.hi, color.lo];
  for (let index = 0; index < 8; index += 1) {
    const shard = document.createElement('i');
    shard.className = 'shard';
    shard.style.setProperty('--shard', colors[index % colors.length]);
    shard.style.left = `${rect.left + rect.width / 2}px`;
    shard.style.top = `${rect.top + rect.height / 2}px`;
    dom.flyLayer.append(shard);
    const angle = (Math.PI * 2 * index) / 8 + Math.random() * 0.4;
    const distance = 14 + Math.random() * 22;
    const dx = Math.cos(angle) * distance;
    const dy = Math.sin(angle) * distance - 8;
    shard.animate(
      [
        { transform: 'translate(0, 0) rotate(0deg)', opacity: 1 },
        { transform: `translate(${dx}px, ${dy}px) rotate(${90 + Math.random() * 180}deg)`, opacity: 0 }
      ],
      { duration: 300 + Math.random() * 180, easing: 'cubic-bezier(0.2, 0.7, 0.3, 1)' }
    ).finished
      .then(() => shard.remove())
      .catch(() => shard.remove());
  }
}

function breakBead(car, cell) {
  if (!car || !cell || cell.removed) return;
  const region = state.regions[cell.colorIndex];

  cell.removed = true;
  cell.targetedBy = null;
  region.remaining -= 1;
  state.remaining -= 1;
  car.loaded += 1;
  state.score += 10;
  state.lastProgressAt = performance.now();
  state.noProgressSince = 0;

  cell.el.classList.add('is-empty');
  cell.el.classList.remove('is-blocked', 'is-unlocked');
  cell.bead.classList.add('is-picked');
  window.setTimeout(() => cell.bead.classList.add('is-hidden'), 180);

  updateRemaining();
  setScore(state.score, false);
  updateCarElement(car, state.carElements.get(car.id));
  bumpCar(car);
  sound.breakBead();

  if (region.remaining <= 0) {
    region.cleared = true;
    state.cars.forEach(item => {
      if (item.colorIndex === car.colorIndex) item.colorComplete = true;
    });
    state.clearedRegions += 1;
    updateRegionStats();
    sound.unlockColor();
    showToast(`已清空「<strong>${car.color.name}</strong>」色`, 1800);
  }

  updateBoardState(true);
  updateAutoStatus();

  if (state.remaining <= 0) {
    state.pendingWin = true;
    finishLevelIfReady();
  }
}

function departCar(car) {
  if (!car || car.completed || car.departing) return;
  clearWaitingWorker(car);
  car.departing = true;
  updateCarElement(car, state.carElements.get(car.id));
  updateAutoStatus();

  window.setTimeout(() => {
    if (car.completed) return;
    car.completed = true;
    car.departing = false;
    const slotIndex = state.slots.indexOf(car);
    if (slotIndex >= 0) state.slots[slotIndex] = null;
    car.slot = -1;
    state.carElements.delete(car.id);
    if (slotIndex >= 0) renderSlot(slotIndex);
    updateAutoStatus();
    sound.depart();
    finishLevelIfReady();
  }, 260);
}

function finishLevelIfReady() {
  if (!state.pendingWin || state.phase !== 'playing') return;
  if (state.workers.size > 0) return;
  setGameSpeed(1);
  state.phase = 'finishing';
  state.finalElapsed = currentElapsed();
  pauseClock();
  updateAutoStatus();
  window.setTimeout(completeLevel, 900);
}

async function runWorker(car, cell, worker, route, token) {
  const alive = () => token === state.runToken && worker.isConnected;

  worker.classList.add('is-exiting');
  const carElement = state.carElements.get(car.id);
  if (carElement) {
    carElement.classList.add('is-deploying');
    window.setTimeout(() => carElement.classList.remove('is-deploying'), 420);
  }
  await gameWait(240);
  if (!alive()) {
    worker.remove();
    return;
  }
  worker.classList.remove('is-exiting');
  worker.classList.add('is-walking');
  await animateAlong(worker, route.points, route.walkDuration);
  if (!alive()) {
    worker.remove();
    return;
  }
  worker.classList.remove('is-walking');
  worker.classList.toggle('is-flip', route.flipped);
  worker.classList.add('is-mining');

  await gameWait(160);
  if (!alive()) {
    worker.remove();
    return;
  }
  breakBead(car, cell);
  await gameWait(220);

  if (!alive()) {
    worker.remove();
    return;
  }
  worker.classList.remove('is-mining');
  worker.classList.add('is-walking');
  const exitPoints = buildExitPoints(route);
  const exitDistance = pointsDuration(exitPoints);
  await animateAlong(worker, exitPoints, clamp(450 + exitDistance * 0.55, 600, 1500));
  if (!alive()) {
    worker.remove();
    return;
  }
  worker.classList.remove('is-walking');
  worker.classList.add('is-leaving');
  await gameWait(280);
  if (!alive()) {
    worker.remove();
    return;
  }
  worker.classList.add('is-gone');
  await gameWait(220);

  worker.remove();
  state.workers.delete(worker);
  car.activeWorkers.delete(worker);
  if (cell.targetedBy === worker) cell.targetedBy = null;
  if (token !== state.runToken) return;

  updateCarElement(car, state.carElements.get(car.id));
  updateAutoStatus();

  if (car.colorComplete && car.activeWorkers.size === 0) departCar(car);
  finishLevelIfReady();
}

function clearWaitingWorker(car) {
  if (car?.waitingWorker) {
    car.waitingWorker.remove();
    car.waitingWorker = null;
  }
}

function syncWaitingWorker(car, waiting) {
  if (!car || !waiting || car.completed || car.departing || car.colorComplete || car.people <= 0) {
    clearWaitingWorker(car);
    return;
  }
  if (car.waitingWorker && car.waitingWorker.isConnected) return;

  const worker = document.createElement('div');
  worker.className = 'worker worker--waiting';
  worker.dataset.carId = car.id;
  worker.dataset.colorIndex = String(car.colorIndex);
  worker.innerHTML = `<div class="worker__sprite"><div class="worker__figure">${workerMarkup(car.color)}</div></div>`;
  dom.workerLayer.append(worker);

  const boardRect = dom.board.getBoundingClientRect();
  const width = worker.offsetWidth;
  const height = worker.offsetHeight;
  const slot = Number.isInteger(car.slot) ? car.slot : 0;
  const x = boardRect.left + boardRect.width * (0.2 + (slot % 4) * 0.2);
  const y = boardRect.bottom + 18;
  worker.style.left = `${-width / 2}px`;
  worker.style.top = `${-height}px`;
  worker.style.transform = `translate(${x}px, ${y}px)`;
  car.waitingWorker = worker;
}

let lastSpawnSoundAt = 0;

function spawnWorker(car, cell) {
  if (!car || !cell || cell.targetedBy || car.colorComplete) return false;
  if (car.activeWorkers.size >= MAX_SQUAD) return false;
  const people = Number.isFinite(car.people) ? car.people : car.capacity;
  if (people <= 0) return false;
  const route = buildWorkerRoute(car, cell);
  if (!route) {
    car.waiting = true;
    updateCarElement(car, state.carElements.get(car.id));
    return false;
  }

  car.people = Math.max(0, people - 1);
  clearWaitingWorker(car);
  const worker = document.createElement('div');
  worker.className = 'worker';
  worker.dataset.carId = car.id;
  worker.dataset.colorIndex = String(car.colorIndex);
  worker.innerHTML = `<div class="worker__sprite"><div class="worker__figure">${workerMarkup(car.color)}</div></div>`;
  dom.workerLayer.append(worker);

  const width = worker.offsetWidth;
  const height = worker.offsetHeight;
  worker.style.left = `${-width / 2}px`;
  worker.style.top = `${-height}px`;
  const start = route.points[0];
  worker.style.transform = `translate(${start.x}px, ${start.y}px)`;

  cell.targetedBy = worker;
  car.waiting = false;
  car.activeWorkers.add(worker);
  state.workers.add(worker);
  state.maxConcurrent = Math.max(state.maxConcurrent, state.workers.size);
  state.noProgressSince = 0;

  updateCarElement(car, state.carElements.get(car.id));
  updateAutoStatus();
  if (car.people === 0) departCar(car);

  const now = performance.now();
  if (now - lastSpawnSoundAt > 90) {
    lastSpawnSoundAt = now;
    sound.spawnWorker(car.colorIndex);
  }

  const token = state.runToken;
  runWorker(car, cell, worker, route, token).catch(() => {
    worker.remove();
    state.workers.delete(worker);
    car.activeWorkers.delete(worker);
    if (cell.targetedBy === worker) cell.targetedBy = null;
    if (token === state.runToken) {
      updateCarElement(car, state.carElements.get(car.id));
      updateAutoStatus();
      if (car.colorComplete && car.activeWorkers.size === 0) departCar(car);
      finishLevelIfReady();
    }
  });
  return true;
}

function startAutoTimer() {
  if (state.autoTimer) window.clearInterval(state.autoTimer);
  const speed = Math.max(1, state.speedMultiplier || 1);
  state.autoTimer = window.setInterval(autoTick, Math.max(30, Math.round(AUTO_STEP_MS / speed)));
}

function setGameSpeed(speed) {
  const next = Math.max(1, Math.round(speed));
  if (state.speedMultiplier === next) return;
  state.speedMultiplier = next;
  if (state.phase === 'playing' && !state.pendingWin) startAutoTimer();
}

function maybeBoostEndgame() {
  if (state.phase !== 'playing' || state.pendingWin || state.remaining <= 0) return;
  if (state.speedMultiplier > 1 || queueRemaining() > 0) return;
  setGameSpeed(3);
  showToast('发车队列已空 · 3倍速清场', 1600);
}

function gameWait(ms) {
  return wait(ms / Math.max(1, state.speedMultiplier || 1));
}
function autoTick() {
  if (
    state.phase !== 'playing' ||
    !dom.modal.hidden ||
    !clock.running ||
    state.pendingWin
  ) {
    return;
  }

  maybeBoostEndgame();

  let spawned = false;
  for (let step = 1; step <= SLOT_COUNT; step += 1) {
    const index = (state.spawnCursor + step + SLOT_COUNT) % SLOT_COUNT;
    const car = state.slots[index];
    if (!car || car.completed || car.departing || car.colorComplete) continue;
    if (car.activeWorkers.size >= MAX_SQUAD) continue;
    const cell = chooseMovableCell(car.colorIndex);
    if (!cell) continue;
    car.waiting = false;
    if (spawnWorker(car, cell)) {
      state.spawnCursor = index;
      spawned = true;
      break;
    }
  }

  state.slots.forEach(car => {
    if (!car || car.completed || car.departing || car.colorComplete) return;
    const hasTarget = availableTargetsForColor(car.colorIndex).length > 0;
    const waiting = car.activeWorkers.size === 0 && !hasTarget;
    if (car.waiting !== waiting) {
      car.waiting = waiting;
      updateCarElement(car, state.carElements.get(car.id));
    }
    syncWaitingWorker(car, waiting);
  });

  const now = performance.now();
  const allFull = state.slots.every(Boolean);
  const pendingDeparture = state.slots.some(car => car && car.colorComplete);
  const departing = state.slots.some(car => car && car.departing);
  const canWork = state.slots.some(car => {
    return car && !car.completed && !car.departing && !car.colorComplete &&
      car.activeWorkers.size < MAX_SQUAD &&
      availableTargetsForColor(car.colorIndex).length > 0;
  });

  if (
    !spawned &&
    state.workers.size === 0 &&
    !canWork &&
    !pendingDeparture &&
    !departing &&
    state.remaining > 0 &&
    (allFull || queueRemaining() === 0)
  ) {
    if (!state.noProgressSince) state.noProgressSince = now;
    if (now - state.noProgressSince >= STUCK_TIMEOUT) showStuck();
  } else {
    state.noProgressSince = 0;
  }

  updateAutoStatus();
}

function showStuck() {
  if (state.phase !== 'playing' || !dom.modal.hidden) return;
  // Campaign: being walled in does not end the run — the beads already cleared become
  // an army, and the level's garrison decides the rest on the field.
  if (window.gbToBattle) {
    state.phase = 'stuck';
    pauseClock();
    updateAutoStatus();
    sound.blocked();
    window.gbToBattle('stuck');
    return;
  }
  state.phase = 'stuck';
  pauseClock();
  updateAutoStatus();
  sound.blocked();

  const html = `
    <span class="modal-kicker">FLEET BLOCKED</span>
    <h2 class="modal-title" id="modal-title">卡住了<br><em>车队无法继续</em></h2>
    <p class="modal-lead">还有珠子没有清空，但剩下的车厢都找不到可挖的目标。检查一下关卡配置，然后重新开始本关。</p>
    <div class="modal-actions">
      <button class="btn btn--primary" id="modal-primary" type="button">重新开始${arrowMarkup()}</button>
    </div>
    <p class="modal-note">如果一直卡住，请检查该颜色的珠子是否被完全封死。</p>
  `;

  openModal('stuck', html, { closable: false });
  document.getElementById('modal-primary')?.addEventListener('click', () => {
    closeModal({ resume: false });
    initLevel(state.levelIndex);
    beginRun();
  });
}



