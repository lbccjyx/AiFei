// Bead Express — Core: data, DOM, persistence, state, audio
// Loaded as a classic script; shared globals are declared in js/core.js.
'use strict';

/* ------------------------------------------------------------------------
   Data
   ------------------------------------------------------------------------ */

const COLORS = [
  { id: 'white',  name: '白色', hex: '#F2EAD9', hi: '#FFFDF6', lo: '#C8B99E', ink: '#2B2A24' },
  { id: 'purple', name: '深紫', hex: '#6C48B8', hi: '#A284E8', lo: '#3C256F', ink: '#FFFFFF' },
  { id: 'blue',   name: '蓝色', hex: '#2F7CF6', hi: '#83B7FF', lo: '#16408F', ink: '#FFFFFF' },
  { id: 'black',  name: '黑色', hex: '#2B3040', hi: '#566078', lo: '#0D1119', ink: '#FFFFFF' },
  { id: 'gray',   name: '灰色', hex: '#8C96A6', hi: '#C6CED9', lo: '#555E6D', ink: '#141821' },
  { id: 'cyan',   name: '淡蓝', hex: '#78D9F2', hi: '#C5F4FF', lo: '#3691AE', ink: '#0B3540' },
  { id: 'orange', name: '橙色', hex: '#FF8B3D', hi: '#FFC18C', lo: '#B14912', ink: '#3B1604' },
  { id: 'green',  name: '绿色', hex: '#3FC276', hi: '#91EAB1', lo: '#1D7443', ink: '#042814' },
  { id: 'pink',   name: '粉色', hex: '#F49AC2', hi: '#FFD1E6', lo: '#B85A86', ink: '#4A1830' },
  { id: 'yellow', name: '黄色', hex: '#F4D35E', hi: '#FFF0A6', lo: '#B08825', ink: '#3D2A00' },
  { id: 'brown',  name: '棕色', hex: '#A9714B', hi: '#D6A077', lo: '#6B4026', ink: '#FFFFFF' },
  { id: 'teal',   name: '青色', hex: '#5FD3B3', hi: '#A6F0DA', lo: '#2C8B73', ink: '#063A30' }
];

const LEVELS = PICTURES;

const STORE_KEY = 'beadExpress.v3';
const SLOT_COUNT = 4;
const COLOR_COUNT = COLORS.length;
const QUEUE_COLS = 4;
const QUEUE_SELECT_ROWS = 1;
const QUEUE_VISIBLE_ROWS = 2;
const MAX_SQUAD = 36;
const AUTO_STEP_MS = 120;
const STUCK_TIMEOUT = 1400;
const MIN_REGION_SIZE = 15;
const MAX_REGION_SIZE = 40;

/*
 * 棋盘尺寸配置（单位：CSS px）。
 * cols / rows: 0 = 使用当前关卡；>0 = 所有关卡统一使用这个行列数。
 * width / height: 棋盘内容的最大宽/高；0 = 跟随屏幕自适应。
 * cell: 单个格子的固定边长；0 = 自适应。
 * gap: 珠子之间的固定间距；0 = 按格子大小自动计算。
 * minCell / maxCell: 自适应时的格子上下限；0 = 使用内置值。
 * 也可用 URL 参数临时覆盖：?boardCols=15&boardRows=12&boardCell=28。
 */
const BOARD_CONFIG = {
  cols: 0,
  rows: 0,
  width: 0,
  height: 0,
  cell: 0,
  gap: 0,
  minCell: 0,
  maxCell: 0
};

function applyBoardConfigFromUrl() {
  const params = new URLSearchParams(window.location.search);
  const fields = {
    boardCols: 'cols',
    boardRows: 'rows',
    boardWidth: 'width',
    boardHeight: 'height',
    boardCell: 'cell',
    boardGap: 'gap',
    boardMinCell: 'minCell',
    boardMaxCell: 'maxCell'
  };
  Object.entries(fields).forEach(([query, key]) => {
    if (!params.has(query)) return;
    const value = Number(params.get(query));
    if (Number.isFinite(value) && value >= 0) BOARD_CONFIG[key] = value;
  });
}

applyBoardConfigFromUrl();
window.BOARD_CONFIG = BOARD_CONFIG;

/* ------------------------------------------------------------------------
   Helpers
   ------------------------------------------------------------------------ */

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

function shuffle(array) {
  for (let i = array.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [array[i], array[j]] = [array[j], array[i]];
  }
  return array;
}

function distribute(total, parts) {
  const base = Math.floor(total / parts);
  const remainder = total % parts;
  return Array.from({ length: parts }, (_, index) => base + (index < remainder ? 1 : 0));
}

function formatTime(ms) {
  const safeMs = Number.isFinite(ms) ? ms : 0;
  const totalSeconds = Math.max(0, Math.floor(safeMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

function formatNumber(value) {
  const safe = Number.isFinite(value) ? value : 0;
  return Math.max(0, Math.round(safe)).toLocaleString('en-US');
}

function rgba(hex, alpha) {
  const clean = hex.replace('#', '');
  const value = clean.length === 3
    ? clean.split('').map(char => char + char).join('')
    : clean;
  const number = parseInt(value, 16);
  const r = (number >> 16) & 255;
  const g = (number >> 8) & 255;
  const b = number & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function starMarkup() {
  return '<span class="star" aria-hidden="true"></span>';
}

function arrowMarkup() {
  return `<svg class="btn__arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12h16M14 6l6 6-6 6"/></svg>`;
}

function neighborKeys(key, cols, rows) {
  const row = Math.floor(key / cols);
  const column = key % cols;
  const result = [];
  if (row > 0) result.push(key - cols);
  if (row < rows - 1) result.push(key + cols);
  if (column > 0) result.push(key - 1);
  if (column < cols - 1) result.push(key + 1);
  return result;
}

const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
const reducedMotion = () => motionQuery.matches;

/* ------------------------------------------------------------------------
   DOM
   ------------------------------------------------------------------------ */

const dom = {
  app: document.getElementById('app'),
  topbar: document.querySelector('.topbar'),
  subbar: document.querySelector('.subbar'),
  stage: document.getElementById('stage'),
  quarry: document.getElementById('quarry'),
  board: document.getElementById('board'),
  boardColumn: document.getElementById('board-column'),
  bezel: document.querySelector('.board-bezel'),
  slots: document.getElementById('slots'),
  dock: document.querySelector('.dock'),
  footer: document.querySelector('.footer'),
  queueList: document.getElementById('queue-list'),
  queueCount: document.getElementById('queue-count'),
  queueHidden: document.getElementById('queue-hidden'),
  queue: document.querySelector('.queue'),
  hudLevel: document.getElementById('hud-level'),
  levelCell: document.getElementById('hud-level-cell'),
  hudScore: document.getElementById('hud-score'),
  hudTime: document.getElementById('hud-time'),
  hudRemaining: document.getElementById('hud-remaining'),
  regionCleared: document.getElementById('region-cleared'),
  regionTotal: document.getElementById('region-total'),
  stationCode: document.getElementById('station-code'),
  stationName: document.getElementById('station-name'),
  veinCode: document.getElementById('vein-code'),
  veinRegions: document.getElementById('vein-regions'),
  autoStatus: document.getElementById('auto-status'),
  autoStatusText: document.getElementById('auto-status-text'),
  toastWrap: document.getElementById('toast-wrap'),
  workerLayer: document.getElementById('worker-layer'),
  flyLayer: document.getElementById('fly-layer'),
  modal: document.getElementById('modal'),
  modalCard: document.getElementById('modal-card'),
  modalContent: document.getElementById('modal-content'),
  modalClose: document.getElementById('modal-close'),
  soundButton: document.getElementById('btn-sound'),
  helpButton: document.getElementById('btn-help'),
  confetti: document.getElementById('confetti')
};

/* ------------------------------------------------------------------------
   Persistence
   ------------------------------------------------------------------------ */

function loadSave() {
  const fallback = { unlocked: 0, best: {}, sound: true };
  try {
    const raw = window.localStorage.getItem(STORE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    const cleanBest = {};
    if (parsed.best && typeof parsed.best === 'object') {
      Object.entries(parsed.best).forEach(([key, value]) => {
        if (
          value &&
          Number.isFinite(value.score) &&
          Number.isFinite(value.time) &&
          Number.isFinite(value.stars)
        ) {
          cleanBest[key] = {
            score: Math.max(0, Math.round(value.score)),
            time: Math.max(0, Math.round(value.time)),
            stars: clamp(Math.round(value.stars), 1, 3)
          };
        }
      });
    }
    return {
      unlocked: Number.isInteger(parsed.unlocked) ? clamp(parsed.unlocked, 0, LEVELS.length - 1) : 0,
      best: cleanBest,
      sound: parsed.sound !== false
    };
  } catch (error) {
    return fallback;
  }
}

function persistSave() {
  try {
    window.localStorage.setItem(STORE_KEY, JSON.stringify(save));
  } catch (error) {
    /* Storage can be unavailable; the game still works for this session. */
  }
}

const save = loadSave();

/* ------------------------------------------------------------------------
   State
   ------------------------------------------------------------------------ */

const state = {
  levelIndex: 0,
  level: LEVELS[0],
  cells: [],
  regions: [],
  movableColors: new Set(),
  movableCells: new Set(),
  cars: [],
  queue: [],
  queueTotal: 0,
  slots: Array(SLOT_COUNT).fill(null),
  carElements: new Map(),
  newCarIds: new Set(),
  queueNewIds: new Set(),
  workers: new Set(),
  workerSeq: 0,
  runToken: 0,
  clearedRegions: 0,
  total: 0,
  remaining: 0,
  score: 0,
  dispatched: 0,
  maxConcurrent: 0,
  spawnCursor: -1,
  autoTimer: 0,
  speedMultiplier: 1,
  lastProgressAt: 0,
  noProgressSince: 0,
  phase: 'ready',
  pendingWin: false,
  finished: false,
  finalElapsed: 0,
  modalMode: null,
  modalPaused: false,
  previousFocus: null,
  autoPaused: false,
  resizeRaf: 0
};

const clock = {
  base: 0,
  startedAt: null,
  running: false
};

/* ------------------------------------------------------------------------
   Audio
   ------------------------------------------------------------------------ */

class SoundEngine {
  constructor() {
    this.context = null;
    this.master = null;
    this.musicGain = null;
    this.musicTimer = null;
    this.musicOn = false;
    this.musicStep = 0;
    this.enabled = save.sound !== false;
  }

  unlock() {
    if (!this.enabled) return;
    try {
      if (!this.context) {
        const AudioCtor = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtor) return;
        this.context = new AudioCtor();
        this.master = this.context.createGain();
        this.master.gain.value = 0.52;
        this.master.connect(this.context.destination);
        this.musicGain = this.context.createGain();
        this.musicGain.gain.value = 0;
        this.musicGain.connect(this.master);
      }
      if (this.context.state === 'suspended') {
        this.context.resume();
      }
    } catch (error) {
      this.context = null;
      this.master = null;
    }
  }

  tone(frequency, options = {}) {
    if (!this.enabled) return;
    this.unlock();
    if (!this.context || !this.master) return;

    const {
      duration = 0.14,
      type = 'sine',
      gain = 0.025,
      end = null,
      delay = 0,
      attack = 0.008,
      bus = null
    } = options;

    try {
      const start = this.context.currentTime + delay;
      const oscillator = this.context.createOscillator();
      const envelope = this.context.createGain();

      oscillator.type = type;
      oscillator.frequency.setValueAtTime(Math.max(20, frequency), start);
      if (end) {
        oscillator.frequency.exponentialRampToValueAtTime(Math.max(20, end), start + duration);
      }

      envelope.gain.setValueAtTime(0.0001, start);
      envelope.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), start + attack);
      envelope.gain.exponentialRampToValueAtTime(0.0001, start + duration);

      oscillator.connect(envelope);
      envelope.connect(bus || this.master);
      oscillator.start(start);
      oscillator.stop(start + duration + 0.03);
    } catch (error) {
      /* Audio is decorative; never let it interrupt the game. */
    }
  }

  pick(combo) {
    const notes = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66];
    const index = clamp(Math.floor((combo - 1) / 2), 0, notes.length - 1);
    this.tone(notes[index], { type: 'triangle', gain: 0.031, duration: 0.13 });
    this.tone(notes[index] * 2, { type: 'sine', gain: 0.011, duration: 0.08, delay: 0.012 });
  }

  auto() {
    this.tone(720, { type: 'triangle', gain: 0.009, duration: 0.055 });
  }

  noise(options = {}) {
    if (!this.enabled) return;
    this.unlock();
    if (!this.context || !this.master) return;

    const { duration = 0.07, gain = 0.018, frequency = 1800, delay = 0 } = options;
    try {
      const rate = this.context.sampleRate;
      const length = Math.max(1, Math.floor(rate * duration));
      const buffer = this.context.createBuffer(1, length, rate);
      const data = buffer.getChannelData(0);
      for (let index = 0; index < length; index += 1) {
        const fade = 1 - index / length;
        data[index] = (Math.random() * 2 - 1) * fade;
      }

      const start = this.context.currentTime + delay;
      const source = this.context.createBufferSource();
      const filter = this.context.createBiquadFilter();
      const envelope = this.context.createGain();
      source.buffer = buffer;
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(frequency, start);
      envelope.gain.setValueAtTime(gain, start);
      envelope.gain.exponentialRampToValueAtTime(0.0001, start + duration);
      source.connect(filter);
      filter.connect(envelope);
      envelope.connect(this.master);
      source.start(start);
      source.stop(start + duration + 0.02);
    } catch (error) {
      /* Audio is decorative. */
    }
  }

  spawnWorker(pitch = 0) {
    const base = 190 + pitch * 9;
    this.tone(base, { type: 'sine', gain: 0.022, duration: 0.16, end: base * 2.4 });
    this.tone(base * 2.2, { type: 'triangle', gain: 0.012, duration: 0.12, end: base * 1.1, delay: 0.05 });
    this.noise({ duration: 0.025, gain: 0.006, frequency: 1100 });
  }

  placeCar() {
    this.tone(96, { type: 'square', gain: 0.024, duration: 0.12, end: 58 });
    this.noise({ duration: 0.07, gain: 0.018, frequency: 700 });
    this.tone(240, { type: 'square', gain: 0.012, duration: 0.06, end: 170, delay: 0.05 });
  }

  breakBead() {
    // Bright coin-like chime: a quick high sparkle followed by a soft bell.
    [
      [1318.51, 0.018, 0],
      [1760.0, 0.014, 0.026],
      [2093.0, 0.011, 0.052],
      [2637.02, 0.007, 0.078]
    ].forEach(([frequency, gain, delay]) => {
      this.tone(frequency, {
        type: 'sine',
        gain,
        duration: 0.22,
        delay,
        attack: 0.004
      });
    });
    this.tone(880, { type: 'triangle', gain: 0.006, duration: 0.16, delay: 0.01 });
  }

  blocked() {
    this.tone(178, { type: 'triangle', gain: 0.03, duration: 0.16, end: 96 });
    this.tone(92, { type: 'sine', gain: 0.018, duration: 0.12, delay: 0.03 });
  }

  park() {
    this.tone(392, { type: 'triangle', gain: 0.018, duration: 0.09 });
    this.tone(587.33, { type: 'triangle', gain: 0.014, duration: 0.1, delay: 0.06 });
  }

  unlockColor() {
    this.tone(659.25, { type: 'triangle', gain: 0.02, duration: 0.22 });
    this.tone(987.77, { type: 'sine', gain: 0.015, duration: 0.36, delay: 0.08 });
  }

  full() {
    [523.25, 659.25, 783.99].forEach((note, index) => {
      this.tone(note, { type: 'triangle', gain: 0.018, duration: 0.3, delay: index * 0.03 });
    });
  }

  depart() {
    this.tone(190, { type: 'triangle', gain: 0.022, duration: 0.2, end: 145 });
    this.tone(392, { type: 'sine', gain: 0.014, duration: 0.42, end: 640, delay: 0.06 });
    this.tone(640, { type: 'sine', gain: 0.01, duration: 0.32, end: 430, delay: 0.22 });
  }

  startMusic() {
    if (!this.enabled) return;
    this.unlock();
    if (!this.context || !this.musicGain) return;
    this.musicOn = true;
    this.musicGain.gain.cancelScheduledValues(this.context.currentTime);
    this.musicGain.gain.setTargetAtTime(0.5, this.context.currentTime, 0.35);
    if (this.musicTimer) return;

    const melody = [
      261.63, 329.63, 392.0, 523.25,
      392.0, 329.63, 293.66, 349.23,
      440.0, 587.33, 440.0, 349.23
    ];
    const bass = [130.81, 146.83, 164.81, 196.0];

    const tick = () => {
      if (!this.enabled || !this.musicOn || !this.context) return;
      const index = this.musicStep % melody.length;
      const note = melody[index];
      this.tone(note, {
        type: 'triangle',
        gain: 0.014,
        duration: 0.42,
        attack: 0.03,
        bus: this.musicGain
      });
      this.tone(note * 2, {
        type: 'sine',
        gain: 0.0035,
        duration: 0.3,
        delay: 0.04,
        attack: 0.02,
        bus: this.musicGain
      });
      if (index % 4 === 0) {
        this.tone(bass[Math.floor(index / 4) % bass.length], {
          type: 'sine',
          gain: 0.008,
          duration: 1.25,
          attack: 0.06,
          bus: this.musicGain
        });
      }
      this.musicStep += 1;
    };

    tick();
    this.musicTimer = window.setInterval(tick, 460);
  }

  stopMusic() {
    this.musicOn = false;
    if (this.musicTimer) {
      window.clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
    if (this.context && this.musicGain) {
      this.musicGain.gain.cancelScheduledValues(this.context.currentTime);
      this.musicGain.gain.setTargetAtTime(0, this.context.currentTime, 0.3);
    }
  }

  start() {
    [392, 523.25, 659.25].forEach((note, index) => {
      this.tone(note, { type: 'triangle', gain: 0.021, duration: 0.3, delay: index * 0.06 });
    });
  }

  win() {
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.51];
    notes.forEach((note, index) => {
      this.tone(note, {
        type: 'triangle',
        gain: 0.022,
        duration: 0.5,
        delay: index * 0.105
      });
    });
    this.tone(261.63, { type: 'sine', gain: 0.015, duration: 1.1, delay: 0.05 });
  }

  toggle() {
    this.enabled = !this.enabled;
    if (this.enabled) {
      this.unlock();
      this.tone(698, { type: 'triangle', gain: 0.02, duration: 0.11 });
      if (typeof state !== 'undefined' && state.phase === 'playing') this.startMusic();
    } else {
      this.stopMusic();
    }
    updateSoundButton();
    persistSave();
  }
}

const sound = new SoundEngine();

