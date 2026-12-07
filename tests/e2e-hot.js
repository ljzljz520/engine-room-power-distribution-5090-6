/* 端到端(坏结局):热台焐坏薄翼 + 误点未凝 —— 检验失形、脱落与委托落空 */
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

shim.el('quota').disabled = true;
require('../js/stall.js');
shim.step(2);

// 开炉:选软化点最低的 B-042(最怕焐)
shim.el('batch-select').value = 'B-042';
shim.click(shim.el('btn-open'));
shim.el('quota').value = '3.0'; shim.el('quota').dispatch('input'); shim.el('quota').dispatch('change');
shim.el('split').value = '100'; shim.el('split').dispatch('input');
shim.step(400);

// 春燕浇齐上台
shim.click(shim.findBtn('queue', '接单开浇'));
const slabEl = shim.el('slab');
for (const part of SIM.BIRDS.swallow.parts) shim.pourPath(slabEl, part.path);
shim.click(shim.el('btn-toplate'));
shim.step(2);

// 把加热线大半切给保温台:台板升温,春燕薄翼被焐
shim.el('split').value = '30'; shim.el('split').dispatch('input'); // 炉 30% / 台 70%
shim.step(500); // 50s 热台
const plateT = parseFloat(shim.el('g-plate').textContent);
check('保温台被加热线焐热', plateT > 60, 'plate=' + plateT);
const hotStatus = shim.el('resting-status').innerHTML;
check('春燕薄翼失形(台温所致)', hotStatus.includes('失形') && hotStatus.includes('左翼'), hotStatus.slice(0, 200));
check('热台上估测为不可领取', hotStatus.includes('凝不了'), hotStatus.slice(0, 200));

// 热台上浇立鹤:余温把笔拉长(浇得成),但立鹤刚上台就误点靠岸
shim.click(shim.findBtn('queue', '接单开浇'));
for (const part of SIM.BIRDS.crane.parts) shim.pourPath(slabEl, part.path);
check('热台上立鹤照样浇齐', shim.el('btn-toplate').disabled === false, '');
shim.click(shim.el('btn-toplate'));
shim.step(2);
shim.click(shim.el('btn-dock')); // 立刻靠岸,立鹤来不及凝
shim.step(2);

// 提起:春燕薄翼严重失形脱落;立鹤整体未凝,提起即散
shim.click(shim.findBtn('lift-area', '提起「春燕」'));
shim.click(shim.findBtn('lift-area', '提起「立鹤」'));
shim.step(2);
const st = shim.el('resting-status').innerHTML;
check('春燕提起有脱落部位', st.includes('脱落'), st.slice(0, 260));

shim.click(shim.findBtn('lift-area', '结账'));
const saved = SHIP.settlements();
check('坏结局账单已入账', saved.length === 1, '');
const recA = saved[0].bill.perBird.find(r => r.key === 'swallow');
const recB = saved[0].bill.perBird.find(r => r.key === 'crane');
check('委托甲:薄翼俱损 → 拒收', recA.pay === 0 && recA.note.includes('拒收'), recA.note);
check('委托乙:到岸前拿不走 → 落空', recB.pay === 0 && recB.note.includes('落空'), recB.note);
check('两只委托都未得一分钱', saved[0].bill.gross === 0, 'gross=' + saved[0].bill.gross);
check('净收入为负(材料电费照付)', saved[0].bill.net < 0, 'net=' + saved[0].bill.net);

shim.restore();
console.log(failures ? '\n' + failures + ' 项未过' : '\n端到端(坏结局)全部通过');
process.exit(failures ? 1 : 0);
