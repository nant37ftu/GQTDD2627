window.AppViews = window.AppViews || {};

// Tài chính & P/L, chỉ Admin. Dữ liệu ở bảng finance_items (RLS chỉ Admin), tải riêng ngoài AppStore
// vì state của AppStore dùng chung cho mọi thành viên.
window.AppViews.Finance = (function () {
  var TABLE = 'finance_items';
  var STALE_MS = 60000;
  var KINDS = [
    { id: 'marketing', label: 'Marketing', hint: 'Quảng cáo, standee, menu, sticker, quà tặng, chụp ảnh.' },
    { id: 'invest', label: 'Đầu tư ban đầu', hint: 'Đồ dùng được nhiều đợt. Mỗi đợt chỉ chịu một phần chi phí.' },
    { id: 'ops', label: 'Vận hành chung', hint: 'Chi phí cả đợt, không gắn với một món.' },
    { id: 'material', label: 'Nguyên liệu', hint: 'Tính vào giá vốn của món.' },
    { id: 'packaging', label: 'Bao bì', hint: 'Tính vào giá vốn của món.' }
  ];
  var BASES = { revenue: 'Theo doanh thu', qty: 'Theo số lượng', even: 'Chia đều' };

  var mode = 'actual';
  var cache = { uid: null, items: null, at: 0, error: '' };
  var loading = false;
  var draft = null; // khoản chi đang sửa, giữ ngoài DOM để realtime vẽ lại không mất chữ đang gõ
  var planDraft = null;
  var saving = false;

  // ── Tính toán (thuần, có test ở tests/finance.test.mjs) ─────────────

  function num(v) { return Math.max(0, Number(v) || 0); }

  // Doanh thu hàng (không gồm phí ship) theo món. Giảm giá và combo của đơn được chia theo giá trị từng món.
  function salesByProduct(orders) {
    var u = window.AppUtils;
    var out = {};
    (orders || []).forEach(function (o) {
      if (o.status === 'cancelled' || o.status === 'returned') return;
      var gross = u.calcOrderSubtotal(o);
      var goods = u.calcOrderTotal(o) - (o.orderType === 'ship' ? Number(o.shipFee) || 0 : 0);
      (o.items || []).forEach(function (it) {
        var key = u.classifyKpiProduct(it.name) || 'other';
        var s = out[key] || (out[key] = { qty: 0, rev: 0 });
        s.qty += num(it.qty);
        if (gross > 0) s.rev += (num(it.price) * num(it.qty) / gross) * goods;
      });
    });
    return out;
  }

  function charged(c) {
    return c.kind === 'invest' ? num(c.data.amount) / Math.max(1, num(c.data.periods)) : num(c.data.amount);
  }

  // Tỷ trọng luôn lấy theo kế hoạch để số phân bổ không nhảy mỗi khi có đơn mới.
  function allocate(data, amount, products) {
    var picked = products.filter(function (p) { return (data.targets || []).indexOf(p.id) !== -1; });
    if (!picked.length) picked = products;
    var weights = picked.map(function (p) {
      if (data.by === 'even') return 1;
      return num(p.data.qty) * (data.by === 'qty' ? 1 : num(p.data.price));
    });
    var sum = weights.reduce(function (a, b) { return a + b; }, 0);
    var out = {};
    picked.forEach(function (p, i) { out[p.id] = amount * (sum ? weights[i] / sum : 1 / picked.length); });
    return out;
  }

  function calc(items, orders, shipBonus) {
    var products = items.filter(function (i) { return i.kind === 'product'; });
    var costs = items.filter(function (i) { return i.kind !== 'product'; });
    var sales = salesByProduct(orders);
    var by = {};
    products.forEach(function (p) { by[p.id] = { material: 0, packaging: 0, marketing: 0, invest: 0, ops: 0, bonus: 0 }; });
    function add(kind, data, amount) {
      var parts = allocate(data, amount, products);
      Object.keys(parts).forEach(function (id) { by[id][kind] += parts[id]; });
    }
    costs.forEach(function (c) { add(c.kind, c.data, charged(c)); });
    var shipOrders = (orders || []).filter(function (o) { return o.orderType === 'ship' && o.status === 'completed' && o.shipperId; }).length;
    add('bonus', { by: 'revenue' }, shipOrders * num(shipBonus));

    function scenario(actual) {
      var rows = products.map(function (p) {
        var b = by[p.id];
        var planQty = num(p.data.qty);
        var s = actual ? sales[p.id] || { qty: 0, rev: 0 } : { qty: planQty, rev: planQty * num(p.data.price) };
        var ratio = planQty ? s.qty / planQty : 1;
        return finish({ id: p.id, name: p.data.name, qty: s.qty, rev: s.rev, material: b.material * ratio, packaging: b.packaging * ratio,
          marketing: b.marketing, invest: b.invest, ops: b.ops + (actual ? b.bonus : 0), direct: b.material + b.packaging });
      });
      var extra = Object.keys(sales).filter(function (k) { return !by[k]; });
      if (actual && extra.length) {
        var sumOf = function (f) { return extra.reduce(function (a, k) { return a + sales[k][f]; }, 0); };
        rows.push(finish({ id: 'other', name: 'Món ngoài kế hoạch', qty: sumOf('qty'), rev: sumOf('rev'),
          material: 0, packaging: 0, marketing: 0, invest: 0, ops: 0, direct: 0 }));
      }
      var total = { name: 'Tổng' };
      ['qty', 'rev', 'material', 'packaging', 'marketing', 'invest', 'ops', 'direct', 'spent'].forEach(function (k) {
        total[k] = rows.reduce(function (a, r) { return a + r[k]; }, 0);
      });
      var spent = total.spent;
      finish(total);
      total.spent = spent;
      return { rows: rows, total: total };
    }

    var plan = scenario(false);
    var actual = scenario(true);
    var breakEven = products.map(function (p, i) {
      var r = plan.rows[i];
      var price = num(p.data.price);
      var unitCost = r.qty ? r.cogs / r.qty : 0;
      var margin = price - unitCost;
      return { id: p.id, name: p.data.name, planQty: r.qty, price: price, unitCost: unitCost, unitMargin: margin,
        units: margin > 0 ? Math.ceil(r.fixed / margin - 1e-9) : null,
        recover: price > 0 ? Math.ceil(r.spent / price - 1e-9) : null,
        sold: actual.rows[i].qty, progress: actual.rows[i].spent ? actual.rows[i].rev / actual.rows[i].spent : 1 };
    });
    return { plan: plan, actual: actual, breakEven: breakEven };
  }

  // spent = tiền đã bỏ ra kể cả hàng chưa bán; nếu bán vượt kế hoạch thì tính theo giá vốn hàng đã bán.
  function finish(r) {
    r.cogs = r.material + r.packaging;
    r.gross = r.rev - r.cogs;
    r.fixed = r.marketing + r.invest + r.ops;
    r.net = r.gross - r.fixed;
    r.spent = Math.max(r.direct, r.cogs) + r.fixed;
    return r;
  }

  // ── Tải & lưu ───────────────────────────────────────────────────────

  function load(force) {
    var me = window.AppStore.getCurrentUser();
    if (!me || !window.AppStore.isAdminView()) return;
    if (cache.uid !== me.id) {
      cache = { uid: me.id, items: null, at: 0, error: '' };
      draft = planDraft = null;
    }
    if (loading || (!force && Date.now() - cache.at < STALE_MS)) return;
    loading = true;
    var target = cache;
    window.AppStore.client.from(TABLE).select('*').order('sort', { ascending: true }).then(function (res) {
      if (res.error) throw res.error;
      target.items = res.data;
      target.error = '';
    }).catch(function (err) {
      target.error = err.message || String(err);
    }).then(function () {
      target.at = Date.now();
      loading = false;
      window.AppMain.render();
    });
  }

  function write(job, doneMsg) {
    if (saving) return;
    saving = true;
    window.AppMain.render();
    job.then(function (results) {
      var bad = [].concat(results).find(function (r) { return r.error; });
      if (bad) throw bad.error;
      draft = planDraft = null;
      window.AppMain.toast(doneMsg);
    }).catch(function (err) {
      window.AppMain.toast('Chưa lưu được: ' + (err.message || err));
    }).then(function () {
      saving = false;
      load(true);
      window.AppMain.render();
    });
  }

  function table() { return window.AppStore.client.from(TABLE); }
  function upsert(row) {
    return table().upsert({ id: row.id, kind: row.kind, data: row.data, sort: row.sort, updated_at: new Date().toISOString() });
  }

  // ── Giao diện ───────────────────────────────────────────────────────

  function digits(s) { return Number(String(s).replace(/\D/g, '')) || 0; }
  function money(v) {
    var n = Math.round(v) || 0;
    return '<span' + (n < 0 ? ' class="fin-neg"' : '') + '>' + window.AppUtils.formatVnd(n) + '</span>';
  }
  function count(v) { return Math.round(v).toLocaleString('vi-VN'); }
  function pct(a, b) { return b && a ? (a / b * 100).toLocaleString('vi-VN', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + '%' : '–'; }
  function td(html) { return '<td class="fin-num">' + html + '</td>'; }
  function ths(list) {
    return '<thead><tr>' + list.map(function (h, i) { return '<th scope="col"' + (i ? ' class="fin-num"' : '') + '>' + h + '</th>'; }).join('') + '</tr></thead>';
  }

  function statement(r) {
    var P = r.plan.total;
    var A = r.actual.total;
    function line(label, key, sign, cls) {
      return '<tr class="' + (cls || '') + '"><td>' + label + '</td>' + [P, A].map(function (t) {
        return td(sign < 0 ? window.AppUtils.formatVnd(-t[key] || 0) : money(t[key])) + td(pct(sign * t[key], t.rev));
      }).join('') + '</tr>';
    }
    return '<div class="card card-pad"><h2 class="card-title">Báo cáo lãi lỗ</h2><div class="table-wrap"><table class="fin-wide">' +
      ths(['Chỉ tiêu', 'Kế hoạch', '% DT', 'Thực tế', '% DT']) + '<tbody>' +
      line('Doanh thu (không gồm phí ship)', 'rev', 1, 'fin-sum') +
      line('Nguyên liệu', 'material', -1, 'fin-sub') + line('Bao bì', 'packaging', -1, 'fin-sub') +
      line('Lợi nhuận gộp', 'gross', 1, 'fin-sum') +
      line('Marketing', 'marketing', -1, 'fin-sub') + line('Đầu tư ban đầu', 'invest', -1, 'fin-sub') + line('Vận hành chung', 'ops', -1, 'fin-sub') +
      line('Lợi nhuận ròng', 'net', 1, 'fin-sum') +
      '</tbody></table></div><p class="fin-hint">Cột Thực tế chỉ tính giá vốn của hàng đã bán, và tính cả đơn đang xử lý. Thưởng shipper nằm trong Vận hành chung.</p></div>';
  }

  function recovery(r) {
    var t = r.actual.total;
    var left = t.spent - t.rev;
    var width = t.spent ? Math.min(100, t.rev / t.spent * 100) : 100;
    return '<div class="card card-pad"><h2 class="card-title">Thu hồi vốn</h2>' +
      '<div class="stat-value">' + pct(t.rev, t.spent) + '</div>' +
      '<div class="fin-bar" aria-hidden="true"><div style="width:' + width.toFixed(1) + '%"></div></div>' +
      '<p class="fin-hint">Đã bán ' + money(t.rev) + ' trên ' + money(t.spent) + ' chi phí, gồm cả hàng chưa bán.</p>' +
      '<p style="margin:12px 0 0">' + (left > 0
        ? 'Cần bán thêm <strong>' + money(left) + '</strong> để hòa vốn.'
        : 'Đã hòa vốn. Nếu dừng bán ngay, dự án lãi <strong>' + money(-left) + '</strong>.') + '</p></div>';
  }

  function productTable(s) {
    var esc = window.AppUtils.esc;
    function cells(p) {
      return td(count(p.qty)) + td(money(p.rev)) + td(money(p.cogs)) + td(money(p.gross)) + td(pct(p.gross, p.rev)) +
        td(money(p.marketing)) + td(money(p.invest)) + td(money(p.ops)) + td(money(p.net)) + td(pct(p.net, p.rev));
    }
    return '<div class="card card-pad"><h2 class="card-title">Lãi lỗ theo món · ' + (mode === 'plan' ? 'Kế hoạch' : 'Thực tế') + '</h2>' +
      '<div class="table-wrap"><table class="fin-wide">' +
      ths(['Món', 'SL bán', 'Doanh thu', 'Giá vốn', 'LN gộp', 'Biên gộp', 'Marketing', 'Đầu tư', 'Vận hành', 'LN ròng', 'Biên ròng']) +
      '<tbody>' + s.rows.map(function (p) { return '<tr><td>' + esc(p.name) + '</td>' + cells(p) + '</tr>'; }).join('') + '</tbody>' +
      '<tfoot><tr><td>Tổng</td>' + cells(s.total) + '</tr></tfoot></table></div></div>';
  }

  function breakEvenTable(r) {
    var esc = window.AppUtils.esc;
    return '<div class="card card-pad"><div class="card-head"><h2 class="card-title">Điểm hòa vốn theo món</h2>' +
      '<button type="button" class="btn btn-sm btn-secondary no-print" id="fin-plan">Sửa kế hoạch bán</button></div>' +
      '<div class="table-wrap"><table class="fin-wide">' +
      ths(['Món', 'Giá bán', 'Giá vốn/đv', 'Lãi gộp/đv', 'Hòa vốn', 'Thu hồi vốn', 'Kế hoạch', 'Đã bán', 'Đã thu hồi']) + '<tbody>' +
      r.breakEven.map(function (b) {
        return '<tr><td>' + esc(b.name) + '</td>' + td(money(b.price)) + td(money(b.unitCost)) + td(money(b.unitMargin)) +
          td(b.units === null ? 'Không thể' : count(b.units)) + td(b.recover === null ? 'Không thể' : '<strong>' + count(b.recover) + '</strong>') +
          td(count(b.planQty)) + td(count(b.sold)) +
          td('<span class="badge ' + (b.progress >= 1 ? 'badge-green' : 'badge-amber') + '">' + Math.floor(b.progress * 100) + '%</span>') + '</tr>';
      }).join('') + '</tbody></table></div>' +
      '<p class="fin-hint">Hòa vốn: số cần bán để lãi gộp bù chi phí chung, nếu chỉ nhập theo lượng bán được. Thu hồi vốn: số cần bán để lấy lại toàn bộ tiền đã chi, kể cả hàng tồn.</p></div>';
  }

  function costCard(items) {
    var esc = window.AppUtils.esc;
    var ic = window.AppIcons.icon;
    var names = {};
    items.forEach(function (i) { if (i.kind === 'product') names[i.id] = i.data.name; });
    return '<div class="card card-pad"><h2 class="card-title">Các khoản chi</h2>' + KINDS.map(function (k) {
      var list = items.filter(function (i) { return i.kind === k.id; });
      var sum = list.reduce(function (a, c) { return a + charged(c); }, 0);
      return '<section class="fin-group"><div class="row-between"><div><strong>' + k.label + ' · ' + money(sum) + '</strong><p class="fin-hint">' + k.hint + '</p></div>' +
        '<button type="button" class="btn btn-sm btn-secondary no-print" data-fin-add="' + k.id + '" aria-label="Thêm khoản ' + k.label + '">' + ic('plus') + ' Thêm</button></div>' +
        list.map(function (c) {
          var d = c.data;
          var targets = (d.targets || []).map(function (t) { return names[t]; }).filter(Boolean);
          var meta = (targets.length ? targets.join(', ') : 'Tất cả món') + (targets.length === 1 ? '' : ' · ' + (BASES[d.by] || BASES.revenue));
          if (k.id === 'invest' && num(d.periods) > 1) meta += ' · ' + window.AppUtils.formatVnd(d.amount) + ' chia ' + num(d.periods) + ' đợt';
          if (d.note) meta += ' · ' + d.note;
          return '<button type="button" class="fin-cost" data-fin-edit="' + esc(c.id) + '"><span>' + esc(d.name) + '<small>' + esc(meta) + '</small></span>' +
            '<span class="fin-num">' + money(charged(c)) + '</span></button>';
        }).join('') + '</section>';
    }).join('') + '</div>';
  }

  function modal(title, body) {
    return '<div class="modal-backdrop" id="fin-modal"><div class="modal-card" role="dialog" aria-modal="true" aria-label="' + title + '">' +
      '<div class="modal-head"><h3 class="modal-title">' + title + '</h3>' +
      '<button type="button" class="btn btn-sm btn-ghost" data-fin-close aria-label="Đóng">' + window.AppIcons.icon('x') + '</button></div>' +
      '<form class="fin-form" id="fin-form">' + body + '</form></div></div>';
  }
  function saveBtn() {
    return '<button type="button" class="btn btn-secondary" data-fin-close>Huỷ</button>' +
      '<button type="submit" class="btn btn-primary"' + (saving ? ' disabled' : '') + '>' + (saving ? 'Đang lưu…' : 'Lưu') + '</button>';
  }
  function options(list, value) {
    return list.map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === value ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('');
  }

  function costModal(products) {
    var esc = window.AppUtils.esc;
    var d = draft.data;
    return modal(draft.isNew ? 'Thêm khoản chi' : 'Sửa khoản chi',
      '<label><span>Tên khoản chi</span><input class="input" id="fin-name" maxlength="80" required value="' + esc(d.name) + '" /></label>' +
      '<label><span>Nhóm</span><select class="select" id="fin-kind">' + options(KINDS.map(function (k) { return [k.id, k.label]; }), draft.kind) + '</select></label>' +
      '<label><span>Tổng tiền (đồng)</span><input class="input" id="fin-amount" inputmode="numeric" required value="' + (d.amount ? count(d.amount) : '') + '" /></label>' +
      (draft.kind === 'invest' ? '<label><span>Dùng cho mấy đợt gây quỹ</span><input class="input" id="fin-periods" type="number" min="1" max="50" value="' + num(d.periods || 1) + '" /></label>' : '') +
      '<fieldset><legend>Phân bổ cho món (bỏ trống = tất cả)</legend><div class="fin-checks">' + products.map(function (p) {
        return '<label><input type="checkbox" id="fin-t-' + esc(p.id) + '" data-fin-target="' + esc(p.id) + '"' + (d.targets.indexOf(p.id) !== -1 ? ' checked' : '') + ' />' + esc(p.data.name) + '</label>';
      }).join('') + '</div></fieldset>' +
      '<label><span>Cách chia</span><select class="select" id="fin-by">' + options(Object.keys(BASES).map(function (k) { return [k, BASES[k]]; }), d.by) + '</select></label>' +
      '<label><span>Ghi chú</span><input class="input" id="fin-note" maxlength="200" value="' + esc(d.note) + '" /></label>' +
      '<div class="fin-actions">' + (draft.isNew ? '' : '<button type="button" class="btn btn-danger-outline" id="fin-delete">Xoá</button>') + saveBtn() + '</div>');
  }

  function planModal() {
    var esc = window.AppUtils.esc;
    return modal('Kế hoạch bán',
      '<p class="fin-hint">Giá vốn mỗi đơn vị = chi phí nhập chia cho số lượng kế hoạch. Nhập thêm hàng thì sửa cả số lượng ở đây lẫn khoản chi.</p>' +
      '<div class="fin-plan-row"><strong>Món</strong><strong>Số lượng</strong><strong>Giá bán</strong></div>' +
      planDraft.map(function (p, i) {
        return '<div class="fin-plan-row"><span>' + esc(p.data.name) + '</span>' + ['qty', 'price'].map(function (f) {
          return '<input class="input" id="fin-p-' + i + '-' + f + '" data-i="' + i + '" data-f="' + f + '" inputmode="numeric" aria-label="' +
            (f === 'qty' ? 'Số lượng ' : 'Giá bán ') + esc(p.data.name) + '" value="' + count(num(p.data[f])) + '" />';
        }).join('') + '</div>';
      }).join('') + '<div class="fin-actions">' + saveBtn() + '</div>');
  }

  function compute() {
    var state = window.AppStore.getState();
    return calc(cache.items, state.orders, state.settings.shipBonusPerOrder);
  }

  function render() {
    // Lớp chặn ở giao diện; lớp chặn thật là RLS của finance_items.
    if (!window.AppStore.isAdminView()) return '';
    load(false);
    var esc = window.AppUtils.esc;
    var ic = window.AppIcons.icon;
    if (cache.error) {
      return '<div class="card card-pad"><strong>Chưa tải được dữ liệu tài chính</strong><p class="muted">' + esc(cache.error) + '</p>' +
        '<button type="button" class="btn btn-secondary" id="fin-retry">Thử lại</button></div>';
    }
    if (!cache.items) return '<div class="card card-pad muted">Đang tải dữ liệu tài chính…</div>';
    var products = cache.items.filter(function (i) { return i.kind === 'product'; });
    if (!products.length) {
      return '<div class="fin"><div class="card card-pad"><strong>Chưa có kế hoạch bán</strong><p class="muted">Nhập số lượng và giá bán của từng món để bắt đầu tính lãi lỗ.</p>' +
        '<button type="button" class="btn btn-primary" id="fin-plan">Nhập kế hoạch bán</button></div>' + (planDraft ? planModal() : '') + '</div>';
    }
    var r = compute();
    var s = mode === 'plan' ? r.plan : r.actual;
    var t = s.total;
    function stat(label, value, meta) {
      return '<div class="card stat-card"><div class="stat-label">' + label + '</div><div class="stat-value">' + money(value) + '</div><div class="stat-meta">' + meta + '</div></div>';
    }
    return '<div class="fin"><div class="row-between no-print"><div class="seg" role="group" aria-label="Số liệu hiển thị">' +
      [['actual', 'Thực tế'], ['plan', 'Kế hoạch']].map(function (m) {
        return '<button type="button" data-fin-mode="' + m[0] + '" aria-pressed="' + (mode === m[0]) + '" class="' + (mode === m[0] ? 'active' : '') + '">' + m[1] + '</button>';
      }).join('') + '</div><div class="row-gap"><button type="button" class="btn btn-secondary" id="fin-csv">' + ic('download') + ' Xuất CSV</button>' +
      '<button type="button" class="btn btn-secondary" id="fin-print">' + ic('printer') + ' In / Lưu PDF</button></div></div>' +
      '<div class="grid-4">' + stat('Doanh thu', t.rev, count(t.qty) + ' sản phẩm') +
      stat('Lợi nhuận gộp', t.gross, 'Biên gộp ' + pct(t.gross, t.rev)) +
      stat('Marketing, đầu tư, vận hành', t.fixed, pct(t.fixed, t.rev) + ' doanh thu') +
      stat('Lợi nhuận ròng', t.net, 'Biên ròng ' + pct(t.net, t.rev)) + '</div>' +
      '<div class="dash-chart-row">' + statement(r) + recovery(r) + '</div>' +
      productTable(s) + breakEvenTable(r) + costCard(cache.items) +
      (draft ? costModal(products) : planDraft ? planModal() : '') + '</div>';
  }

  function exportCsv() {
    var r = compute();
    var rows = [['Số liệu', 'Món', 'SL bán', 'Doanh thu', 'Nguyên liệu', 'Bao bì', 'LN gộp', 'Marketing', 'Đầu tư', 'Vận hành', 'LN ròng']];
    [['Kế hoạch', r.plan], ['Thực tế', r.actual]].forEach(function (s) {
      s[1].rows.concat(s[1].total).forEach(function (p) {
        rows.push([s[0], p.name].concat(['qty', 'rev', 'material', 'packaging', 'gross', 'marketing', 'invest', 'ops', 'net'].map(function (k) { return Math.round(p[k]); })));
      });
    });
    window.AppUtils.downloadCsv('p-l-' + window.AppUtils.todayIso() + '.csv', rows);
  }

  function newId() { return 'fc-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7); }

  function openPlan() {
    var have = cache.items.filter(function (i) { return i.kind === 'product'; });
    planDraft = have.length ? JSON.parse(JSON.stringify(have)) : window.AppUtils.STAFF_KPI_TARGETS.map(function (t, i) {
      return { id: t.id, kind: 'product', sort: i, data: { name: t.name, unit: t.unit, qty: 0, price: 0 } };
    });
  }

  function saveCost() {
    var d = draft.data;
    d.name = d.name.trim();
    if (!d.name || !d.amount) return window.AppMain.toast('Nhập tên và số tiền của khoản chi');
    write(upsert(draft), 'Đã lưu khoản chi');
  }

  function bind(root) {
    var rerender = window.AppMain.render;
    function on(sel, ev, fn) {
      root.querySelectorAll(sel).forEach(function (el) { el.addEventListener(ev, function (e) { fn(el, e); }); });
    }
    function close() { if (!saving) { draft = planDraft = null; rerender(); } }

    on('#fin-retry', 'click', function () { cache.error = ''; load(true); rerender(); });
    on('[data-fin-mode]', 'click', function (el) { mode = el.getAttribute('data-fin-mode'); rerender(); });
    on('#fin-csv', 'click', exportCsv);
    on('#fin-print', 'click', function () { window.print(); });
    on('#fin-plan', 'click', function () { openPlan(); rerender(); });
    on('[data-fin-add]', 'click', function (el) {
      draft = { isNew: true, id: newId(), kind: el.getAttribute('data-fin-add'), sort: 1000,
        data: { name: '', amount: 0, by: 'revenue', targets: [], periods: 1, note: '' } };
      rerender();
      document.getElementById('fin-name').focus();
    });
    on('[data-fin-edit]', 'click', function (el) {
      var item = cache.items.find(function (i) { return i.id === el.getAttribute('data-fin-edit'); });
      draft = { id: item.id, kind: item.kind, sort: item.sort,
        data: Object.assign({ name: '', amount: 0, by: 'revenue', targets: [], periods: 1, note: '' }, JSON.parse(JSON.stringify(item.data))) };
      rerender();
      document.getElementById('fin-name').focus();
    });
    on('[data-fin-close]', 'click', close);
    on('#fin-modal', 'mousedown', function (el, e) { if (e.target === el) close(); });
    on('#fin-modal', 'keydown', function (el, e) { if (e.key === 'Escape') close(); });

    on('#fin-name', 'input', function (el) { draft.data.name = el.value; });
    on('#fin-note', 'input', function (el) { draft.data.note = el.value; });
    on('#fin-amount', 'input', function (el) { draft.data.amount = digits(el.value); });
    on('#fin-amount', 'blur', function (el) { el.value = draft && draft.data.amount ? count(draft.data.amount) : ''; });
    on('#fin-periods', 'input', function (el) { draft.data.periods = Math.max(1, digits(el.value)); });
    on('#fin-by', 'change', function (el) { draft.data.by = el.value; });
    on('#fin-kind', 'change', function (el) { draft.kind = el.value; rerender(); });
    on('[data-fin-target]', 'change', function () {
      draft.data.targets = Array.prototype.map.call(root.querySelectorAll('[data-fin-target]:checked'), function (c) { return c.getAttribute('data-fin-target'); });
    });
    on('.fin-plan-row input', 'input', function (el) { planDraft[el.getAttribute('data-i')].data[el.getAttribute('data-f')] = digits(el.value); });
    on('#fin-delete', 'click', function () {
      if (window.confirm('Xoá khoản chi "' + draft.data.name + '"? Không khôi phục được.')) write(table().delete().eq('id', draft.id), 'Đã xoá khoản chi');
    });
    on('#fin-form', 'submit', function (el, e) {
      e.preventDefault();
      if (draft) saveCost();
      else write(Promise.all(planDraft.map(upsert)), 'Đã lưu kế hoạch bán');
    });
  }

  return { render: render, bind: bind, _calc: calc };
})();
