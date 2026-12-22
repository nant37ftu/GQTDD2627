// Kiểm tra công thức P/L (js/views/finance.js). Số trong file là số bịa.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
globalThis.window = globalThis;
for (const f of ['js/utils.js', 'js/views/finance.js']) (0, eval)(readFileSync(new URL('../' + f, import.meta.url), 'utf8'));
const calc = window.AppViews.Finance._calc;
const near = (a, b) => assert.ok(Math.abs(a - b) < 0.01, `${a} != ${b}`);
const cost = (kind, amount, x = {}) => ({ id: kind + amount, kind, data: { name: kind, amount, by: 'revenue', targets: [], ...x } });
const items = [
  { id: 'milo', kind: 'product', data: { name: 'Milo', qty: 100, price: 20000 } },
  { id: 'banh_beo', kind: 'product', data: { name: 'Bánh bèo', qty: 100, price: 30000 } },
  cost('material', 800000, { targets: ['milo'] }),
  cost('packaging', 200000, { by: 'even', targets: ['milo', 'banh_beo'] }),
  cost('marketing', 500000),
  cost('invest', 300000, { by: 'qty', periods: 3 })
];
const order = (x) => ({ status: 'completed', orderType: 'pickup', shipFee: 0, discountType: 'amount', discountValue: 0, items: [{ name: 'Milo', price: 20000, qty: 10 }], ...x });

// Kế hoạch: giá vốn theo món, marketing chia 40/60 theo doanh thu, đầu tư 300k/3 đợt chia đôi theo số lượng
let r = calc(items, [], 0);
near(r.plan.total.rev, 5000000); near(r.plan.total.cogs, 1000000); near(r.plan.total.fixed, 600000); near(r.plan.total.net, 3400000);
near(r.plan.rows[0].marketing, 200000); near(r.plan.rows[0].invest, 50000); near(r.plan.rows[0].cogs, 900000);
// Hòa vốn milo: 250k / (20k − 9k) = 22,7 → 23; thu hồi vốn: 1,15tr / 20k = 57,5 → 58
assert.equal(r.breakEven[0].units, 23); assert.equal(r.breakEven[0].recover, 58);
// Chưa bán gì: lỗ đúng bằng chi phí cố định, vốn cần thu gồm cả hàng tồn
near(r.actual.total.net, -600000); near(r.actual.total.spent, 1600000);

// Thực tế: bỏ phí ship, trừ giảm giá, bỏ đơn huỷ/hoàn, cộng thưởng shipper, món lạ vào dòng riêng
r = calc(items, [
  order({ orderType: 'ship', shipFee: 15000, shipperId: 's', discountValue: 20000 }),
  order({ status: 'cancelled' }), order({ status: 'returned' }),
  order({ items: [{ name: 'Nước suối', price: 8000, qty: 1 }] })
], 2000);
near(r.actual.rows[0].rev, 180000); near(r.actual.rows[0].cogs, 90000);
assert.equal(r.actual.rows[2].id, 'other'); near(r.actual.total.rev, 188000);
near(r.actual.total.fixed, 602000); near(r.actual.total.spent, 1602000);

// Bán vượt kế hoạch: vốn tăng theo giá vốn hàng đã bán. Combo: 1 milo + 1 bánh quy = 30k
r = calc(items, [order({ items: [{ name: 'Milo', price: 20000, qty: 200 }] })], 0);
near(r.actual.rows[0].spent, 1800000 + 250000);
r = calc(items, [order({ items: [{ name: 'Milo', price: 20000, qty: 1 }, { name: 'Bánh quy', price: 20000, qty: 1 }] })], 0);
near(r.actual.total.rev, 30000);

// Không bao giờ hòa vốn khi giá bán thấp hơn giá vốn; kế hoạch 0 không ra NaN
r = calc([{ id: 'milo', kind: 'product', data: { name: 'Milo', qty: 10, price: 1000 } }, cost('material', 90000)], [], 0);
assert.equal(r.breakEven[0].units, null);
r = calc([{ id: 'milo', kind: 'product', data: { name: 'Milo', qty: 0, price: 0 } }, cost('ops', 90000)], [], 0);
near(r.plan.total.net, -90000); assert.equal(r.breakEven[0].recover, null);
console.log('finance OK');
