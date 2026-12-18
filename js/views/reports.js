window.AppViews = window.AppViews || {};

window.AppViews.Reports = (function () {
  var selectedDate = window.AppUtils.todayIso();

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
