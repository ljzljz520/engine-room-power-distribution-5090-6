/* 夜渡糖画摊 · 浇线炉 —— 操作逻辑 */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var slab = $('slab'), sctx = slab.getContext('2d');
  var plateCv = $('plate'), pctx = plateCv.getContext('2d');

  // ---- 状态 ----
  var S = {
    phase: 'idle',            // idle | open | docked | settled
    usageId: null,
    batch: null,
    quota: 1.5, split: 0.7,
    reheat: false,
    pot: { T: SIM.AMBIENT, syrup: 0 },
    plate: { T: SIM.AMBIENT },
    spoonT: SIM.AMBIENT,
    energyKwh: 0,
    queue: [
      { bird: 'swallow', who: '阿禾', state: 'waiting', inst: null },
      { bird: 'crane', who: '小满', state: 'waiting', inst: null }
    ],
    active: null,
    resting: [],
    bill: null
  };
  var drag = { on: false, last: null };
  var quotaLogTimer = null;

  function newBird(key) {
    var tpl = SIM.BIRDS[key];
    return {
      key: key, tpl: tpl,
      parts: tpl.parts.map(function (p) {
        return { id: p.id, name: p.name, thin: p.thin, w: p.w, path: p.path,
                 points: [], coverage: 0, poured: false, S: 0, D: 0, detached: null };
      }),
      surfaceT: null, readyAt: null, onPlate: false, lifted: false
    };
  }

  // ---- 开炉 ----
  $('btn-open').addEventListener('click', function () {
    if (S.phase !== 'idle') return;
    var batchId = $('batch-select').value;
    S.batch = SHIP.batch(batchId);
    var entry = SHIP.openUsage({ batchId: batchId, voyageT: Math.round(SHIP.voyageSec()) });
    S.usageId = entry.id;
    SHIP.setReference({ batchId: batchId, usageId: entry.id, openedAt: entry.openedAt });
    S.pot.syrup = 100;
    S.phase = 'open';
    $('btn-open').disabled = true;
    $('batch-select').disabled = true;
    $('quota').disabled = false;
    $('btn-reheat').disabled = false;
    $('btn-dock').disabled = false;
    hint('炉子点起来了,摊主可以调限额;去队列接单吧。');
    renderQueue();
  });

  // ---- 限额(开炉后摊主可调) ----
  function logQuota() {
    if (S.usageId) SHIP.appendQuota(S.usageId, SHIP.voyageSec(), S.quota);
  }
  $('quota').addEventListener('input', function () {
    S.quota = parseFloat(this.value);
    $('quota-v').textContent = S.quota.toFixed(1) + ' kW';
    clearTimeout(quotaLogTimer);
    quotaLogTimer = setTimeout(logQuota, 700);
  });
  $('quota').addEventListener('change', function () {
    clearTimeout(quotaLogTimer);
    logQuota();
  });
  $('split').addEventListener('input', function () {
    S.split = parseInt(this.value, 10) / 100;
    $('split-v').textContent = '炉 ' + this.value + '%';
  });
  $('btn-reheat').addEventListener('click', function () {
    S.reheat = !S.reheat;
    this.textContent = S.reheat ? '复热中……(点按撤下)' : '安排复热';
  });

  // ---- 队列 ----
  function renderQueue() {
    var el = $('queue');
    el.innerHTML = '';
    S.queue.forEach(function (q, i) {
      var tpl = SIM.BIRDS[q.bird];
      var com = SIM.COMMISSIONS[tpl.commission];
      var card = document.createElement('div');
      card.className = 'queue-card' + (q.state === 'pouring' ? ' doing' : '') +
        (q.state === 'lifted' || q.state === 'billed' ? ' done' : '');
      var stateTxt = { waiting: '排队中', pouring: '浇制中', onplate: '保温台上', lifted: '已提起', billed: '已结账' }[q.state];
      card.innerHTML = '<div class="who">' + q.who + ' 要「' + tpl.name + '」 <span class="muted small">' + stateTxt + '</span></div>' +
        '<div class="small muted">' + com.title + ' · ' + tpl.brief + '</div>';
      if (q.state === 'waiting') {
        var btn = document.createElement('button');
        btn.textContent = '接单开浇';
        btn.disabled = S.phase !== 'open' || !!S.active;
        btn.addEventListener('click', function () {
          q.inst = newBird(q.bird);
          q.state = 'pouring';
          S.active = q.inst;
          hint('给' + q.who + '浇「' + tpl.name + '」——照案板上的虚线下勺。');
          renderQueue();
        });
        card.appendChild(btn);
      }
      el.appendChild(card);
    });
  }

  // ---- 浇线(拖糖勺) ----
  function canvasPos(e) {
    var r = slab.getBoundingClientRect();
    return [(e.clientX - r.left) * slab.width / r.width, (e.clientY - r.top) * slab.height / r.height];
  }
  function activePart() {
    if (!S.active) return null;
    for (var i = 0; i < S.active.parts.length; i++) {
      if (!S.active.parts[i].poured) return S.active.parts[i];
    }
    return null;
  }
  function pourable() {
    return S.phase === 'open' && S.active && S.spoonT >= SIM.POUR_MIN && S.pot.syrup > 0;
  }
  slab.addEventListener('pointerdown', function (e) {
    if (S.phase !== 'open') { hint(S.phase === 'idle' ? '先开炉。' : '已靠岸,不能再浇。'); return; }
    if (!S.active) { hint('先去队列接单。'); return; }
    if (S.spoonT < SIM.POUR_MIN) { hint('勺温不足 92°C,出不了线——安排复热。'); return; }
    if (S.pot.syrup <= 0) { hint('这一份料浇完了。'); return; }
    slab.setPointerCapture(e.pointerId);
    drag.on = true;
    drag.last = canvasPos(e);
  });
  slab.addEventListener('pointermove', function (e) {
    if (!drag.on) return;
    var pos = canvasPos(e);
    var lx = drag.last[0], ly = drag.last[1];
    var dx = pos[0] - lx, dy = pos[1] - ly;
    var dist = Math.hypot(dx, dy);
    if (dist < 2) return;
    var part = activePart();
    if (!part) { drag.on = false; return; }
    if (!pourable()) { drag.on = false; hint(S.pot.syrup <= 0 ? '料尽了。' : '勺温掉下来了,要复热。'); return; }
    var m = SIM.stretch(S.spoonT, S.plate.T, S.batch);
    var lead = SIM.clamp((m - 1) * dist, 0, 26);   // 余温把这一笔往前拉长
    var segs = Math.max(1, Math.ceil(lead / 6));
    for (var k = 0; k <= segs; k++) {              // 勺下一点 + 拉长的糖线一段
      var t = k / segs;
      var px = pos[0] + dx / dist * lead * t, py = pos[1] + dy / dist * lead * t;
      px = SIM.clamp(px, 4, slab.width - 4); py = SIM.clamp(py, 4, slab.height - 4);
      part.points.push([px, py]);
    }
    S.pot.syrup = Math.max(0, S.pot.syrup - (dist + lead) * 0.03);
    updateCoverage(part);
    drag.last = pos;
    if (part.coverage >= 0.75) {
      part.poured = true;
      part.S = 0.02;
      var np = activePart();
      hint(np ? '「' + part.name + '」成了,接着浇「' + np.name + '」。'
              : '「' + S.active.tpl.name + '」浇齐了,移上保温台吧。');
      $('btn-toplate').disabled = !(S.active && S.active.parts.every(function (p) { return p.poured; }));
    }
  });
  slab.addEventListener('pointerup', function () { drag.on = false; });
  slab.addEventListener('pointercancel', function () { drag.on = false; });

  function updateCoverage(part) {
    var samples = resample(part.path, 40);
    var covered = 0;
    samples.forEach(function (s) {
      for (var i = 0; i < part.points.length; i++) {
        if (Math.hypot(part.points[i][0] - s[0], part.points[i][1] - s[1]) < 16) { covered++; return; }
      }
    });
    part.coverage = covered / samples.length;
  }
  function resample(path, n) {
    var pts = [], total = 0, segs = [];
    for (var i = 1; i < path.length; i++) {
      var L = Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]);
      segs.push(L); total += L;
    }
    for (var k = 0; k < n; k++) {
      var d = total * k / (n - 1), acc = 0;
      for (var j = 0; j < segs.length; j++) {
        if (d <= acc + segs[j]) {
          var t = segs[j] ? (d - acc) / segs[j] : 0;
          pts.push([path[j][0] + (path[j + 1][0] - path[j][0]) * t,
                    path[j][1] + (path[j + 1][1] - path[j][1]) * t]);
          break;
        }
        acc += segs[j];
      }
    }
    return pts;
  }

  $('btn-scrape').addEventListener('click', function () {
    var p = activePart();
    if (p) { p.points = []; p.coverage = 0; hint('刮掉了「' + p.name + '」这一笔,重浇。'); }
  });
  $('btn-toplate').addEventListener('click', function () {
    if (!S.active || !S.active.parts.every(function (p) { return p.poured; })) return;
    if (S.resting.filter(function (b) { return !b.lifted; }).length >= 2) { hint('台上摆不下了。'); return; }
    var b = S.active;
    b.onPlate = true;
    b.surfaceT = 105;                 // 刚离勺的糖画带着一身余温上台
    S.resting.push(b);
    S.queue.forEach(function (q) { if (q.inst === b) q.state = 'onplate'; });
    S.active = null;
    $('btn-toplate').disabled = true;
    hint('「' + b.tpl.name + '」上了保温台——它的余温会焐热台板,也会焐软自己的薄处。');
    renderQueue();
  });

  // ---- 航程 ----
  $('btn-dock').addEventListener('click', function () { SHIP.dockNow(); });
  $('btn-newvoyage').addEventListener('click', function () {
    if (confirm('新航程会重设航程钟;用料台账与证据记录保留。继续?')) {
      SHIP.newVoyage();
      location.reload();
    }
  });

  // ---- 主循环 ----
  var lastT = performance.now();
  var liveTimer = 0;
  function tick(nowMs) {
    var dt = Math.min(0.25, (nowMs - lastT) / 1000);
    lastT = nowMs;
    var vs = SHIP.voyageState();

    if (vs.arrived && (S.phase === 'open' || S.phase === 'idle')) {
      S.phase = 'docked';
      drag.on = false;
      onDocked();
    }

    var surplus = SHIP.surplusKw();
    var draw = 0, undervolt = false;
    if (S.phase === 'open') {
      draw = Math.min(S.quota, surplus);
      undervolt = S.quota > surplus + 0.01;
      if (S.reheat && S.pot.T >= 118) { S.reheat = false; $('btn-reheat').textContent = '安排复热'; }
      var effSplit = S.reheat ? 0.85 : S.split;
      S.pot.T = SIM.potStep(S.pot.T, draw * effSplit, dt);
      S.plate.T = SIM.plateStep(S.plate.T, draw * (1 - effSplit), dt);
      S.energyKwh += draw * dt / 3600;
    }

    // 保温台上:余温互通——糖画把台板焐热一点,台板把糖画焐软
    S.resting.forEach(function (b) {
      if (b.lifted) return;
      if (b.surfaceT > S.plate.T) S.plate.T += (b.surfaceT - S.plate.T) * 0.02 * dt;
      b.surfaceT += (S.plate.T - b.surfaceT) * 0.12 * dt;
      var localT = S.plate.T + Math.max(0, b.surfaceT - S.plate.T) * 0.25;
      stepParts(b, localT, dt);
    });
    // 案板上:正浇着的那幅受台板辐射
    if (S.active) {
      var slabT = 24 + 0.3 * Math.max(0, S.plate.T - 24);
      stepParts(S.active, slabT, dt);
    }

    // 勺温:拖勺时散热,歇勺时回到炉温
    S.spoonT += ((drag.on ? S.spoonT - 0.3 * dt * 10 : S.pot.T) - S.spoonT) * (drag.on ? 1 : 0.9 * dt);
    if (drag.on) S.spoonT = Math.max(60, S.spoonT);

    render(surplus, draw, undervolt, vs);

    liveTimer += dt;
    if (liveTimer > 0.5) {
      liveTimer = 0;
      SHIP.pushLive({ phase: S.phase, quota: S.quota, draw: Math.round(draw * 100) / 100,
        potT: Math.round(S.pot.T), plateT: Math.round(S.plate.T),
        syrupLeft: Math.round(S.pot.syrup), batchId: S.batch ? S.batch.id : null,
        usageId: S.usageId, t: Date.now() });
    }
    requestAnimationFrame(tick);
  }

  function stepParts(bird, localT, dt) {
    var allReady = true;
    bird.parts.forEach(function (p) {
      if (!p.poured) { allReady = false; return; }
      p.S = SIM.solidityStep(p.S, localT, S.batch, dt);
      p.D = SIM.deformStep(p.D, p.S, localT, p.thin, S.batch, dt);
      if (p.S < SIM.READY_S) allReady = false;
    });
    if (allReady && bird.readyAt == null && bird.parts.length) {
      bird.readyAt = SHIP.voyageSec();
    }
  }

  // ---- 靠岸、提起、结账 ----
  function onDocked() {
    $('btn-dock').disabled = true;
    $('btn-reheat').disabled = true;
    $('quota').disabled = true;
    $('settle-panel').style.display = '';
    hint('靠岸了。从保温台上把成品提起来,照脱落部位与可领取时刻结账。');
    renderLift();
    renderQueue();
  }
  function renderLift() {
    var el = $('lift-area');
    el.innerHTML = '';
    var anyToLift = false;
    S.resting.forEach(function (b) {
      if (b.lifted) return;
      anyToLift = true;
      var row = document.createElement('div');
      row.className = 'row';
      row.style.marginBottom = '8px';
      var btn = document.createElement('button');
      btn.className = 'primary';
      btn.textContent = '提起「' + b.tpl.name + '」';
      btn.addEventListener('click', function () {
        b.parts.forEach(function (p) { p.detached = SIM.liftPart(p) === 'detached'; });
        b.lifted = true;
        S.queue.forEach(function (q) { if (q.inst === b) q.state = 'lifted'; });
        var off = b.parts.filter(function (p) { return p.detached; }).map(function (p) { return p.name; });
        hint(off.length ? '「' + b.tpl.name + '」提起时脱落:' + off.join('、') + '。'
                        : '「' + b.tpl.name + '」完整提起。');
        renderLift(); renderQueue();
      });
      row.appendChild(btn);
      var est = document.createElement('span');
      est.className = 'small muted';
      est.textContent = b.readyAt != null ? '可领取时刻 ' + SHIP.fmtT(b.readyAt) : '至今未凝透';
      row.appendChild(est);
      el.appendChild(row);
    });
    if (!anyToLift) {
      var all = S.queue.every(function (q) { return q.state === 'lifted' || q.state === 'waiting' || q.state === 'pouring'; });
      var btn = document.createElement('button');
      btn.className = 'primary';
      btn.textContent = '结账';
      btn.disabled = S.phase === 'settled';
      btn.addEventListener('click', settle);
      el.appendChild(btn);
      if (!all) el.insertAdjacentHTML('beforeend', '<div class="small muted">还有没浇完的委托,按未交付计。</div>');
    }
  }
  function settle() {
    var vs = SHIP.voyageState();
    var birds = S.queue.map(function (q) {
      if (q.state === 'lifted' && q.inst) return q.inst;
      return { key: q.bird, undelivered: true };
    });
    S.bill = SIM.computeBill({
      birds: birds, batch: S.batch,
      dockAt: vs.dockAt, energyKwh: S.energyKwh
    });
    S.phase = 'settled';
    S.queue.forEach(function (q) { q.state = 'billed'; });
    SHIP.saveSettlement({
      usageId: S.usageId, batchId: S.batch ? S.batch.id : null,
      dockAt: Math.round(vs.dockAt), bill: S.bill
    });
    if (S.usageId) {
      SHIP.updateUsage(S.usageId, {
        syrupUsed: Math.round((100 - S.pot.syrup) * 10) / 10,
        energyKwh: Math.round(S.energyKwh * 1000) / 1000,
        closedAt: Date.now()
      });
    }
    renderBill(vs);
    renderLift(); renderQueue();
  }
  function renderBill(vs) {
    var el = $('bill');
    var html = '<table class="ledger"><tr><th>项目</th><th>金额</th><th>说明</th></tr>';
    S.bill.lines.forEach(function (L) {
      html += '<tr><td>' + L.label + '</td><td class="mono">' +
        (L.amount >= 0 ? '+' : '−') + '¥' + Math.abs(L.amount).toFixed(2) +
        '</td><td class="small muted">' + (L.note || '') + '</td></tr>';
    });
    html += '<tr><th>净收入</th><th class="mono">¥' + S.bill.net.toFixed(2) + '</th><th></th></tr></table>';
    html += '<div class="small muted" style="margin-top:6px;">到岸时刻 ' + SHIP.fmtT(vs.dockAt) +
      ';脱落部位与可领取时刻见上。此单已记入全船台账,可在船员协作舱查验。</div>';
    el.innerHTML = html;
  }

  // ---- 渲染 ----
  function hint(msg) { $('pour-hint').textContent = msg; }

  function sugarColor(p) {
    var t = p.S;
    var r = Math.round(255 - 60 * t), g = Math.round(225 - 100 * t), b = Math.round(160 - 110 * t);
    return 'rgb(' + r + ',' + g + ',' + b + ')';
  }
  function drawBird(ctx, bird, ox, oy, scale) {
    bird.parts.forEach(function (p) {
      if (p.detached) return;
      var droop = p.thin ? p.D * 14 : 0;
      // 虚线稿
      if (!p.poured && bird === S.active) {
        ctx.save();
        ctx.setLineDash([5, 5]);
        ctx.strokeStyle = p === activePart() ? 'rgba(255,217,138,0.75)' : 'rgba(255,217,138,0.22)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        p.path.forEach(function (pt, i) {
          var x = ox + pt[0] * scale, y = oy + pt[1] * scale;
          i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
        });
        ctx.stroke();
        ctx.restore();
      }
      if (!p.points.length) return;
      ctx.save();
      ctx.strokeStyle = sugarColor(p);
      ctx.lineWidth = p.w * scale * (p.S >= 1 ? 0.9 : 1);
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      if (p.D >= SIM.HURT_D && p.thin) ctx.setLineDash([7, 3]); // 失形的薄处发虚
      ctx.beginPath();
      p.points.forEach(function (pt, i) {
        var x = ox + pt[0] * scale, y = oy + (pt[1] + droop) * scale;
        i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      });
      ctx.stroke();
      ctx.restore();
    });
  }
  function drawSlab() {
    sctx.clearRect(0, 0, slab.width, slab.height);
    sctx.strokeStyle = 'rgba(255,255,255,0.04)';
    for (var x = 40; x < slab.width; x += 40) {
      sctx.beginPath(); sctx.moveTo(x, 0); sctx.lineTo(x, slab.height); sctx.stroke();
    }
    if (S.active) drawBird(sctx, S.active, 0, 0, 1);
    if (drag.on) {
      sctx.fillStyle = '#ffd98a';
      sctx.beginPath(); sctx.arc(drag.last[0], drag.last[1], 4, 0, 7); sctx.fill();
    }
    if (!S.active && S.phase === 'open') {
      sctx.fillStyle = 'rgba(216,226,239,0.35)';
      sctx.font = '15px sans-serif';
      sctx.fillText('案板空着——去队列接单。', 190, 195);
    }
  }
  function drawPlate() {
    pctx.clearRect(0, 0, plateCv.width, plateCv.height);
    var slots = S.resting;
    slots.forEach(function (b, i) {
      var ox = 16 + i * 290, oy = 6, sc = 0.42;
      pctx.save();
      pctx.strokeStyle = 'rgba(240,168,50,0.25)';
      pctx.strokeRect(ox - 6, oy - 2, 250, 150);
      pctx.restore();
      drawBird(pctx, b, ox, oy, sc);
      pctx.fillStyle = 'rgba(216,226,239,0.6)';
      pctx.font = '12px sans-serif';
      var tag = b.tpl.name + (b.lifted ? '(已提起)' : '');
      pctx.fillText(tag, ox, oy + 142);
    });
  }
  function renderRestingStatus() {
    var el = $('resting-status');
    if (!S.resting.length) { el.textContent = '台上空空。'; return; }
    el.innerHTML = S.resting.map(function (b) {
      var minS = Math.min.apply(null, b.parts.map(function (p) { return p.S; }));
      var maxD = Math.max.apply(null, b.parts.map(function (p) { return p.D; }));
      var localT = S.plate.T + Math.max(0, (b.surfaceT || 0) - S.plate.T) * 0.25;
      var est = SIM.estimateReadyIn(b.parts, localT, S.batch);
      var estTxt = b.readyAt != null ? '可领取时刻 ' + SHIP.fmtT(b.readyAt)
        : (isFinite(est) ? '约 ' + Math.ceil(est) + ' 秒后可领取(估测)' : '台温太高,凝不了');
      var hurt = b.parts.filter(function (p) { return p.D >= SIM.HURT_D; }).map(function (p) { return p.name; });
      var off = b.lifted ? b.parts.filter(function (p) { return p.detached; }).map(function (p) { return p.name; }) : [];
      return '<div>「' + b.tpl.name + '」凝固 ' + Math.round(minS * 100) + '% · 变形 ' + Math.round(maxD * 100) + '%' +
        ' · ' + estTxt +
        (hurt.length ? ' · <span class="bad">失形:' + hurt.join('、') + '</span>' : '') +
        (off.length ? ' · <span class="bad">脱落:' + off.join('、') + '</span>' : '') +
        '</div>';
    }).join('');
  }
  function render(surplus, draw, undervolt, vs) {
    $('clock').textContent = vs.arrived ? '已靠岸' : '剩 ' + SHIP.fmtT(vs.remain).slice(3);
    $('g-surplus').textContent = surplus.toFixed(2);
    $('g-draw').textContent = S.phase === 'open' ? draw.toFixed(2) : '——';
    $('g-energy').textContent = S.energyKwh.toFixed(3);
    $('g-pot').textContent = Math.round(S.pot.T) + '°';
    $('g-plate').textContent = Math.round(S.plate.T) + '°';
    $('g-spoon').textContent = Math.round(S.spoonT) + '°';
    $('g-syrup').textContent = S.batch ? Math.round(S.pot.syrup) + '%' : '——';
    $('g-remain').textContent = vs.arrived ? '靠岸' : SHIP.fmtT(vs.remain);
    $('undervolt').style.display = undervolt ? '' : 'none';
    $('btn-scrape').disabled = !activePart() || !activePart().points.length;
    if (S.active) {
      var done = S.active.parts.filter(function (p) { return p.poured; }).length;
      var cur = activePart();
      $('pour-hint').textContent = '浇「' + S.active.tpl.name + '」(' + done + '/' + S.active.parts.length + ')' +
        (cur ? '——当前:' + cur.name + ' ' + Math.round(cur.coverage * 100) + '%' : '');
    }
    drawSlab();
    drawPlate();
    renderRestingStatus();
  }

  // ---- 初始化 ----
  SHIP.voyage();
  var sel = $('batch-select');
  SHIP.batches().forEach(function (b) {
    var o = document.createElement('option');
    o.value = b.id;
    o.textContent = b.id + ' ' + b.name + '(软化 ' + b.soften + '° · 流动 ×' + b.flow + ')';
    sel.appendChild(o);
  });
  renderQueue();
  requestAnimationFrame(tick);
})();
