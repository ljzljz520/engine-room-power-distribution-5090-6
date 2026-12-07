/* 端到端(好结局):开炉 → 浇两只鸟 → 冷台凝固 → 靠岸提起 → 全价结账 → 证据链 */
'use strict';
const shim = require('./shim.js');
shim.install();

const SIM = require('../shared/sim.js');
const SHIP = require('../shared/ship.js');
SHIP.resetAll();

let failures = 0;
function check(name, cond, detail) {
  if (cond) console.log('  ok  ' + name);
  else { failures++; console.error('FAIL  ' + name + (detail ? ' —— ' + detail : '')); }
}

shim.el('quota').disabled = true; // 对应 stall.html 中限额滑杆的 disabled 属性
require('../js/stall.js');
shim.step(2);
check('页面装载,航程钟启动', shim.el('clock').textContent !== '', shim.el('clock').textContent);
check('开炉前限额被锁', shim.el('quota').disabled === true, '');

// ---- 开炉 ----
shim.el('batch-select').value = 'A-137';
shim.click(shim.el('btn-open'));
check('开炉后限额解锁(摊主可调)', shim.el('quota').disabled === false, '');
check('对照件已同步到轮机配电', SHIP.evidence().reference && SHIP.evidence().reference.batchId === 'A-137', '');
check('用料记录已建', SHIP.latestUsage() && SHIP.latestUsage().batchId === 'A-137', '');

// 摊主调限额 3.0kW,全功率供炉升温
shim.el('quota').value = '3.0'; shim.el('quota').dispatch('input'); shim.el('quota').dispatch('change');
shim.el('split').value = '100'; shim.el('split').dispatch('input');
shim.step(400); // 40s 升温
const potT = parseFloat(shim.el('g-pot').textContent);
check('炉温升到浇注区间', potT >= SIM.POUR_MIN, 'pot=' + potT);
check('限额调整已留痕', SHIP.latestUsage().quotaLog.length >= 1, '');

// ---- 接第一单:春燕(委托甲) ----
shim.click(shim.findBtn('queue', '接单开浇'));
const slabEl = shim.el('slab');
for (const part of SIM.BIRDS.swallow.parts) shim.pourPath(slabEl, part.path);
check('春燕浇齐,可移上保温台', shim.el('btn-toplate').disabled === false, '');
shim.click(shim.el('btn-toplate'));
shim.step(2);
check('春燕上台', shim.el('resting-status').innerHTML.includes('春燕'), '');

// ---- 接第二单:立鹤(委托乙) ----
shim.click(shim.findBtn('queue', '接单开浇'));
for (const part of SIM.BIRDS.crane.parts) shim.pourPath(slabEl, part.path);
check('立鹤浇齐,可移上保温台', shim.el('btn-toplate').disabled === false, '');
shim.click(shim.el('btn-toplate'));
shim.step(2);
check('立鹤上台', (shim.el('resting-status').innerHTML.match(/立鹤/) || []).length === 1, '');

// 保温台未分得功率,两只鸟在冷台上凝固
shim.step(500); // 50s
const status = shim.el('resting-status').innerHTML;
check('春燕凝出可领取时刻', status.includes('春燕') && status.includes('可领取时刻'), status.slice(0, 120));
check('立鹤凝出可领取时刻', (status.match(/可领取时刻/g) || []).length === 2, status.slice(0, 200));

// ---- 靠岸、提起、结账 ----
shim.click(shim.el('btn-dock'));
shim.step(2);
check('靠岸后进入结账', shim.el('settle-panel').style.display !== 'none', '');
shim.click(shim.findBtn('lift-area', '提起「春燕」'));
shim.click(shim.findBtn('lift-area', '提起「立鹤」'));
const statusAfter = shim.el('resting-status').innerHTML;
check('两只鸟完整提起(无脱落)', !statusAfter.includes('脱落'), statusAfter.slice(0, 240));
shim.click(shim.findBtn('lift-area', '结账'));
const billHtml = shim.el('bill').innerHTML;
check('账单已出', billHtml.includes('净收入'), '');
check('双委托全价(18+15)', billHtml.includes('+¥18.00') && billHtml.includes('+¥15.00'), billHtml.slice(0, 400));
const saved = SHIP.settlements();
check('结算已入全船台账', saved.length === 1 && saved[0].batchId === 'A-137', '');
check('净收入=33−材料4−电费', Math.abs(saved[0].bill.net - (33 - 4 - saved[0].bill.elec)) < 1e-9, 'net=' + saved[0].bill.net);
check('用料记录回填用量与电费', SHIP.latestUsage().syrupUsed > 0 && SHIP.latestUsage().energyKwh > 0, '');

// ---- 证据链:换掉现场证据,协作舱检验 ----
check('开炉至今证据一致', SHIP.verify().ok === true, SHIP.verify().verdict);
SHIP.replaceSite('D-316', '轮机配电'); // 等价于在轮机配电页操作
const r = SHIP.verify();
check('换证后检验未通过', r.ok === false, r.verdict);
check('检验仍能追查到实际用料 A-137', r.actualBatch === 'A-137', r.actualBatch);

shim.restore();
console.log(failures ? '\n' + failures + ' 项未过' : '\n端到端(好结局)全部通过');
process.exit(failures ? 1 : 0);
