/*
 * 夜渡 · 全船共享状态(localStorage)。
 * 轮机配电、浇线炉、船员协作舱三个页面经由此处交换:
 * 航程钟、余电表读数、料份台账、开炉用料记录、对照件/现场证据、结算记录。
 */
(function (root) {
  'use strict';

  var PREFIX = 'nightferry.';
  var VOYAGE_DURATION = 420; // 夜渡全程,秒

  function store() {
    if (typeof localStorage !== 'undefined') return localStorage;
    // node 测试环境的内存替身
    if (!root.__nfStore) {
      var m = {};
      root.__nfStore = {
        getItem: function (k) { return k in m ? m[k] : null; },
        setItem: function (k, v) { m[k] = String(v); },
        removeItem: function (k) { delete m[k]; }
      };
    }
    return root.__nfStore;
  }
  function get(key, fallback) {
    try {
      var raw = store().getItem(PREFIX + key);
      return raw == null ? fallback : JSON.parse(raw);
    } catch (e) { return fallback; }
  }
  function set(key, val) { store().setItem(PREFIX + key, JSON.stringify(val)); }
  function now() { return Date.now(); }

  // ---- 料份台账(船载糖浆批次) ----
  var BATCHES = [
    { id: 'A-137', name: '麦芽糖 · 浅琥珀', flow: 1.00, soften: 58, setRate: 1.00, cost: 4 },
    { id: 'B-042', name: '蔗糖浆 · 深琥珀', flow: 1.15, soften: 52, setRate: 0.90, cost: 3 },
    { id: 'C-209', name: '复配糖 · 耐回软', flow: 0.90, soften: 66, setRate: 1.10, cost: 5 },
    { id: 'D-316', name: '夜航备用 · 低聚糖', flow: 0.85, soften: 60, setRate: 1.25, cost: 6 }
  ];
  function batch(id) {
    for (var i = 0; i < BATCHES.length; i++) if (BATCHES[i].id === id) return BATCHES[i];
    return null;
  }

  // ---- 航程钟:各页面共读,保证到岸时刻一致 ----
  function voyage() {
    var v = get('voyage', null);
    if (!v) {
      v = { departAt: now(), durationSec: VOYAGE_DURATION, dockedAt: null };
      set('voyage', v);
    }
    return v;
  }
  function newVoyage(durationSec) {
    var v = { departAt: now(), durationSec: durationSec || VOYAGE_DURATION, dockedAt: null };
    set('voyage', v);
    return v;
  }
  function dockNow() {
    var v = voyage();
    if (!v.dockedAt) { v.dockedAt = now(); set('voyage', v); }
    return v;
  }
  function voyageSec() { return (now() - voyage().departAt) / 1000; }
  function voyageState() {
    var v = voyage();
    var t = (now() - v.departAt) / 1000;
    var arrived = !!v.dockedAt || t >= v.durationSec;
    var dockAt = v.dockedAt ? (v.dockedAt - v.departAt) / 1000 : v.durationSec;
    return { voyage: v, t: t, remain: Math.max(0, v.durationSec - t), arrived: arrived, dockAt: dockAt };
  }

  // ---- 余电表:确定性曲线,各页面任意时刻读数一致 ----
  function surplusKw(atMs) {
    var t = (atMs == null ? now() : atMs) / 1000;
    var kw = 2.4
      + 1.0 * Math.sin(2 * Math.PI * t / 53)
      + 0.6 * Math.sin(2 * Math.PI * t / 17 + 2.1)
      + 0.3 * Math.sin(2 * Math.PI * t / 7 + 0.7);
    return Math.max(0.4, Math.round(kw * 100) / 100);
  }

  // ---- 开炉用料记录(浇线炉写入,协作舱追查) ----
  function usage() { return get('usage', []); }
  function openUsage(entry) {
    var list = usage();
    entry.id = 'U-' + String(list.length + 1).padStart(3, '0');
    entry.openedAt = now();
    entry.quotaLog = entry.quotaLog || [];
    list.push(entry);
    set('usage', list);
    return entry;
  }
  function updateUsage(id, patch) {
    var list = usage();
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === id) {
        for (var k in patch) list[i][k] = patch[k];
        set('usage', list);
        return list[i];
      }
    }
    return null;
  }
  function appendQuota(id, sec, kw) {
    var list = usage();
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === id) {
        list[i].quotaLog.push({ t: Math.round(sec), kw: kw });
        set('usage', list);
        return;
      }
    }
  }
  function latestUsage() {
    var list = usage();
    return list.length ? list[list.length - 1] : null;
  }

  // ---- 对照件 / 现场证据 ----
  // reference:开炉时由浇线炉写入的对照件(不可换);site:轮机配电里的现场证据(可换)
  function evidence() { return get('evidence', { reference: null, site: null, history: [] }); }
  function setReference(slip) {
    var e = evidence();
    e.reference = slip;
    e.site = { batchId: slip.batchId, setAt: now(), setBy: '浇线炉(开炉同步)' };
    set('evidence', e);
    return e;
  }
  function replaceSite(batchId, by) {
    var e = evidence();
    var from = e.site ? e.site.batchId : null;
    e.site = { batchId: batchId, setAt: now(), setBy: by || '轮机配电' };
    e.history.push({ t: now(), from: from, to: batchId, by: e.site.setBy });
    set('evidence', e);
    return e;
  }

  // 检验:用料记录 vs 对照件 vs 现场证据
  function verify() {
    var u = latestUsage();
    var e = evidence();
    var msgs = [];
    var actual = u ? u.batchId : null;
    var ref = e.reference ? e.reference.batchId : null;
    var site = e.site ? e.site.batchId : null;
    if (!u) msgs.push('尚无开炉用料记录。');
    if (!e.reference) msgs.push('轮机配电尚无对照件。');
    var ok = !!(actual && ref && site && actual === ref && ref === site);
    return {
      ok: ok,
      actualBatch: actual, referenceBatch: ref, siteBatch: site,
      usage: u, evidence: e,
      messages: msgs,
      verdict: !u || !e.reference ? '记录不全,无法检验'
        : ok ? '检验通过:浇线炉用料「' + actual + '」与配电现场证据一致'
        : '检验未通过:炉台实际用料「' + actual + '」,配电现场证据为「' + site + '」——证据已被调换'
    };
  }

  // ---- 浇线炉实时状态(轮机配电监视用) ----
  function pushLive(state) { set('live', state); }
  function readLive() { return get('live', null); }

  // ---- 结算记录 ----
  function settlements() { return get('settlements', []); }
  function saveSettlement(bill) {
    var list = settlements();
    bill.at = now();
    list.push(bill);
    set('settlements', list);
    return bill;
  }

  function fmtT(sec) {
    if (sec == null || !isFinite(sec)) return '——';
    var s = Math.max(0, Math.round(sec));
    var m = Math.floor(s / 60), r = s % 60;
    return 'T+' + (m < 10 ? '0' : '') + m + ':' + (r < 10 ? '0' : '') + r;
  }

  function resetAll() {
    ['voyage', 'usage', 'evidence', 'live', 'settlements'].forEach(function (k) {
      store().removeItem(PREFIX + k);
    });
  }

  var SHIP = {
    VOYAGE_DURATION: VOYAGE_DURATION,
    batches: function () { return BATCHES.slice(); },
    batch: batch,
    voyage: voyage, newVoyage: newVoyage, dockNow: dockNow,
    voyageSec: voyageSec, voyageState: voyageState,
    surplusKw: surplusKw,
    usage: usage, openUsage: openUsage, updateUsage: updateUsage,
    appendQuota: appendQuota, latestUsage: latestUsage,
    evidence: evidence, setReference: setReference, replaceSite: replaceSite, verify: verify,
    pushLive: pushLive, readLive: readLive,
    settlements: settlements, saveSettlement: saveSettlement,
    fmtT: fmtT, resetAll: resetAll
  };

  root.SHIP = SHIP;
  if (typeof module !== 'undefined' && module.exports) module.exports = SHIP;
})(typeof window !== 'undefined' ? window : globalThis);
