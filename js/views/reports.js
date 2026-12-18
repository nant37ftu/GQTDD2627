window.AppViews = window.AppViews || {};

window.AppViews.Reports = (function () {
  var selectedDate = window.AppUtils.todayIso();
  var kpiScope = 'all'; // 'all' | 'day'
  var kpiOrderMode = 'active'; // 'active' (all non-cancelled/returned) | 'completed'

  function exportOrdersCsv(orders, label) {
    var utils = window.AppUtils;
    var state = window.AppStore.getState();
    var rows = [['Mã đơn', 'Ngày', 'Giờ', 'Khách hàng', 'SĐT', 'Loại đơn', 'Địa chỉ', 'Trạng thái', 'Thanh toán', 'Đã thu', 'Phí ship', 'Tổng tiền', 'Người tạo', 'Người KPI', 'Shipper']];
    orders.forEach(function (o) {
      var creator = state.staff.find(function (s) { return s.id === o.createdBy; });
      var kpi = state.staff.find(function (s) { return s.id === o.kpiStaffId; });
      var sp = state.staff.find(function (s) { return s.id === o.shipperId; });
      rows.push([
        o.id,
        o.date,
        o.time,
        o.customerName,
        o.customerPhone,
        o.orderType === 'ship' ? 'Shipper' : 'Tại chỗ',
        o.address,
        utils.statusMeta(o.status).label,
        'VietQR',
        o.isPaid ? 'Đã thu' : 'Chưa thu',
        o.shipFee || 0,
        utils.calcOrderTotal(o),
        creator ? creator.name : '',
        kpi ? kpi.name : '',
        sp ? sp.name : ''
      ]);
    });
    utils.downloadCsv('bao-cao-don-' + label + '.csv', rows);
  }

  function buildKpiRanking(state) {
    var utils = window.AppUtils;
    var kpiOpts = {
      completedOnly: kpiOrderMode === 'completed',
      dateIso: kpiScope === 'day' ? selectedDate : ''
    };
    return state.staff
      .filter(function (s) { return s.active; })
      .map(function (s) {
        return {
          staff: s,
          kpi: utils.calcStaffProductKpi(s.id, state.orders, kpiOpts)
        };
      })
      .sort(function (a, b) {
        if (b.kpi.totalSold !== a.kpi.totalSold) return b.kpi.totalSold - a.kpi.totalSold;
        if (b.kpi.progressPct !== a.kpi.progressPct) return b.kpi.progressPct - a.kpi.progressPct;
        if (b.kpi.revenue !== a.kpi.revenue) return b.kpi.revenue - a.kpi.revenue;
        return String(a.staff.name || '').localeCompare(String(b.staff.name || ''), 'vi');
      });
  }

  function render() {
    var state = window.AppStore.getState();
    var utils = window.AppUtils;
    var esc = utils.esc;
    var ic = window.AppIcons.icon;

    var dayOrders = state.orders.filter(function (o) {
      return o.date === selectedDate && o.status !== 'cancelled' && o.status !== 'returned';
    });
    var paidQr = dayOrders.filter(function (o) { return o.isPaid; }).reduce(function (s, o) { return s + utils.calcOrderTotal(o); }, 0);
    var unpaidQr = dayOrders.filter(function (o) { return !o.isPaid; }).reduce(function (s, o) { return s + utils.calcOrderTotal(o); }, 0);
    var totalRev = paidQr + unpaidQr;

    // Top products
    var prodAgg = {};
    dayOrders.forEach(function (o) {
      o.items.forEach(function (it) {
        if (!prodAgg[it.name]) prodAgg[it.name] = { name: it.name, qty: 0, rev: 0 };
        prodAgg[it.name].qty += it.qty;
        prodAgg[it.name].rev += it.price * it.qty;
      });
    });
    var topProds = Object.keys(prodAgg)
      .map(function (k) { return prodAgg[k]; })
      .sort(function (a, b) { return b.qty - a.qty; });

    // KPI ranking for all active members
    var kpiList = buildKpiRanking(state);
    var kpiScopeLabel = kpiScope === 'all' ? 'Toàn đợt' : 'Ngày ' + utils.formatDateVi(selectedDate);
    var kpiModeLabel = kpiOrderMode === 'active'
      ? 'Mọi đơn bán (trừ huỷ/hoàn)'
      : 'Chỉ đơn đã hoàn thành';
    var kpiDoneMembers = kpiList.filter(function (r) { return r.kpi.totalRemaining === 0; }).length;
    var kpiSumOrders = kpiList.reduce(function (s, r) { return s + r.kpi.ordersCount; }, 0);
    var kpiSumSold = kpiList.reduce(function (s, r) { return s + r.kpi.totalSold; }, 0);
    var kpiSumTarget = kpiList.reduce(function (s, r) { return s + r.kpi.totalTarget; }, 0);
    var kpiSumRemaining = kpiList.reduce(function (s, r) { return s + r.kpi.totalRemaining; }, 0);
    var kpiSumRev = kpiList.reduce(function (s, r) { return s + r.kpi.revenue; }, 0);
    var kpiAvgPct = kpiList.length
      ? Math.round(kpiList.reduce(function (s, r) { return s + r.kpi.progressPct; }, 0) / kpiList.length)
      : 0;

    var kpiRows = kpiList
      .map(function (r, idx) {
        var rank = idx + 1;
        var rankHtml = rank === 1
          ? '<span class="badge badge-amber mono">#1</span>'
          : rank === 2
            ? '<span class="badge badge-blue mono">#2</span>'
            : rank === 3
              ? '<span class="badge badge-accent mono">#3</span>'
              : '<span class="mono muted">#' + rank + '</span>';
        var remBadge = r.kpi.totalRemaining === 0
          ? '<span class="badge badge-green">Đạt</span>'
          : '<span class="badge ' + (r.kpi.totalSold > 0 ? 'badge-amber' : 'badge-red') + '">Còn ' + r.kpi.totalRemaining + '</span>';
        return (
          '<tr>' +
          '<td style="text-align:center">' + rankHtml + '</td>' +
          '<td><strong>' + esc(r.staff.name) + '</strong> <span class="mono muted" style="font-size:12px">@' + esc(r.staff.username) + '</span></td>' +
          '<td class="mono" style="text-align:center">' + r.kpi.ordersCount + '</td>' +
          '<td class="mono" style="text-align:center"><strong>' + r.kpi.totalSold + '</strong><span class="muted">/' + r.kpi.totalTarget + '</span></td>' +
          '<td class="mono" style="text-align:center">' + remBadge + '</td>' +
          '<td class="mono muted" style="text-align:center">' + r.kpi.completedDishes + '/' + r.kpi.totalDishes + '</td>' +
          '<td style="min-width:130px">' +
          '<div class="kpi-prog-cell">' +
          '<div class="kpi-progress-track"><div class="kpi-progress-fill' + (r.kpi.totalRemaining === 0 ? ' is-done' : '') + '" style="width:' + r.kpi.progressPct + '%"></div></div>' +
          '<span class="mono muted" style="font-size:12px;min-width:34px;text-align:right">' + r.kpi.progressPct + '%</span>' +
          '</div>' +
          '</td>' +
          '<td class="mono" style="text-align:right"><strong>' + utils.formatVnd(r.kpi.revenue) + '</strong></td>' +
          '</tr>'
        );
      })
      .join('');

    var kpiTotalRow = kpiList.length
      ? '<tr class="kpi-total-row">' +
        '<td></td>' +
        '<td><strong>Tổng cộng (' + kpiList.length + ' thành viên)</strong></td>' +
        '<td class="mono" style="text-align:center"><strong>' + kpiSumOrders + '</strong></td>' +
        '<td class="mono" style="text-align:center"><strong>' + kpiSumSold + '</strong><span class="muted">/' + kpiSumTarget + '</span></td>' +
        '<td class="mono" style="text-align:center">' +
        (kpiSumRemaining === 0
          ? '<span class="badge badge-green">Đạt hết</span>'
          : '<span class="badge badge-accent">Còn ' + kpiSumRemaining + '</span>') +
        '</td>' +
        '<td class="mono muted" style="text-align:center">' + kpiDoneMembers + '/' + kpiList.length + ' đạt</td>' +
        '<td>' +
        '<div class="kpi-prog-cell">' +
        '<div class="kpi-progress-track"><div class="kpi-progress-fill' + (kpiSumRemaining === 0 ? ' is-done' : '') + '" style="width:' + kpiAvgPct + '%"></div></div>' +
        '<span class="mono" style="font-size:12px;font-weight:700;min-width:34px;text-align:right">' + kpiAvgPct + '%</span>' +
        '</div>' +
        '</td>' +
        '<td class="mono" style="text-align:right"><strong>' + utils.formatVnd(kpiSumRev) + '</strong></td>' +
        '</tr>'
      : '';

    // Shipper payout across all completed ship orders
    var bonus = Number(state.settings.shipBonusPerOrder) || 0;
    var shipperAgg = {};
    var totalShipPayout = 0;
    var totalShipOrders = 0;
    state.orders.forEach(function (o) {
      if (o.orderType === 'ship' && o.status === 'completed' && o.shipperId) {
        if (!shipperAgg[o.shipperId]) shipperAgg[o.shipperId] = { id: o.shipperId, orders: 0, fee: 0, payout: 0 };
        shipperAgg[o.shipperId].orders += 1;
        shipperAgg[o.shipperId].fee += Number(o.shipFee) || 0;
        shipperAgg[o.shipperId].payout += (Number(o.shipFee) || 0) + bonus;
        totalShipOrders += 1;
        totalShipPayout += (Number(o.shipFee) || 0) + bonus;
      }
    });
    var shipperRows = Object.keys(shipperAgg)
      .map(function (id) {
        var sp = state.staff.find(function (s) { return s.id === id; });
        var r = shipperAgg[id];
        return (
          '<tr>' +
          '<td><strong>' + esc(sp ? sp.name : id) + '</strong></td>' +
          '<td class="mono">' + r.orders + '</td>' +
          '<td class="mono">' + utils.formatVnd(r.fee) + '</td>' +
          '<td class="mono"><strong>' + utils.formatVnd(r.payout) + '</strong></td>' +
          '</tr>'
        );
      })
      .join('');

    return (
      '<div class="card card-pad zone-card zone-coral row-between">' +
      '<div><strong class="zone-title">Tổng kết toàn đợt</strong>' +
      '<div class="muted" style="font-size:13px">' + state.orders.length + ' đơn hàng · Toàn bộ thu qua VietQR</div></div>' +
      '<div class="row-gap no-print">' +
      '<button type="button" class="btn btn-secondary" id="exp-all-csv">' + ic('download') + ' Xuất CSV toàn đợt</button>' +
      '<button type="button" class="btn btn-primary" id="print-report">' + ic('printer') + ' In / Lưu PDF</button>' +
      '</div>' +
      '</div>' +

      '<div class="card card-pad zone-card zone-blue" style="display:flex;flex-direction:column;gap:16px">' +
      '<div class="row-between">' +
      '<strong class="zone-title">Báo cáo ngày ' + utils.formatDateVi(selectedDate) + '</strong>' +
      '<div class="row-gap no-print">' +
      '<input type="date" id="rep-date" class="input input-sm" style="width:150px" value="' + esc(selectedDate) + '" />' +
      '<button type="button" class="btn btn-sm btn-secondary" id="exp-day-csv">' + ic('download') + ' CSV ngày</button>' +
      '</div>' +
      '</div>' +
      '<div class="grid-3">' +
      '<div class="card stat-card stat-blue"><div class="stat-label">Tổng đơn hợp lệ</div><div class="stat-value">' + dayOrders.length + '</div><div class="stat-meta">Doanh thu: ' + utils.formatVnd(totalRev) + '</div></div>' +
      '<div class="card stat-card stat-green"><div class="stat-label">Đã thu VietQR</div><div class="stat-value" style="color:var(--green)">' + utils.formatVnd(paidQr) + '</div><div class="stat-meta">Đã xác nhận chuyển khoản</div></div>' +
      '<div class="card stat-card stat-amber"><div class="stat-label">Chưa thu VietQR</div><div class="stat-value" style="color:var(--amber)">' + utils.formatVnd(unpaidQr) + '</div><div class="stat-meta">Chờ đối soát khi giao</div></div>' +
      '</div>' +
      '</div>' +

      '<div class="card card-pad zone-card zone-amber">' +
      '<strong class="zone-title" style="display:flex;margin-bottom:12px">Sản phẩm bán chạy ngày ' + utils.formatDateVi(selectedDate) + '</strong>' +
      (topProds.length
        ? '<div style="display:flex;flex-direction:column;gap:8px">' +
          topProds.map(function (p) {
            return '<div class="status-row"><span>' + esc(p.name) + '</span><span class="mono"><strong>' + p.qty + '</strong> · ' + utils.formatVnd(p.rev) + '</span></div>';
          }).join('') +
          '</div>'
        : '<p class="muted">Chưa có dữ liệu bán hàng trong ngày</p>') +
      '</div>' +

      '<div class="card card-pad zone-card zone-teal">' +
      '<div class="row-between" style="margin-bottom:12px;flex-wrap:wrap;gap:10px">' +
      '<div>' +
      '<strong class="zone-title">Xếp hạng KPI tất cả thành viên (' + esc(kpiScopeLabel) + ')</strong>' +
      '<div class="muted" style="font-size:13px">' + kpiList.length + ' thành viên · ' + kpiDoneMembers + '/' + kpiList.length + ' đạt KPI · ' + esc(kpiModeLabel) + '</div>' +
      '</div>' +
      '<div class="row-gap no-print" style="flex-wrap:wrap">' +
      '<button type="button" class="chip chip-sm ' + (kpiScope === 'all' ? 'active' : '') + '" data-rep-kpi-scope="all">Toàn đợt</button>' +
      '<button type="button" class="chip chip-sm ' + (kpiScope === 'day' ? 'active' : '') + '" data-rep-kpi-scope="day">Theo ngày</button>' +
      '<button type="button" class="chip chip-sm ' + (kpiOrderMode === 'active' ? 'active' : '') + '" data-rep-kpi-mode="active">Mọi đơn bán</button>' +
      '<button type="button" class="chip chip-sm ' + (kpiOrderMode === 'completed' ? 'active' : '') + '" data-rep-kpi-mode="completed">Chỉ đơn hoàn thành</button>' +
      '<button type="button" class="btn btn-sm btn-secondary" id="exp-kpi-csv">' + ic('download') + ' CSV KPI</button>' +
      '</div>' +
      '</div>' +
      '<div class="table-wrap"><table>' +
      '<thead><tr>' +
      '<th style="width:60px;text-align:center">Hạng</th>' +
      '<th>Thành viên</th>' +
      '<th style="text-align:center">Đơn KPI</th>' +
      '<th style="text-align:center">Đã bán / KPI</th>' +
      '<th style="text-align:center">Còn lại</th>' +
      '<th style="text-align:center">Món đạt</th>' +
      '<th>Tiến độ</th>' +
      '<th style="text-align:right">Doanh thu KPI</th>' +
      '</tr></thead>' +
      '<tbody>' + (kpiRows || '<tr><td colspan="8" class="muted" style="text-align:center">Chưa có thành viên đang hoạt động</td></tr>') + '</tbody>' +
      (kpiTotalRow ? '<tfoot>' + kpiTotalRow + '</tfoot>' : '') +
      '</table></div>' +
      '</div>' +

      '<div class="card card-pad zone-card zone-green">' +
      '<div class="row-between" style="margin-bottom:12px">' +
      '<div><strong class="zone-title">Chi phí Shipper cả đợt</strong>' +
      '<div class="muted" style="font-size:13px">Tổng giải ngân: ' + utils.formatVnd(totalShipPayout) + ' · ' + totalShipOrders + ' đơn giao thành công</div></div>' +
      '<button type="button" class="btn btn-sm btn-secondary no-print" id="exp-ship-csv">' + ic('download') + ' CSV Shipper</button>' +
      '</div>' +
      '<div class="table-wrap"><table>' +
      '<thead><tr><th>Shipper</th><th>Số đơn</th><th>Phí ship</th><th>Giải ngân (gồm thưởng ' + utils.formatVnd(bonus) + '/đơn)</th></tr></thead>' +
      '<tbody>' + (shipperRows || '<tr><td colspan="4" class="muted">Chưa có đơn giao hoàn thành</td></tr>') + '</tbody>' +
      '</table></div>' +
      '</div>'
    );
  }

  function bind(root) {
    var dateInp = root.querySelector('#rep-date');
    if (dateInp) {
      dateInp.addEventListener('change', function (e) {
        selectedDate = e.target.value || window.AppUtils.todayIso();
        window.AppMain.render();
      });
    }
    var expAll = root.querySelector('#exp-all-csv');
    if (expAll) {
      expAll.addEventListener('click', function () {
        exportOrdersCsv(window.AppStore.getState().orders, 'toan-dot');
      });
    }
    var expDay = root.querySelector('#exp-day-csv');
    if (expDay) {
      expDay.addEventListener('click', function () {
        var list = window.AppStore.getState().orders.filter(function (o) { return o.date === selectedDate; });
        exportOrdersCsv(list, selectedDate);
      });
    }
    var printBtn = root.querySelector('#print-report');
    if (printBtn) {
      printBtn.addEventListener('click', function () { window.print(); });
    }
    root.querySelectorAll('[data-rep-kpi-scope]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        kpiScope = btn.getAttribute('data-rep-kpi-scope') || 'all';
        window.AppMain.render();
      });
    });
    root.querySelectorAll('[data-rep-kpi-mode]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        kpiOrderMode = btn.getAttribute('data-rep-kpi-mode') || 'active';
        window.AppMain.render();
      });
    });
    var expKpi = root.querySelector('#exp-kpi-csv');
    if (expKpi) {
      expKpi.addEventListener('click', function () {
        var list = buildKpiRanking(window.AppStore.getState());
        var rows = [['Hạng', 'Thành viên', 'Tên đăng nhập', 'Số đơn KPI', 'Đã bán (SP)', 'Chỉ tiêu (SP)', 'Còn lại (SP)', 'Món đạt', 'Tiến độ (%)', 'Doanh thu KPI']];
        list.forEach(function (r, idx) {
          rows.push([
            idx + 1,
            r.staff.name,
            r.staff.username,
            r.kpi.ordersCount,
            r.kpi.totalSold,
            r.kpi.totalTarget,
            r.kpi.totalRemaining,
            r.kpi.completedDishes + '/' + r.kpi.totalDishes,
            r.kpi.progressPct + '%',
            r.kpi.revenue
          ]);
        });
        var suffix = kpiScope === 'all' ? 'toan-dot' : selectedDate;
        window.AppUtils.downloadCsv('xep-hang-kpi-' + suffix + '.csv', rows);
      });
    }
    var expShip = root.querySelector('#exp-ship-csv');
    if (expShip) {
      expShip.addEventListener('click', function () {
        var state = window.AppStore.getState();
        var bonus = Number(state.settings.shipBonusPerOrder) || 0;
        var map = {};
        state.orders.forEach(function (o) {
          if (o.orderType === 'ship' && o.status === 'completed' && o.shipperId) {
            if (!map[o.shipperId]) map[o.shipperId] = { orders: 0, fee: 0, payout: 0 };
            map[o.shipperId].orders += 1;
            map[o.shipperId].fee += Number(o.shipFee) || 0;
            map[o.shipperId].payout += (Number(o.shipFee) || 0) + bonus;
          }
        });
        var rows = [['Shipper', 'Đơn', 'Phí ship', 'Giải ngân']];
        Object.keys(map).forEach(function (id) {
          var sp = state.staff.find(function (s) { return s.id === id; });
          rows.push([sp ? sp.name : id, map[id].orders, map[id].fee, map[id].payout]);
        });
        window.AppUtils.downloadCsv('shipper-kpi.csv', rows);
      });
    }
  }

  return { render: render, bind: bind };
})();
