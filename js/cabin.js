/* 船员协作舱 —— 用料追查与证据检验 */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };

  function fmtClock(ms) {
    var d = new Date(ms);
    return d.getHours() + ':' + String(d.getMinutes()).padStart(2, '0') + ':' + String(d.getSeconds()).padStart(2, '0');
  }

  function renderUsage() {
    var list = SHIP.usage();
    var el = $('usage-table');
    if (!list.length) {
      el.innerHTML = '<span class="muted">浇线炉尚无开炉记录。去试做台开一炉,这里就能追查。</span>';
      return;
    }
    var html = '<table class="ledger"><tr><th>开炉</th><th>料份</th><th>限额调整</th><th>用量 / 用电</th></tr>';
    list.forEach(function (u) {
      var b = SHIP.batch(u.batchId);
      html += '<tr><td class="mono">' + u.id + '<br><span class="muted">' + fmtClock(u.openedAt) +
        ' · 航程 T+' + u.voyageT + 's</span></td>' +
        '<td><b class="amber">' + u.batchId + '</b><br><span class="muted">' + (b ? b.name : '') + '</span></td>' +
        '<td class="mono">' + (u.quotaLog ? u.quotaLog.length : 0) + ' 次</td>' +
        '<td class="mono">' + (u.syrupUsed != null ? u.syrupUsed + '%' : '—') + ' / ' +
        (u.energyKwh != null ? u.energyKwh + ' kWh' : '—') + '</td></tr>';
    });
    el.innerHTML = html + '</table>';
  }

  function renderEvidence() {
    var e = SHIP.evidence();
    var el = $('evidence-now');
    var ref = e.reference ? e.reference.batchId : null;
    var site = e.site ? e.site.batchId : null;
    el.innerHTML =
      '<div>对照件(轮机配电存档):<b class="amber">' + (ref || '尚无') + '</b></div>' +
      '<div>现场证据(可被换掉):<b class="amber">' + (site || '尚无') + '</b>' +
      (e.site ? ' <span class="muted">· ' + e.site.setBy + ' · ' + fmtClock(e.site.setAt) + '</span>' : '') + '</div>' +
      '<div class="muted">换证留痕 ' + e.history.length + ' 条' +
      (e.history.length ? '(最近:' + fmtClock(e.history[e.history.length - 1].t) + ' 「' +
        (e.history[e.history.length - 1].from || '无') + '」→「' + e.history[e.history.length - 1].to + '」)' : '') + '</div>';
  }

  function renderSettlements() {
    var list = SHIP.settlements();
    var el = $('settlements');
    if (!list.length) { el.textContent = '尚无结账记录。'; return; }
    el.innerHTML = list.slice(-3).reverse().map(function (s) {
      return '<div style="margin-bottom:8px;">' + fmtClock(s.at) + ' · 用料 <b class="amber">' + (s.batchId || '—') +
        '</b> · 净收入 <b class="mono">¥' + s.bill.net.toFixed(2) + '</b>' +
        '<div class="muted small">' + s.bill.perBird.map(function (r) {
          var off = r.detached.map(function (p) { return p.name; }).join('、');
          return r.name + ':' + (r.note || '—') + (off ? ';脱落 ' + off : '') +
            (r.readyAt != null ? ';可领取 ' + SHIP.fmtT(r.readyAt) : '');
        }).join('<br>') + '</div></div>';
    }).join('');
  }

  function renderAll() {
    var vs = SHIP.voyageState();
    $('clock').textContent = vs.arrived ? '已靠岸' : '剩 ' + SHIP.fmtT(vs.remain).slice(3);
    renderUsage();
    renderEvidence();
    renderSettlements();
  }

  $('btn-verify').addEventListener('click', function () {
    var r = SHIP.verify();
    var el = $('verdict');
    var msgs = r.messages.map(function (m) { return '<div class="small muted">' + m + '</div>'; }).join('');
    el.innerHTML = '<div class="notice ' + (r.ok ? 'ok' : 'bad') + '">' + r.verdict + '</div>' + msgs +
      '<div class="small muted">追查路径:开炉用料记录 → 对照件 → 现场证据,三处互核。</div>';
  });
  $('btn-refresh').addEventListener('click', renderAll);

  SHIP.voyage();
  renderAll();
  setInterval(renderAll, 2000);
})();
