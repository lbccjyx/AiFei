// Bead Express — UI: effects, modals, result, lifecycle, events
// Loaded as a classic script; shared globals are declared in js/core.js.
'use strict';

/* ------------------------------------------------------------------------
   Effects
   ------------------------------------------------------------------------ */

function animateFlight(fromRect, toRect, color) {
  if (reducedMotion()) return;

  const size = clamp(fromRect.width * 0.7, 14, 30);
  const startX = fromRect.left + fromRect.width / 2 - size / 2;
  const startY = fromRect.top + fromRect.height / 2 - size / 2;
  const endX = toRect.left + toRect.width / 2 - size / 2;
  const endY = toRect.top + toRect.height / 2 - size / 2;
  const deltaX = endX - startX;
  const deltaY = endY - startY;
  const arc = Math.min(88, 30 + Math.abs(deltaX) * 0.12);

  const bead = document.createElement('div');
  bead.className = 'flying-bead';
  bead.style.width = `${size}px`;
  bead.style.height = `${size}px`;
  bead.style.left = `${startX}px`;
  bead.style.top = `${startY}px`;
  bead.style.setProperty('--b', color.hex);
  bead.style.setProperty('--b-hi', color.hi);
  bead.style.setProperty('--b-lo', color.lo);
  dom.flyLayer.append(bead);

  bead.animate(
    [
      { transform: 'translate(0, 0) scale(1) rotate(0deg)', opacity: 1 },
      {
        transform: `translate(${deltaX * 0.48}px, ${deltaY * 0.48 - arc}px) scale(0.78) rotate(120deg)`,
        opacity: 1,
        offset: 0.52
      },
      {
        transform: `translate(${deltaX}px, ${deltaY}px) scale(0.28) rotate(200deg)`,
        opacity: 0.2
      }
    ],
    { duration: 430, easing: 'cubic-bezier(0.3, 0.72, 0.32, 1)' }
  ).finished
    .then(() => bead.remove())
    .catch(() => bead.remove());
}

function animatePickRing(rect, color) {
  if (reducedMotion()) return;
  const ring = document.createElement('div');
  ring.className = 'fly-ring';
  const size = Math.max(rect.width * 1.25, 20);
  ring.style.width = `${size}px`;
  ring.style.height = `${size}px`;
  ring.style.left = `${rect.left + rect.width / 2 - size / 2}px`;
  ring.style.top = `${rect.top + rect.height / 2 - size / 2}px`;
  ring.style.setProperty('--ring-color', rgba(color.hex, 0.85));
  dom.flyLayer.append(ring);

  ring.animate(
    [
      { transform: 'scale(0.55)', opacity: 0.85 },
      { transform: 'scale(1.45)', opacity: 0 }
    ],
    { duration: 380, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' }
  ).finished
    .then(() => ring.remove())
    .catch(() => ring.remove());
}

function animateScoreFloat(rect, points, multiplier) {
  if (reducedMotion()) return;
  const label = document.createElement('div');
  label.className = 'score-float';
  label.style.left = `${rect.left + rect.width / 2}px`;
  label.style.top = `${rect.top + rect.height / 2}px`;
  label.innerHTML = `+${points}${multiplier > 1 ? `<small>×${multiplier}</small>` : ''}`;
  dom.flyLayer.append(label);

  label.animate(
    [
      { transform: 'translate(-50%, -30%) scale(0.86)', opacity: 0 },
      { transform: 'translate(-50%, -70%) scale(1.03)', opacity: 1, offset: 0.24 },
      { transform: 'translate(-50%, -150%) scale(0.98)', opacity: 0 }
    ],
    { duration: 720, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' }
  ).finished
    .then(() => label.remove())
    .catch(() => label.remove());
}

function showToast(html, duration = 2900) {
  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.innerHTML = html;
  dom.toastWrap.append(toast);

  while (dom.toastWrap.children.length > 2) {
    dom.toastWrap.firstElementChild?.remove();
  }

  window.setTimeout(() => {
    toast.classList.add('is-out');
    window.setTimeout(() => toast.remove(), 220);
  }, duration);
}

let confettiFrame = 0;

function launchConfetti() {
  if (reducedMotion()) return;
  const canvas = dom.confetti;
  const context = canvas.getContext('2d');
  if (!context) return;

  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const width = window.innerWidth;
  const height = window.innerHeight;
  canvas.width = Math.floor(width * dpr);
  canvas.height = Math.floor(height * dpr);
  canvas.style.display = 'block';
  context.setTransform(dpr, 0, 0, dpr, 0, 0);

  const palette = [...COLORS.map(color => color.hex), '#F7C65B', '#FFF5D6'];
  const particles = Array.from({ length: 120 }, () => {
    const fromTop = Math.random() < 0.4;
    return {
      x: fromTop ? Math.random() * width : width / 2 + (Math.random() - 0.5) * width * 0.5,
      y: fromTop ? -20 - Math.random() * height * 0.2 : height * 0.32 + (Math.random() - 0.5) * 60,
      vx: (Math.random() - 0.5) * 5.2,
      vy: fromTop ? 2 + Math.random() * 3 : -7 - Math.random() * 5,
      size: 4 + Math.random() * 7,
      color: palette[Math.floor(Math.random() * palette.length)],
      rotation: Math.random() * Math.PI,
      spin: (Math.random() - 0.5) * 0.28,
      shape: Math.random() < 0.58 ? 'rect' : 'circle',
      drag: 0.992,
      gravity: 0.19 + Math.random() * 0.08
    };
  });

  const started = performance.now();
  window.cancelAnimationFrame(confettiFrame);

  const frame = now => {
    const elapsed = now - started;
    const alpha = elapsed > 2500 ? Math.max(0, 1 - (elapsed - 2500) / 600) : 1;
    const cardRect = !dom.modal.hidden ? dom.modalCard.getBoundingClientRect() : null;
    const cardPad = 12;
    context.clearRect(0, 0, width, height);
    particles.forEach(particle => {
      particle.vx *= particle.drag;
      particle.vy = particle.vy * particle.drag + particle.gravity;
      particle.x += particle.vx;
      particle.y += particle.vy;
      particle.rotation += particle.spin;

      if (
        cardRect &&
        particle.x > cardRect.left - cardPad &&
        particle.x < cardRect.right + cardPad &&
        particle.y > cardRect.top - cardPad &&
        particle.y < cardRect.bottom + cardPad
      ) {
        return;
      }

      context.save();
      context.globalAlpha = alpha;
      context.translate(particle.x, particle.y);
      context.rotate(particle.rotation);
      context.fillStyle = particle.color;
      if (particle.shape === 'rect') {
        context.fillRect(-particle.size / 2, -particle.size * 0.28, particle.size, particle.size * 0.56);
      } else {
        context.beginPath();
        context.arc(0, 0, particle.size * 0.34, 0, Math.PI * 2);
        context.fill();
      }
      context.restore();
    });

    if (elapsed < 3200) {
      confettiFrame = requestAnimationFrame(frame);
    } else {
      context.clearRect(0, 0, width, height);
      canvas.style.display = 'none';
    }
  };

  confettiFrame = requestAnimationFrame(frame);
}

function stopConfetti() {
  if (confettiFrame) {
    window.cancelAnimationFrame(confettiFrame);
    confettiFrame = 0;
  }
  const context = dom.confetti.getContext('2d');
  if (context) {
    context.clearRect(0, 0, dom.confetti.width, dom.confetti.height);
  }
  dom.confetti.style.display = 'none';
}

/* ------------------------------------------------------------------------
   Result
   ------------------------------------------------------------------------ */

function starsFor(elapsedMs) {
  const targetMs = state.level.target * 1000;
  if (elapsedMs <= targetMs) return 3;
  if (elapsedMs <= targetMs * 1.35) return 2;
  return 1;
}

function completeLevel() {
  if (state.finished) return;
  // Campaign: a cleared wall marches straight to the battlefield, and the result sheet
  // waits until the battle is fought.
  if (window.gbToBattle) {
    state.finished = true;
    window.gbToBattle('clear');
    return;
  }
  state.finished = true;
  state.phase = 'result';

  const elapsed = state.finalElapsed || currentElapsed();
  pauseClock();
  updateTime(elapsed);

  const liveScore = state.score;
  const clearBonus = 500;
  const timeBonus = Math.max(0, Math.round((state.level.target * 1000 - elapsed) / 1000 * 8));
  const finalScore = liveScore + clearBonus + timeBonus;
  setScore(finalScore, true);

  const stars = starsFor(elapsed);
  const bestBefore = save.best[state.levelIndex];
  const isNewBest = !bestBefore ||
    finalScore > bestBefore.score ||
    (finalScore === bestBefore.score && elapsed < bestBefore.time);

  save.best[state.levelIndex] = {
    score: finalScore,
    time: Math.round(elapsed),
    stars
  };
  if (state.levelIndex < LEVELS.length - 1) {
    save.unlocked = Math.max(save.unlocked, state.levelIndex + 1);
  }
  persistSave();

  launchConfetti();
  sound.stopMusic();
  sound.win();
  showResult({
    elapsed,
    liveScore,
    finalScore,
    clearBonus,
    timeBonus,
    stars,
    isNewBest,
    bestBefore
  });
}

function animateResultScore(element, from, to, duration = 700) {
  if (!element) return;
  if (reducedMotion()) {
    element.textContent = formatNumber(to);
    return;
  }
  const started = performance.now();
  const frame = now => {
    const progress = clamp((now - started) / duration, 0, 1);
    const eased = 1 - Math.pow(1 - progress, 3);
    element.textContent = formatNumber(from + (to - from) * eased);
    if (progress < 1) requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

/* ------------------------------------------------------------------------
   Modal
   ------------------------------------------------------------------------ */

function legendMarkup() {
  return COLORS.map(color => `
    <span class="legend__item">
      <i class="legend__bead" style="--dot:${color.hex};--dot-hi:${color.hi};--dot-lo:${color.lo}"></i>
      <span>${color.name}</span>
    </span>
  `).join('');
}

function rulesMarkup() {
  return `
    <div class="rules">
      <div class="rule">
        <span class="rule__num">01</span>
        <div>
          <b>只搬有空位的珠子</b>
          <p>每颗珠子上下左右至少有一个空位（贴着底部开口也算）才能被搬走。没有空位的珠子会一直挡在那里。</p>
        </div>
      </div>
      <div class="rule">
        <span class="rule__num">02</span>
        <div>
          <b>小兵自己找路</b>
          <p>派车后，车厢门会弹出一串小兵。每个小兵各自沿着空位寻路到珠子旁，敲碎珠子，再从开口离开；一个颜色搬空后车厢离站。</p>
        </div>
      </div>
      <div class="rule">
        <span class="rule__num">03</span>
        <div>
          <b>只有第一排可选</b>
          <p>发车队列按四列排布，只有第一排可以点选；用掉一节，同一列下面的车厢会顶上来。按住可选车厢会让同色珠子闪亮，方便定位；悬停车厢不会变黑。车厢派出后不能召回；四个车位都堵住、又没有小兵能开工，就得重开。</p>
        </div>
      </div>
    </div>
  `;
}

function openModal(mode, html, options = {}) {
  const { closable = false, focusSelector = '.btn--primary' } = options;
  const shouldPause = state.phase === 'playing' && clock.running;

  if (shouldPause) {
    pauseClock();
    state.modalPaused = true;
  }

  state.modalMode = mode;
  state.previousFocus = document.activeElement;
  dom.modalContent.innerHTML = html;
  dom.modalClose.hidden = !closable;
  dom.modal.hidden = false;
  dom.modal.classList.remove('is-closing');
  dom.modalCard.scrollTop = 0;
  document.body.classList.add('modal-open');
  dom.app.inert = true;

  window.requestAnimationFrame(() => {
    const target = dom.modalContent.querySelector(focusSelector) || dom.modalCard;
    target.focus({ preventScroll: true });
  });
}

function closeModal(options = {}) {
  const { resume = true } = options;
  if (dom.modal.hidden) return;
  if (dom.modal.classList.contains('is-closing')) return;

  dom.modal.classList.add('is-closing');
  document.body.classList.remove('modal-open');

  window.setTimeout(() => {
    dom.modal.hidden = true;
    dom.modal.classList.remove('is-closing');
    dom.modalContent.innerHTML = '';
    state.modalMode = null;
    dom.app.inert = false;

    if (resume && state.phase === 'playing' && state.modalPaused) {
      state.modalPaused = false;
      resumeClock();
    }

    if (state.previousFocus && typeof state.previousFocus.focus === 'function') {
      state.previousFocus.focus({ preventScroll: true });
    }
    state.previousFocus = null;
  }, 185);
}

function showIntro() {
  const code = String(state.levelIndex + 1).padStart(2, '0');
  const stationButtons = LEVELS.map((level, index) => {
    const number = String(index + 1).padStart(2, '0');
    const locked = false;
    const current = index === state.levelIndex;
    return `<button class="station-pick${current ? ' is-current' : ''}" data-level="${index}" type="button" ${locked ? 'disabled' : ''} title="第 ${number} 站 · ${level.name}" aria-label="第 ${number} 站，${level.name}">${number}</button>`;
  }).join('');

  const html = `
    <span class="modal-kicker">BEAD EXPRESS · 工头手册</span>
    <h2 class="modal-title" id="modal-title">把十二块颜色，<br><em>交给十二节车厢。</em></h2>
    <p class="modal-lead">珠墙只开了一面。从队列里派车，小兵会自己出来找路，把有空位的珠子一颗颗敲碎。</p>
    ${rulesMarkup()}
    <div class="legend" aria-label="彩珠颜色">${legendMarkup()}</div>
    <div class="station-picker" aria-label="选择车站">
      <span class="station-picker__label">车站</span>
      <div class="station-picker__list">${stationButtons}</div>
      <span class="station-picker__name" id="station-pick-name">${state.level.name}</span>
    </div>
    <div class="modal-actions">
      <button class="btn btn--primary" id="modal-primary" type="button">
        开工 · 第 ${code} 站 ${arrowMarkup()}
      </button>
    </div>
    <p class="modal-note">四列队列 · 只有第一排可选 · 派出不能召回 · 清空整面即过关</p>
  `;

  openModal('intro', html, { closable: false });

  dom.modalContent.querySelector('.station-picker')?.addEventListener('click', event => {
    const button = event.target.closest('.station-pick');
    if (!button || button.disabled) return;
    const index = Number(button.dataset.level);
    if (!Number.isInteger(index) || index === state.levelIndex) return;

    initLevel(index);
    const picker = dom.modalContent.querySelector('.station-picker');
    picker?.querySelectorAll('.station-pick').forEach(item => {
      item.classList.toggle('is-current', item === button);
    });
    const name = document.getElementById('station-pick-name');
    if (name) name.textContent = LEVELS[index].name;
    const primary = document.getElementById('modal-primary');
    if (primary) {
      primary.innerHTML = `开工 · 第 ${String(index + 1).padStart(2, '0')} 站 ${arrowMarkup()}`;
    }
  });

  document.getElementById('modal-primary')?.addEventListener('click', () => {
    closeModal({ resume: false });
    beginRun();
  });
}

function showHelp() {
  if (state.phase !== 'playing') return;
  const html = `
    <span class="modal-kicker">BEAD EXPRESS · 工头手册</span>
    <h2 class="modal-title" id="modal-title">怎么派，<br><em>才不堵车？</em></h2>
    <p class="modal-lead">每颗珠子周围要有空位才能搬。派车后小兵会自己寻路开工；队列按四列排布、只有第一排可选，车厢也不能召回。</p>
    ${rulesMarkup()}
    <div class="legend" aria-label="彩珠颜色">${legendMarkup()}</div>
    <div class="modal-actions">
      <button class="btn btn--primary" id="modal-primary" type="button">继续派车 ${arrowMarkup()}</button>
      <button class="btn btn--ghost" id="modal-secondary" type="button">重开本关</button>
    </div>
    <p class="modal-note">没有可选项高亮，自己看珠色、空位和队列顺序判断。车厢派出后不能召回。</p>
  `;

  openModal('help', html, { closable: true });
  document.getElementById('modal-primary')?.addEventListener('click', () => closeModal());
  document.getElementById('modal-secondary')?.addEventListener('click', () => {
    closeModal({ resume: false });
    initLevel(state.levelIndex);
    beginRun();
  });
}

function showResult(result) {
  const {
    elapsed,
    liveScore,
    finalScore,
    clearBonus,
    timeBonus,
    stars,
    isNewBest,
    bestBefore
  } = result;
  const isLast = state.levelIndex === LEVELS.length - 1;
  const nextIndex = isLast ? 0 : state.levelIndex + 1;
  const next = LEVELS[nextIndex];
  const nextCode = String(nextIndex + 1).padStart(2, '0');
  const primaryLabel = isLast
    ? `再跑一趟 · 第 ${nextCode} 站`
    : `下一站 · ${next.name}`;

  const recordLine = isNewBest
    ? `<p class="result-record">新纪录！这面珠墙记住了你的成绩。</p>`
    : bestBefore
      ? `<p class="result-record">最佳 ${formatNumber(bestBefore.score)} 分 · ${formatTime(bestBefore.time)}</p>`
      : '';

  const html = `
    <div class="result">
      <span class="modal-kicker">STATION CLEARED</span>
      <div class="stars" aria-label="获得 ${stars} 颗星">
        ${starMarkup()}
        ${starMarkup()}
        ${starMarkup()}
      </div>
      <h2 class="result-title" id="modal-title">珠墙<em>清空！</em></h2>
      <p class="result-sub">${state.level.name} · 第 ${String(state.levelIndex + 1).padStart(2, '0')} 站</p>
      <div class="result-stats">
        <div class="result-stat">
          <span>用时</span>
          <b>${formatTime(elapsed)}</b>
        </div>
        <div class="result-stat">
          <span>本局得分</span>
          <b id="result-score">${formatNumber(liveScore)}</b>
        </div>
        <div class="result-stat">
          <span>最高同时出兵</span>
          <b>${state.maxConcurrent}<small>名</small></b>
        </div>
        <div class="result-stat">
          <span>派车</span>
          <b>${state.dispatched}<small>次</small></b>
        </div>
      </div>
      <p class="result-bonus">清场奖励 <b>+${formatNumber(clearBonus)}</b> · 时间奖励 <b>+${formatNumber(timeBonus)}</b></p>
      ${recordLine}
      <div class="modal-actions">
        <button class="btn btn--primary" id="modal-primary" type="button">
          ${primaryLabel} ${arrowMarkup()}
        </button>
        <button class="btn btn--ghost" id="modal-secondary" type="button">重玩本关</button>
      </div>
    </div>
  `;

  openModal('result', html, { closable: false });
  animateResultScore(document.getElementById('result-score'), liveScore, finalScore, 720);

  dom.modalContent.querySelectorAll('.star').forEach((star, index) => {
    if (index < stars) {
      star.style.transitionDelay = `${index * 45}ms`;
      star.classList.add('is-lit');
    }
  });

  document.getElementById('modal-primary')?.addEventListener('click', () => {
    closeModal({ resume: false });
    initLevel(nextIndex);
    beginRun();
  });
  document.getElementById('modal-secondary')?.addEventListener('click', () => {
    closeModal({ resume: false });
    initLevel(state.levelIndex);
    beginRun();
  });
}

/* ------------------------------------------------------------------------
   Run control / level setup
   ------------------------------------------------------------------------ */

function beginRun() {
  if (state.phase === 'playing') return;
  state.phase = 'playing';
  state.pendingWin = false;
  state.finished = false;
  state.modalPaused = false;
  document.body.classList.remove('modal-open');
  stopConfetti();
  startClock();
  if (!navigator.userActivation || navigator.userActivation.hasBeenActive) {
    sound.unlock();
    sound.start();
    sound.startMusic();
  }
  updateBoardState(false);
  updateAutoStatus();
}

function initLevel(levelIndex) {
  pauseClock();
  resetClock();
  state.runToken += 1;

  state.phase = 'ready';
  state.levelIndex = clamp(levelIndex, 0, LEVELS.length - 1);
  state.level = configuredLevel(LEVELS[state.levelIndex]);
  state.total = 0;
  state.remaining = 0;
  state.score = 0;
  state.dispatched = 0;
  state.maxConcurrent = 0;
  state.spawnCursor = -1;
  state.noProgressSince = 0;
  state.lastProgressAt = 0;
  state.clearedRegions = 0;
  state.pendingWin = false;
  state.finished = false;
  state.finalElapsed = 0;
  state.speedMultiplier = 1;
  if (state.autoTimer) startAutoTimer();
  state.carElements.clear();
  state.workers.forEach(worker => worker.remove());
  state.workers.clear();
  dom.workerLayer.querySelectorAll('.worker--waiting').forEach(worker => worker.remove());
  state.queue = [];
  state.queueTotal = 0;
  state.newCarIds.clear();
  state.queueNewIds.clear();
  state.slots = Array(SLOT_COUNT).fill(null);
  state.movableColors = new Set();
  state.movableCells = new Set();

  const generated = generateLevel(state.level);
  state.total = generated.total;
  state.remaining = generated.total;
  state.regions = generated.regions;
  state.cars = createCars(generated.regions);
  const queued = shuffle(state.cars.slice());
  const startColors = new Set(generated.bottomColors);
  queued.sort((a, b) => Number(startColors.has(b.colorIndex)) - Number(startColors.has(a.colorIndex)));
  state.queueTotal = queued.length;
  state.queue = [];
  for (let index = 0; index < queued.length; index += QUEUE_COLS) {
    state.queue.push(queued.slice(index, index + QUEUE_COLS));
  }

  buildBoard(generated.owner);
  renderQueue();
  renderSlots(true);
  updateHud();
  updateBoardState(false);
  updateAutoStatus();

  requestAnimationFrame(() => {
    resizeBoard();
    requestAnimationFrame(resizeBoard);
  });
}

/* ------------------------------------------------------------------------
   Sizing
   ------------------------------------------------------------------------ */

function resizeBoard() {
  if (!state.level || !state.cells.length) return;

  const level = state.level;
  const quarryStyles = window.getComputedStyle(dom.quarry);
  const bezelStyles = window.getComputedStyle(dom.bezel);
  const appStyles = window.getComputedStyle(dom.app);
  const stageStyles = window.getComputedStyle(dom.stage);

  const stageWidth = dom.boardColumn.clientWidth || dom.stage.clientWidth || dom.app.clientWidth;
  const bezelPadX = parseFloat(bezelStyles.paddingLeft) + parseFloat(bezelStyles.paddingRight);
  const fitWidth = Math.max(140, stageWidth - bezelPadX - 4);

  const appPadY = parseFloat(appStyles.paddingTop) + parseFloat(appStyles.paddingBottom);
  const appGap = parseFloat(appStyles.rowGap) || 8;
  const narrow = window.innerWidth <= 680;
  const queueHeight = narrow ? (dom.queue?.offsetHeight || 0) : 0;
  const stageGap = parseFloat(stageStyles.rowGap) || 0;
  const stagePadY = parseFloat(stageStyles.paddingTop) + parseFloat(stageStyles.paddingBottom);
  const fixedHeight =
    dom.topbar.offsetHeight +
    dom.subbar.offsetHeight +
    dom.dock.offsetHeight +
    dom.footer.offsetHeight +
    queueHeight +
    stageGap +
    stagePadY +
    appPadY +
    appGap * 4;
  const quarryPadY = parseFloat(quarryStyles.paddingTop) + parseFloat(quarryStyles.paddingBottom);
  const bezelPadY = parseFloat(bezelStyles.paddingTop) + parseFloat(bezelStyles.paddingBottom);
  const plaqueHeight = document.querySelector('.quarry__plaque')?.offsetHeight || 20;
  const fitHeight = Math.max(140, window.innerHeight - fixedHeight - quarryPadY - bezelPadY - plaqueHeight - 16);

  const configWidth = Number(BOARD_CONFIG.width) || 0;
  const configHeight = Number(BOARD_CONFIG.height) || 0;
  const maxWidth = Math.max(140, configWidth > 0 ? Math.min(configWidth, fitWidth) : fitWidth);
  const maxHeight = Math.max(140, configHeight > 0 ? Math.min(configHeight, fitHeight) : fitHeight);
  const maxCell = Number(BOARD_CONFIG.maxCell) > 0 ? Number(BOARD_CONFIG.maxCell) : (narrow ? 38 : 52);
  const minCell = Number(BOARD_CONFIG.minCell) > 0 ? Number(BOARD_CONFIG.minCell) : (narrow ? 14 : 18);
  const fixedCell = Number(BOARD_CONFIG.cell) || 0;
  const configuredGap = Number(BOARD_CONFIG.gap) || 0;

  const boardStyles = window.getComputedStyle(dom.board);
  const boardBorderX = (parseFloat(boardStyles.borderLeftWidth) || 0) + (parseFloat(boardStyles.borderRightWidth) || 0);
  const boardBorderY = (parseFloat(boardStyles.borderTopWidth) || 0) + (parseFloat(boardStyles.borderBottomWidth) || 0);
  const contentMaxWidth = Math.max(1, maxWidth - boardBorderX);
  const contentMaxHeight = Math.max(1, maxHeight - boardBorderY);

  let gap = configuredGap > 0 ? configuredGap : (narrow ? 2 : 5);
  if (configuredGap > 0) {
    gap = Math.min(configuredGap, Math.max(2, Math.floor(maxWidth / (level.cols * 2))));
  }

  const availableW = (contentMaxWidth - gap * (level.cols - 1)) / level.cols;
  const availableH = (contentMaxHeight - gap * (level.rows - 1)) / level.rows;
  let cellW;
  let cellH;
  if (narrow) {
    cellW = fixedCell > 0 ? Math.min(fixedCell, availableW) : Math.min(availableW, maxCell);
    cellH = fixedCell > 0 ? Math.min(fixedCell, availableH) : Math.min(availableH, maxCell);
  } else {
    const square = Math.max(1, Math.min(availableW, availableH, fixedCell > 0 ? fixedCell : maxCell));
    cellW = square;
    cellH = square;
  }
  if (narrow && level.rows >= 30 && configuredGap <= 0) gap = 0;

  cellW = Math.max(1, (contentMaxWidth - gap * (level.cols - 1)) / level.cols);
  cellH = Math.max(1, (contentMaxHeight - gap * (level.rows - 1)) / level.rows);
  if (narrow) {
    if (fixedCell > 0) {
      cellW = Math.min(cellW, fixedCell);
      cellH = Math.min(cellH, fixedCell);
    } else {
      cellW = Math.min(cellW, maxCell);
      cellH = Math.min(cellH, maxCell);
    }
    cellW = Math.max(1, Math.floor(cellW));
    cellH = Math.max(1, Math.floor(cellH));
  } else {
    const square = Math.max(1, Math.min(availableW, availableH, fixedCell > 0 ? fixedCell : maxCell));
    cellW = square;
    cellH = square;
  }

  if (level.rows >= 30) {
    gap = 0;
    cellW = Math.max(1, contentMaxWidth / level.cols);
    cellH = Math.max(1, contentMaxHeight / level.rows);
  }

  const boardWidth = level.cols * cellW + gap * (level.cols - 1);
  const boardHeight = level.rows * cellH + gap * (level.rows - 1);

  dom.board.style.setProperty('--cell-w', `${cellW}px`);
  dom.board.style.setProperty('--cell-h', `${cellH}px`);
  dom.board.style.setProperty('--gap', `${gap}px`);
  dom.board.classList.toggle('is-dense', level.rows >= 30 || Math.min(cellW, cellH) <= 14);
  dom.board.style.width = `${boardWidth + boardBorderX}px`;
  dom.board.style.height = `${boardHeight + boardBorderY}px`;
}

function scheduleResize() {
  if (state.resizeRaf) return;
  state.resizeRaf = window.requestAnimationFrame(() => {
    state.resizeRaf = 0;
    resizeBoard();
  });
}

/* ------------------------------------------------------------------------
   Events
   ------------------------------------------------------------------------ */

function bindEvents() {
  document.addEventListener('pointerdown', () => {
    sound.unlock();
    if (state.phase === 'playing') sound.startMusic();
  }, { passive: true });

  dom.soundButton.addEventListener('click', () => sound.toggle());
  dom.helpButton.addEventListener('click', showHelp);

  if (dom.levelCell) {
    const openLevels = () => {
      if (dom.modal.hidden) showIntro();
    };
    dom.levelCell.addEventListener('click', openLevels);
    dom.levelCell.addEventListener('keydown', event => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        openLevels();
      }
    });
  }

  dom.modalClose.addEventListener('click', () => {
    if (state.modalMode === 'help') closeModal();
  });

  dom.modal.addEventListener('keydown', event => {
    if (event.key === 'Escape' && state.modalMode === 'help') {
      event.preventDefault();
      closeModal();
      return;
    }

    if (event.key !== 'Tab') return;
    const focusables = [...dom.modal.querySelectorAll(
      'button:not([disabled]):not([hidden]), [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
    )].filter(element => element.offsetParent !== null);

    if (!focusables.length) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];

    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });

  window.addEventListener('resize', scheduleResize);
  window.addEventListener('orientationchange', scheduleResize);

  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(scheduleResize).catch(() => {});
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (state.phase === 'playing' && !state.modalPaused && dom.modal.hidden) {
        pauseClock();
        state.autoPaused = true;
      }
    } else if (state.autoPaused) {
      state.autoPaused = false;
      if (state.phase === 'playing' && dom.modal.hidden) {
        resumeClock();
      }
    }
  });
}

/* ------------------------------------------------------------------------
   Boot
   ------------------------------------------------------------------------ */

function boot() {
  updateSoundButton();
  bindEvents();

  const params = new URLSearchParams(window.location.search);
  let initialLevel = save.unlocked;

  const queryLevel = Number.parseInt(params.get('level'), 10);
  if (Number.isInteger(queryLevel) && queryLevel >= 1 && queryLevel <= LEVELS.length) {
    initialLevel = queryLevel - 1;
  }

  initLevel(initialLevel);

  window.setInterval(() => {
    if (clock.running) updateTime();
  }, 200);

  state.speedMultiplier = 1;
  startAutoTimer();

  if (params.get('skipintro') === '1') {
    beginRun();
  } else {
    showIntro();
  }
}

boot();
