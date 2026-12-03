// The player's side of the battle: what a "company" (军团) is, which companies are
// selected, and which order is being given. This module holds no DOM and no rendering:
// app.js reads it, render.js draws from it, sim.js executes the orders it issues.

import { issueOrder, clearOrder } from './sim.js';

export const CORPS = ['infantry', 'archers', 'cavalry'];

export const CORPS_META = {
  infantry: { label: '步兵', en: 'Foot', types: ['spear', 'sword'] },
  archers: { label: '弓箭手', en: 'Archers', types: ['archer'] },
  cavalry: { label: '骑兵', en: 'Horse', types: ['cavalry'] },
};

export const ORDERS = {
  advance: { label: '前进', en: 'Advance', hint: '军团向前推进，接敌后自动交战' },
  charge: { label: '冲锋', en: 'Charge', hint: '全军压上，骑兵获得一次冲锋加成' },
  hold: { label: '守住', en: 'Hold', hint: '停在原地，保持阵线，弓箭手继续射击' },
  withdraw: { label: '撤退', en: 'Withdraw', hint: '向后撤，弓箭手边走边射' },
  follow: { label: '跟随', en: 'Follow', hint: '跟随选中的友军军团' },
  focus: { label: '集火', en: 'Focus', hint: '优先攻击选中的敌军军团' },
  flank: { label: '包抄', en: 'Flank', hint: '绕到敌军侧翼或后方再冲进去' },
  move: { label: '移动', en: 'Move', hint: '走到指定位置并守住' },
};

// Which corps a unit type belongs to.
export function corpsOf(type) {
  if (type === 'cavalry') return 'cavalry';
  if (type === 'archer') return 'archers';
  return 'infantry';
}

// Orders a corps can be given. Archers do not charge or flank; only horse flanks.
export const CORPS_ORDERS = {
  infantry: ['advance', 'charge', 'hold', 'withdraw', 'follow', 'focus', 'move'],
  archers: ['advance', 'hold', 'withdraw', 'follow', 'focus', 'move'],
  cavalry: ['advance', 'charge', 'hold', 'withdraw', 'follow', 'focus', 'flank', 'move'],
};

// Orders that need the player to click a regiment before they can be issued.
const NEEDS_TARGET = { follow: 'friendly', focus: 'enemy', flank: 'enemy' };

export class Commander {
  constructor(state) {
    this.state = state;
    this.team = state.playerTeam;
    this.selected = new Set(); // regiment ids
    this.armed = null; // order key waiting for a target click
    this.flash = 0; // seconds left on the "order given" pulse
    this.lastMessage = '';
  }

  get enemyTeam() {
    return this.state.teams.find((t) => t.index !== this.team) ?? null;
  }

  regiments(corps, team = this.team) {
    return this.state.regiments.filter((r) => r.team === team && corpsOf(r.type) === corps);
  }

  living(corps) {
    return this.regiments(corps).filter((r) => r.alive > 0 && !r.routed);
  }

  // Everything the player currently has under command.
  selectedRegiments() {
    const out = [];
    for (const id of this.selected) {
      const reg = this.state.regiments[id];
      if (reg && reg.alive > 0 && !reg.routed) out.push(reg);
    }
    return out;
  }

  isSelected(reg) {
    return this.selected.has(reg.id);
  }

  // "步兵 + 弓箭手", for messages.
  describeSelection() {
    const kinds = new Set(this.selectedRegiments().map((r) => corpsOf(r.type)));
    const labels = [...kinds].map((c) => CORPS_META[c].label);
    if (!labels.length) return '部队';
    return labels.length === CORPS.length ? '全军' : labels.join(' + ');
  }

  // Everything the command panel needs for one corps, in one call.
  status(corps) {
    const all = this.regiments(corps);
    const live = all.filter((r) => r.alive > 0);
    const fighting = live.filter((r) => !r.routed);
    const men = fighting.reduce((n, r) => n + r.alive, 0);
    const total = all.reduce((n, r) => n + r.count, 0);
    const types = new Set(fighting.map((r) => r.order.type));
    const order = types.size === 1 ? [...types][0] : types.size ? 'mixed' : 'done';
    return {
      corps,
      men,
      total,
      lost: total - men,
      alive: fighting.length > 0,
      breaking: live.length > 0 && fighting.length === 0,
      order,
      label: order === 'mixed' ? '各自为战' : ORDERS[order]?.label ?? '自由作战',
      selected: all.some((r) => this.selected.has(r.id)),
      armed: this.armed,
    };
  }

  corpsList() {
    return CORPS.map((c) => this.status(c));
  }

  select(corps) {
    const live = this.living(corps);
    if (!live.length) return false;
    this.selected = new Set(live.map((r) => r.id));
    this.armed = null;
    this.lastMessage = '';
    return true;
  }

  // Box selection: whatever companies are inside become the army under command.
  selectIds(ids) {
    const live = ids
      .map((id) => this.state.regiments[id])
      .filter((r) => r && r.team === this.team && r.alive > 0 && !r.routed);
    this.selected = new Set(live.map((r) => r.id));
    this.armed = null;
    this.lastMessage = '';
    return live.length > 0;
  }

  selectAll() {
    this.selected = new Set(
      this.state.regiments.filter((r) => r.team === this.team && r.alive > 0 && !r.routed).map((r) => r.id),
    );
    this.armed = null;
    return this.selected.size > 0;
  }

  clearSelection() {
    this.selected.clear();
    this.armed = null;
    this.lastMessage = '';
  }

  // Issue an order to every selected company that can perform it. follow/focus/flank
  // arm the commander and wait for the next click on a regiment.
  order(type) {
    const live = this.selectedRegiments();
    if (!live.length) return { ok: false, message: '先选择部队' };
    const able = live.filter((r) => CORPS_ORDERS[corpsOf(r.type)].includes(type));
    if (!able.length) return { ok: false, message: `${ORDERS[type].label}：所选部队无法执行` };
    if (NEEDS_TARGET[type]) {
      this.armed = type;
      const what = NEEDS_TARGET[type] === 'enemy' ? '敌军' : '友军';
      const msg = `${ORDERS[type].label}：点击一个${what}军团`;
      this.lastMessage = msg;
      return { ok: false, armed: true, message: msg };
    }
    let n = 0;
    for (const reg of able) if (issueOrder(this.state, reg, type)) n++;
    this.lastMessage = `${this.describeSelection()} · ${ORDERS[type].label}`;
    this.flash = 0.5;
    return { ok: n > 0, message: this.lastMessage, count: n };
  }

  // A point on the ground: every selected company marches there, keeping the shape it
  // already has, so a group move looks like a group move instead of a pile-up.
  moveTo(x, y) {
    const live = this.selectedRegiments();
    if (!live.length) return { ok: false, message: '先选择部队' };
    let cx = 0, cy = 0;
    for (const r of live) {
      cx += r.cx;
      cy += r.cy;
    }
    cx /= live.length;
    cy /= live.length;
    let n = 0;
    for (const r of live) {
      const ox = Math.max(-180, Math.min(180, r.cx - cx));
      const oy = Math.max(-180, Math.min(180, r.cy - cy));
      if (issueOrder(this.state, r, 'move', { x: x + ox, y: y + oy })) n++;
    }
    this.lastMessage = `${this.describeSelection()} · 移动`;
    this.flash = 0.4;
    return { ok: n > 0, message: this.lastMessage, count: n };
  }

  // A tap on an enemy company: attack it. Archers volley at it, horse charge it,
  // foot press on it.
  attack(reg) {
    const live = this.selectedRegiments();
    if (!live.length) return { ok: false, message: '先选择部队' };
    if (!reg || reg.team === this.team || reg.alive === 0) return { ok: false };
    let n = 0;
    for (const r of live) {
      if (!CORPS_ORDERS[corpsOf(r.type)].includes('focus')) continue;
      if (issueOrder(this.state, r, 'focus', { targetId: reg.id })) n++;
    }
    this.lastMessage = `${this.describeSelection()} · 攻击「${reg.name}」`;
    this.flash = 0.5;
    return { ok: n > 0, message: this.lastMessage, count: n };
  }

  // A click on the field while an order is armed: is this the target it wants?
  aim(reg) {
    const type = this.armed;
    if (!type || !reg || reg.alive === 0) return { ok: false };
    const wantsFriend = NEEDS_TARGET[type] === 'friendly';
    if (wantsFriend && reg.team !== this.team) return { ok: false, message: '跟随需要选择友军军团' };
    if (!wantsFriend && reg.team === this.team) return { ok: false, message: '目标必须是敌军军团' };
    if (wantsFriend && this.selected.has(reg.id)) return { ok: false, message: '不能跟随自己' };

    const live = this.selectedRegiments();
    let n = 0;
    for (const r of live) {
      if (!CORPS_ORDERS[corpsOf(r.type)].includes(type)) continue;
      const opts = wantsFriend ? { followId: reg.id } : { targetId: reg.id };
      if (issueOrder(this.state, r, type, opts)) n++;
    }
    const targetLabel = `${CORPS_META[corpsOf(reg.type)].label}军团「${reg.name}」`;
    this.lastMessage = `${this.describeSelection()} · ${ORDERS[type].label} → ${targetLabel}`;
    this.armed = null;
    this.flash = 0.5;
    return { ok: n > 0, message: this.lastMessage };
  }

  cancel() {
    if (this.armed) {
      this.armed = null;
      this.lastMessage = '已取消';
      return true;
    }
    if (this.selected.size) {
      this.clearSelection();
      return true;
    }
    return false;
  }

  // Free the selected companies from their orders and hand them back to their own AI.
  release() {
    const live = this.selectedRegiments();
    for (const reg of live) clearOrder(this.state, reg);
    if (live.length) this.lastMessage = `${this.describeSelection()} · 自由作战`;
    return live.length;
  }

  // Drop a selection whose regiments have all died or run.
  prune() {
    for (const id of [...this.selected]) {
      const reg = this.state.regiments[id];
      if (!reg || reg.alive === 0 || reg.routed) this.selected.delete(id);
    }
  }

  tick(dt) {
    if (this.flash > 0) this.flash = Math.max(0, this.flash - dt);
  }
}
