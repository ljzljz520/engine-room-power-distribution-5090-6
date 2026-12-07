/* 轮机配电 —— 余电表、回路监视、对照件与现场证据 */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var spark = $('spark').getContext('2d');

  function fmtClock(ms) {
    var d = new Date(ms);
    return d.getHours() + ':' + String(d.getMinutes()).padStart(2, '0') + ':' + String(d.getSeconds()).padStart(2, '0');
  }

  function renderSlips() {
    var e = SHIP.evidence();
    var refEl = $('reference-slip');
    if (e.reference) {
      var b = SHIP.batch(e.reference.batchId);
      var u = SHIP.usage().filter(function (x) { return x.id === e.reference.usageId; })[0];
      refEl.innerHTML = '<div class="title">用料对照件</div>' +
        '<div>料份:<b>' + e.reference.batchId + '</b> ' + (b ? b.name : '') + '</div>' +
        '<div>开炉:' + fmtClock(e.reference.openedAt) + '(航程 T+' + (u ? u.voyageT : '—') + 's)</div>' +
        '<div>限额调整:' + (u && u.quotaLog ? u.quotaLog.length : 0) + ' 次' +
        (u && u.syrupUsed != null ? ' · 用料 ' + u.syrupUsed + '%' : '') +
        (u && u.energyKwh != null ? ' · 用电 ' + u.energyKwh + ' kWh' : '') + '</div>';
    } else {
      refEl.innerHTML = '<div class="title">用料对照件</div><div>尚无。浇线炉开炉后,此处留下它用过哪份材料。</div>';
    }

    var siteEl = $('site-slip');
    if (e.site) {
      var sb = SHIP.batch(e.site.batchId);
      siteEl.innerHTML = '<div class="title">现场证据 · 用料回执</div>' +
        '<div>料份:<b>' + e.site.batchId + '</b> ' + (sb ? sb.name : '') + '</div>' +
        '<div>登记:' + fmtClock(e.site.setAt) + ' · 来源:' + e.site.setBy + '</div>';
    } else {
      siteEl.innerHTML = '<div class="title">现场证据 · 用料回执</div><div>尚无。</div>';
    }

    var h = $('swap-history');
    if (e.history.length) {
      h.innerHTML = '<div class="small muted">换证留痕:</div>' + e.history.map(function (x) {
        return '<div class="small mono">' + fmtClock(x.t) + ' 「' + (x.from || '无') + '」→「' + x.to + '」(' + x.by + ')</div>';
      }).join('');
    } else {
      h.innerHTML = '<div class="small muted">尚未换过证据。</div>';
    }
  }

  function renderSettlements() {
    var list = SHIP.settlements();
    var el = $('settlements');
    if (!list.length) { el.textContent = '尚无结账记录。'; return; }
    var s = list[list.length - 1];
    el.innerHTML = '<div>最近一单:' + fmtClock(s.at) + ' · 用料 ' + (s.batchId || '—') +
      ' · 净收入 <b class="amber mono">¥' + s.bill.net.toFixed(2) + '</b></div>' +
      s.bill.perBird.map(function (r) {
        var off = r.detached.map(function (p) { return p.name; }).join('、');
        return '<div class="small muted">' + r.name + ':' + (r.note || '—') +
          (off ? ';脱落 ' + off : '') +
          (r.readyAt != null ? ';可领取 ' + SHIP.fmtT(r.readyAt) : '') + '</div>';
      }).join('');
  }

  function render() {
    var vs = SHIP.voyageState();
    $('clock').textContent = vs.arrived ? '已靠岸' : '剩 ' + SHIP.fmtT(vs.remain).slice(3);
    $('g-remain').textContent = vs.arrived ? '靠岸' : SHIP.fmtT(vs.remain);
    var nowMs = Date.now();
    $('g-surplus').textContent = SHIP.surplusKw(nowMs).toFixed(2);
    $('pump-kw').textContent = (Math.sin(nowMs / 9000) > 0.2 ? 0.80 : 0.00).toFixed(2) + ' kW';

    // 余电曲线(确定性表,历史可回放)
    var w = spark.canvas.width, h = spark.canvas.height;
    spark.clearRect(0, 0, w, h);
    spark.strokeStyle = '#f0a832';
    spark.lineWidth = 1.5;
    spark.beginPath();
    for (var i = 0; i <= 120; i++) {
      var t = nowMs - (120 - i) * 1000;
      var kw = SHIP.surplusKw(t);
      var x = i / 120 * w, y = h - (kw / 4.5) * h;
      i ? spark.lineTo(x, y) : spark.moveTo(x, y);
    }
    spark.stroke();

    // 浇线炉回路
    var live = SHIP.readLive();
    var fresh = live && (Date.now() - live.t < 3000);
    if (fresh && live.phase !== 'idle') {
      $('furnace-state').innerHTML = live.phase === 'docked' || live.phase === 'settled'
        ? '<span class="muted">已靠岸</span>' : '<span class="ok">在线</span>';
      $('furnace-kw').textContent = live.draw.toFixed(2) + ' kW';
      $('furnace-detail').innerHTML = '限额 ' + live.quota.toFixed(1) + ' kW · 炉温 ' + live.potT +
        '° · 台温 ' + live.plateT + '° · 糖浆余量 ' + live.syrupLeft + '%' +
        ' · 用料 ' + (live.batchId || '—') + '(' + (live.usageId || '—') + ')';
    } else {
      $('furnace-state').textContent = '未开炉';
      $('furnace-kw').textContent = '——';
      $('furnace-detail').textContent = '浇线炉尚未上线。';
    }

    renderSlips();
    renderSettlements();
  }

  // 换掉现场证据
  var sel = $('swap-select');
  SHIP.batches().forEach(function (b) {
    var o = document.createElement('option');
    o.value = b.id;
    o.textContent = b.id + ' ' + b.name;
    sel.appendChild(o);
  });
  $('btn-swap').addEventListener('click', function () {
    var e = SHIP.evidence();
    if (!e.reference) { alert('浇线炉还没开炉,没有可对照的证据。'); return; }
    var to = sel.value;
    if (e.site && e.site.batchId === to) { alert('现场证据登记的就是这份。'); return; }
    if (confirm('把现场证据从「' + (e.site ? e.site.batchId : '无') + '」换成「' + to + '」?\n对照件不受影响,换证会留痕。')) {
      SHIP.replaceSite(to, '轮机配电');
      renderSlips();
    }
  });

  SHIP.voyage();
  render();
  setInterval(render, 500);
})();
