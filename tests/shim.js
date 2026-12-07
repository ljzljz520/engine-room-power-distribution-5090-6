/* DOM/时钟替身:在 node 中驱动 stall.js 等页面脚本 */
'use strict';

let clock = 1_000_000;
const realDateNow = Date.now;

const ctxStub = new Proxy({}, {
  get: (t, p) => (p in t ? t[p] : (typeof p === 'string' ? function () {} : undefined)),
  set: (t, p, v) => { t[p] = v; return true; }
});

class FakeEl {
  constructor(id, tag) {
    this.id = id || ''; this.tagName = tag || 'DIV';
    this.children = []; this.style = {}; this.handlers = {};
    this.disabled = false; this.value = ''; this.textContent = '';
    this._innerHTML = ''; this.className = ''; this.width = 560; this.height = 380;
  }
  addEventListener(t, f) { (this.handlers[t] = this.handlers[t] || []).push(f); }
  dispatch(t, e) { (this.handlers[t] || []).forEach(f => f.call(this, e || {})); }
  appendChild(c) { this.children.push(c); if (this.tagName === 'SELECT' && !this._vSet) { this.value = c.value; } return c; }
  set innerHTML(v) { this._innerHTML = v; this.children = []; }
  get innerHTML() { return this._innerHTML; }
  insertAdjacentHTML(pos, html) { this._innerHTML += html; }
  setPointerCapture() {}
  getBoundingClientRect() { return { left: 0, top: 0, width: 560, height: 380 }; }
  getContext() { return ctxStub; }
  find(pred) {
    for (const c of this.children) {
      if (pred(c)) return c;
      const r = c.find && c.find(pred);
      if (r) return r;
    }
    return null;
  }
}

const elements = {};
let rafCb = null;

function install() {
  Date.now = () => clock;
  const store = {};
  globalThis.localStorage = {
    getItem: k => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: k => { delete store[k]; }
  };
  globalThis.document = {
    getElementById: id => elements[id] || (elements[id] = new FakeEl(id)),
    createElement: tag => new FakeEl('', tag.toUpperCase())
  };
  globalThis.performance = { now: () => clock };
  globalThis.confirm = () => true;
  globalThis.alert = () => {};
  globalThis.requestAnimationFrame = cb => { rafCb = cb; };
  globalThis.location = { reload() {} };
}

function el(id) { return elements[id] || (elements[id] = new FakeEl(id)); }

function step(frames) {
  for (let i = 0; i < frames; i++) {
    clock += 100;
    const cb = rafCb; rafCb = null;
    if (cb) cb(clock);
  }
}
function click(elm) { elm.dispatch('click'); }
function findBtn(rootId, text) {
  const b = el(rootId).find(c => c.tagName === 'BUTTON' && (c.textContent || '').includes(text));
  if (!b) throw new Error('按钮未找到:' + text);
  return b;
}
function pourPath(slabEl, path) {
  slabEl.dispatch('pointerdown', { clientX: path[0][0], clientY: path[0][1], pointerId: 1 });
  for (let i = 1; i < path.length; i++) {
    const [x0, y0] = path[i - 1], [x1, y1] = path[i];
    const L = Math.hypot(x1 - x0, y1 - y0), n = Math.max(1, Math.ceil(L / 6));
    for (let k = 1; k <= n; k++) {
      slabEl.dispatch('pointermove', { clientX: x0 + (x1 - x0) * k / n, clientY: y0 + (y1 - y0) * k / n, pointerId: 1 });
    }
  }
  const a = path[path.length - 2], b = path[path.length - 1];
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  for (let k = 1; k <= 4; k++) {
    slabEl.dispatch('pointermove', {
      clientX: b[0] + (b[0] - a[0]) / L * k * 6,
      clientY: b[1] + (b[1] - a[1]) / L * k * 6,
      pointerId: 1
    });
  }
  slabEl.dispatch('pointerup', { pointerId: 1 });
  step(5);
}
function restore() { Date.now = realDateNow; }

module.exports = { install, el, step, click, findBtn, pourPath, restore };
