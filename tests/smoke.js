/* 冒烟测试:node tests/smoke.js —— 热模型 / 凝固 / 变形 / 拉长 / 结账 / 证据链 */
'use strict';

const SIM = require('../shared/sim.js');

let failures = 0;
function check(name, cond, detail) {
  if (cond) { console.log('  ok  ' + name); }
  else { failures++; console.error('FAIL  ' + name + (detail ? ' —— ' + detail : '')); }
}

// ---- 热模型 ----
{
  let T = SIM.AMBIENT;
  for (let i = 0; i < 600; i++) T = SIM.potStep(T, 1.5, 0.1); // 1.5kW 烧 60s
  check('炉 1.5kW 烧 60s 达到浇注温度', T >= SIM.POUR_MIN, 'T=' + T.toFixed(1));

  let P = SIM.AMBIENT;
  for (let i = 0; i < 600; i++) P = SIM.plateStep(P, 1.0, 0.1);
  check('保温台 1.0kW 能升到软化区间', P > 52 && P < 120, 'T=' + P.toFixed(1));

  let C = 120;
  for (let i = 0; i < 600; i++) C = SIM.potStep(C, 0, 0.1);
  check('断热后炉温回落', C < 100, 'T=' + C.toFixed(1));
}

// ---- 拉长 ----
{
  const cold = SIM.stretch(93, 20, { flow: 1 });
  const hot = SIM.stretch(125, 20, { flow: 1 });
  const hotPlate = SIM.stretch(125, 80, { flow: 1 });
  check('热勺比冷勺拉得长', hot > cold, cold.toFixed(2) + ' vs ' + hot.toFixed(2));
  check('台板余温进一步拉长', hotPlate > hot, hot.toFixed(2) + ' vs ' + hotPlate.toFixed(2));
  check('流动性料份加成', SIM.stretch(120, 30, { flow: 1.15 }) > SIM.stretch(120, 30, { flow: 1 }), '');
}

// ---- 凝固与变形 ----
{
  let S = 0;
  for (let i = 0; i < 600; i++) S = SIM.solidityStep(S, 20, { setRate: 1 }, 0.1);
  check('20°C 台面 60s 内凝透', S >= SIM.READY_S, 'S=' + S.toFixed(2));

  let S2 = 0;
  for (let i = 0; i < 600; i++) S2 = SIM.solidityStep(S2, 60, { setRate: 1 }, 0.1);
  check('60°C 台面不凝固', S2 === 0, 'S=' + S2.toFixed(2));

  let D = 0, S3 = 0.1;
  for (let i = 0; i < 400; i++) { // 80°C 台面上放 40s
    S3 = SIM.solidityStep(S3, 80, { setRate: 1 }, 0.1);
    D = SIM.deformStep(D, S3, 80, true, { soften: 58 }, 0.1);
  }
  check('薄部位在 80°C 台面失形', D >= SIM.HURT_D, 'D=' + D.toFixed(2));

  let D2 = 0;
  for (let i = 0; i < 400; i++) D2 = SIM.deformStep(D2, 0.5, 40, true, { soften: 58 }, 0.1);
  check('薄部位在 40°C 台面不失形', D2 === 0, 'D=' + D2.toFixed(2));

  let D3 = 0;
  for (let i = 0; i < 400; i++) D3 = SIM.deformStep(D3, 0.5, 90, false, { soften: 58 }, 0.1);
  check('厚部位不怕焐', D3 === 0, 'D=' + D3.toFixed(2));

  const est = SIM.estimateReadyIn([{ S: 0.1 }, { S: 0.3 }], 20, { setRate: 1 });
  check('可领取时刻可估测', isFinite(est) && est > 0, est.toFixed(1) + 's');
  check('台温过高时估测为不可领取', SIM.estimateReadyIn([{ S: 0.1 }], 60, { setRate: 1 }) === Infinity, '');
}

// ---- 提起判定 ----
{
  check('凝透且未失形 → 附着', SIM.liftPart({ S: 0.95, D: 0.1 }) === 'attached', '');
  check('未凝透 → 脱落', SIM.liftPart({ S: 0.5, D: 0 }) === 'detached', '');
  check('严重失形 → 脱落', SIM.liftPart({ S: 0.95, D: 0.95 }) === 'detached', '');
}

// ---- 结账 ----
{
  const batch = { id: 'A-137', name: '麦芽糖 · 浅琥珀', cost: 4, flow: 1, soften: 58, setRate: 1 };
  function bird(key, partStates, readyAt) {
    return {
      key,
      readyAt,
      parts: SIM.BIRDS[key].parts.map(p => Object.assign({ id: p.id, name: p.name }, partStates[p.id] || { S: 1, D: 0, detached: false }))
    };
  }

  // 场景一:两只都妥
  let bill = SIM.computeBill({
    birds: [bird('swallow', {}, 100), bird('crane', {}, 200)],
    batch, dockAt: 420, energyKwh: 0.1
  });
  check('双委托全妥 → 全价', bill.gross === 33, 'gross=' + bill.gross);
  check('净收入扣材料与电费', Math.abs(bill.net - (33 - 4 - 0.12)) < 1e-9, 'net=' + bill.net);

  // 场景二:燕的一翼失形,鹤到岸前凝好
  bill = SIM.computeBill({
    birds: [
      bird('swallow', { wingL: { S: 1, D: 0.7, detached: false } }, 100),
      bird('crane', {}, 200)
    ],
    batch, dockAt: 420, energyKwh: 0
  });
  const swallowRec = bill.perBird.find(r => r.key === 'swallow');
  check('一翼失形 → 折让价', swallowRec.pay === 8, 'pay=' + swallowRec.pay);

  // 场景三:燕双翼受损 → 拒收;鹤到岸后才凝 → 落空
  bill = SIM.computeBill({
    birds: [
      bird('swallow', { wingL: { S: 1, D: 0.8, detached: false }, wingR: { S: 0.5, D: 0, detached: true } }, 100),
      bird('crane', {}, 500)
    ],
    batch, dockAt: 420, energyKwh: 0
  });
  const recA = bill.perBird.find(r => r.key === 'swallow');
  const recB = bill.perBird.find(r => r.key === 'crane');
  check('薄翼俱损 → 拒收', recA.pay === 0, 'pay=' + recA.pay);
  check('到岸前拿不走 → 委托落空', recB.pay === 0, 'pay=' + recB.pay);

  // 场景四:鹤及时但提起脱落两脚 → 扣款
  bill = SIM.computeBill({
    birds: [
      bird('swallow', {}, 100),
      bird('crane', { legL: { S: 0.5, D: 0, detached: true }, legR: { S: 0.5, D: 0, detached: true } }, 200)
    ],
    batch, dockAt: 420, energyKwh: 0
  });
  const recC = bill.perBird.find(r => r.key === 'crane');
  check('及时但脱落两部位 → 15−4', recC.pay === 11, 'pay=' + recC.pay);

  // 场景五:未交付
  bill = SIM.computeBill({
    birds: [bird('swallow', {}, 100), { key: 'crane', undelivered: true }],
    batch, dockAt: 420, energyKwh: 0
  });
  const recD = bill.perBird.find(r => r.key === 'crane');
  check('未交付 → 0 且不罚脱落', recD.pay === 0 && recD.detached.length === 0, 'pay=' + recD.pay);
}

// ---- 共享状态(内存替身 localStorage) ----
{
  const store = {};
  globalThis.localStorage = {
    getItem: k => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: k => { delete store[k]; }
  };
  delete require.cache[require.resolve('../shared/ship.js')];
  const SHIP = require('../shared/ship.js');

  SHIP.resetAll();
  const v = SHIP.voyage();
  check('航程钟自建', typeof v.departAt === 'number' && v.durationSec > 0, '');
  check('余电表确定性', SHIP.surplusKw(123456789) === SHIP.surplusKw(123456789), '');
  check('余电表为正', SHIP.surplusKw(Date.now()) > 0, '');

  const u = SHIP.openUsage({ batchId: 'B-042', voyageT: 12 });
  SHIP.appendQuota(u.id, 30, 2.0);
  SHIP.appendQuota(u.id, 55, 1.2);
  SHIP.setReference({ batchId: 'B-042', usageId: u.id, openedAt: u.openedAt });

  let r = SHIP.verify();
  check('开炉后证据一致 → 检验通过', r.ok === true, r.verdict);
  check('追查到用料批次', r.actualBatch === 'B-042', r.actualBatch);

  SHIP.replaceSite('D-316', '轮机配电');
  r = SHIP.verify();
  check('换掉现场证据 → 检验未通过', r.ok === false, r.verdict);
  check('检验指出实际用料与被换证据', r.actualBatch === 'B-042' && r.siteBatch === 'D-316', '');
  check('换证留痕', SHIP.evidence().history.length === 1, '');

  SHIP.replaceSite('B-042', '轮机配电');
  r = SHIP.verify();
  check('换回原件 → 检验复通过', r.ok === true, r.verdict);

  SHIP.updateUsage(u.id, { syrupUsed: 63.5, energyKwh: 0.12, closedAt: Date.now() });
  check('用料记录可回填用量', SHIP.latestUsage().syrupUsed === 63.5, '');

  SHIP.saveSettlement({ usageId: u.id, batchId: 'B-042', dockAt: 420, bill: { net: 28.88, perBird: [] } });
  check('结算记录入台账', SHIP.settlements().length === 1, '');
}

console.log(failures ? '\n' + failures + ' 项未过' : '\n全部通过');
process.exit(failures ? 1 : 0);
