/*
 * 夜渡糖画摊 · 浇线炉 —— 纯逻辑核心(无 DOM,可在 node 中测试)
 * 作者自定的估测模型:
 *  - 凝固:部位凝固度 S 随局部温度下降而增长,局部温度高于 55°C 时不再凝固。
 *  - 变形:薄部位(细脚/薄翼)在局部温度高于料份软化点且尚未凝透时持续失形。
 *  - 拉长:浇线长度系数由勺温与保温台余温共同推动,料份流动性作乘算。
 */
(function (root) {
  'use strict';

  var AMBIENT = 18;          // 夜航舱面环境温度 °C
  var POUR_MIN = 92;         // 浇注下限:勺温低于此不出线
  var SET_CEIL = 55;         // 凝固上限:局部温度高于此,糖不再凝固
  var READY_S = 0.92;        // 可领取凝固度
  var LIFT_S = 0.85;         // 提起不断裂所需凝固度
  var HURT_D = 0.5;          // 受损(失形)判定
  var BREAK_D = 0.9;         // 严重失形,提起即脱落

  // 两只不同的鸟:部位有序,thin=薄部位(细脚/薄翼)
  var BIRDS = {
    swallow: {
      key: 'swallow', name: '春燕', commission: 'wings',
      brief: '薄翼完整才肯收',
      parts: [
        { id: 'body',  name: '身',     thin: false, w: 6, path: [[180, 210], [240, 195], [310, 185]] },
        { id: 'tailL', name: '尾·左',  thin: true,  w: 3, path: [[180, 210], [135, 255]] },
        { id: 'tailR', name: '尾·右',  thin: true,  w: 3, path: [[185, 215], [150, 268]] },
        { id: 'wingL', name: '左翼',   thin: true,  w: 3, path: [[250, 190], [190, 120], [125, 80]] },
        { id: 'wingR', name: '右翼',   thin: true,  w: 3, path: [[265, 192], [330, 125], [395, 85]] },
        { id: 'head',  name: '头喙',   thin: false, w: 4, path: [[310, 185], [345, 168], [362, 160]] }
      ]
    },
    crane: {
      key: 'crane', name: '立鹤', commission: 'timely',
      brief: '到岸前须能拿走',
      parts: [
        { id: 'body',  name: '身',     thin: false, w: 6, path: [[170, 170], [230, 160], [295, 165]] },
        { id: 'legL',  name: '细脚·左', thin: true, w: 3, path: [[225, 168], [220, 235], [218, 285]] },
        { id: 'legR',  name: '细脚·右', thin: true, w: 3, path: [[255, 170], [258, 238], [262, 288]] },
        { id: 'neck',  name: '曲颈',   thin: false, w: 4, path: [[295, 165], [330, 120], [345, 80]] },
        { id: 'head',  name: '头喙',   thin: false, w: 4, path: [[345, 80], [375, 68], [392, 62]] },
        { id: 'wing',  name: '翼',     thin: false, w: 4, path: [[230, 162], [185, 115], [150, 95]] },
        { id: 'tail',  name: '尾',     thin: false, w: 4, path: [[170, 170], [125, 150], [105, 138]] }
      ]
    }
  };

  // 委托
  var COMMISSIONS = {
    wings:  { id: 'wings',  title: '委托甲 · 只认薄翼完整', price: 18, hurtPrice: 8 },
    timely: { id: 'timely', title: '委托乙 · 到岸前能拿走', price: 15 }
  };

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }

  // 加热线热模型:功率 P(kW) 推向平衡温,同时向环境散热
  function thermalStep(T, powerKw, dt, gain, loss) {
    return T + (powerKw * gain - (T - AMBIENT) * loss) * dt;
  }
  function potStep(T, powerKw, dt)   { return clamp(thermalStep(T, powerKw, dt, 1.8, 0.011), AMBIENT, 150); }
  function plateStep(T, powerKw, dt) { return clamp(thermalStep(T, powerKw, dt, 1.35, 0.020), AMBIENT, 120); }

  // 浇线长度系数:勺温 + 保温台余温(含上一幅传来的)共同拉长下一笔
  function stretch(syrupT, plateT, batch) {
    var m = 1 + 0.011 * (syrupT - 95) + 0.009 * Math.max(0, plateT - 32);
    return clamp(m, 0.55, 2.3) * (batch ? batch.flow : 1);
  }

  // 凝固估测:局部温度越低凝固越快;高于 SET_CEIL 不凝固
  function solidityRate(localT, batch) {
    var k = batch ? batch.setRate : 1;
    return 0.06 * k * Math.max(0, SET_CEIL - localT) / SET_CEIL;
  }
  function solidityStep(S, localT, batch, dt) {
    return clamp(S + solidityRate(localT, batch) * dt, 0, 1);
  }

  // 变形:薄部位在软化点之上、未凝透时持续失形
  function deformStep(D, S, localT, thin, batch, dt) {
    if (!thin || S >= 1) return D;
    var soften = batch ? batch.soften : 58;
    if (localT <= soften) return D;
    return clamp(D + 0.03 * ((localT - soften) / 15) * (1 - S * 0.7) * dt, 0, 1);
  }

  // 可领取时刻估测:按当前局部温度外推,全部部位凝到 READY_S 所需秒数;不凝固则 Infinity
  function estimateReadyIn(parts, localT, batch) {
    var r = solidityRate(localT, batch);
    if (r <= 1e-6) return Infinity;
    var worst = 0;
    for (var i = 0; i < parts.length; i++) {
      var need = READY_S - parts[i].S;
      if (need > worst) worst = need;
    }
    return worst <= 0 ? 0 : worst / r;
  }

  // 提起判定:凝得够且未严重失形 → 附着;否则脱落
  function liftPart(part) {
    return (part.S >= LIFT_S && part.D < BREAK_D) ? 'attached' : 'detached';
  }

  // 结账:按脱落部位与可领取时刻结算两张委托
  function computeBill(opts) {
    var birds = opts.birds, batch = opts.batch;
    var dockAt = opts.dockAt, energyKwh = opts.energyKwh || 0;
    var lines = [], total = 0, perBird = [];

    birds.forEach(function (b) {
      var tpl = BIRDS[b.key];
      if (b.undelivered) {
        var recU = { key: b.key, name: tpl.name, detached: [], hurt: [], readyAt: null, pay: 0, note: '未交付' };
        perBird.push(recU);
        lines.push({ label: tpl.name + '（' + COMMISSIONS[tpl.commission].title + '）', amount: 0, note: '未交付' });
        return;
      }
      var detached = b.parts.filter(function (p) { return p.detached; });
      var hurt = b.parts.filter(function (p) { return !p.detached && p.D >= HURT_D; });
      var rec = { key: b.key, name: tpl.name, detached: detached, hurt: hurt, readyAt: b.readyAt, pay: 0, note: '' };

      if (tpl.commission === 'wings') {
        var wings = b.parts.filter(function (p) { return p.id === 'wingL' || p.id === 'wingR'; });
        var wingBad = wings.filter(function (p) { return p.detached || p.D >= HURT_D; });
        if (wingBad.length === 0) {
          rec.pay = COMMISSIONS.wings.price; rec.note = '薄翼完整,全价';
        } else if (wingBad.length === 1 && !wingBad[0].detached) {
          rec.pay = COMMISSIONS.wings.hurtPrice; rec.note = '一翼失形,半价折让';
        } else {
          rec.pay = 0; rec.note = '薄翼受损,孩子拒收';
        }
      } else {
        if (b.readyAt != null && b.readyAt <= dockAt) {
          rec.pay = COMMISSIONS.timely.price; rec.note = '到岸前可领取';
        } else {
          rec.pay = 0; rec.note = '到岸前拿不走,委托落空';
        }
      }
      var pen = detached.length * 2;
      if (pen > 0) { rec.pay = Math.max(0, rec.pay - pen); rec.note += ';脱落 ' + detached.length + ' 部位扣 ¥' + pen; }
      total += rec.pay;
      perBird.push(rec);
      lines.push({ label: tpl.name + '（' + COMMISSIONS[tpl.commission].title + '）', amount: rec.pay, note: rec.note });
    });

    var material = batch ? batch.cost : 0;
    var elec = Math.round(energyKwh * 1.2 * 100) / 100;
    lines.push({ label: '材料费（' + (batch ? batch.name : '无') + '）', amount: -material, note: '' });
    lines.push({ label: '电费（' + energyKwh.toFixed(3) + ' kWh × ¥1.2）', amount: -elec, note: '' });
    var net = Math.round((total - material - elec) * 100) / 100;
    return { lines: lines, perBird: perBird, gross: total, material: material, elec: elec, net: net };
  }

  var SIM = {
    AMBIENT: AMBIENT, POUR_MIN: POUR_MIN, SET_CEIL: SET_CEIL,
    READY_S: READY_S, LIFT_S: LIFT_S, HURT_D: HURT_D, BREAK_D: BREAK_D,
    BIRDS: BIRDS, COMMISSIONS: COMMISSIONS,
    clamp: clamp,
    potStep: potStep, plateStep: plateStep,
    stretch: stretch,
    solidityRate: solidityRate, solidityStep: solidityStep,
    deformStep: deformStep, estimateReadyIn: estimateReadyIn,
    liftPart: liftPart, computeBill: computeBill
  };

  root.SIM = SIM;
  if (typeof module !== 'undefined' && module.exports) module.exports = SIM;
})(typeof window !== 'undefined' ? window : globalThis);
