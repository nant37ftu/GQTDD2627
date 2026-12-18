window.AppViews = window.AppViews || {};

window.AppViews.Leaderboard = (function () {
  var kpiOrderMode = 'active'; // 'active' (all non-cancelled/returned) | 'completed'

  function renderBoard(title, subtitle, entries, formatVal, zoneCls) {
    var esc = window.AppUtils.esc;
    var top3 = entries.slice(0, 3);
    var rest = entries.slice(3, 10);

    var podiumHtml = top3
      .map(function (item, idx) {
        var rankCls = idx === 0 ? ' first' : idx === 1 ? ' second' : ' third';
        var badgeCls = idx === 0 ? 'badge-amber' : idx === 1 ? 'badge-blue' : 'badge-accent';
        return (
          '<div class="podium-item' + rankCls + '">' +
          '<span class="badge ' + badgeCls + '" style="width:fit-content">Hạng ' + (idx + 1) + '</span>' +
          '<strong style="font-size:15px">' + esc(item.name) + '</strong>' +
          '<span class="mono" style="font-size:18px;font-weight:600">' + esc(formatVal(item.value)) + '</span>' +
          '<span class="muted" style="font-size:12px">' + esc(item.meta) + '</span>' +
          '</div>'
        );
      })
      .join('');

    var listHtml = rest
      .map(function (item, idx) {
        return (
          '<div class="status-row">' +
          '<span><strong class="mono muted">#' + (idx + 4) + '</strong> ' + esc(item.name) + '</span>' +
          '<span class="mono"><strong>' + esc(formatVal(item.value)) + '</strong> <span class="muted">· ' + esc(item.meta) + '</span></span>' +
          '</div>'
        );
      })
      .join('');

    return (
      '<div class="card card-pad zone-card ' + (zoneCls || 'zone-coral') + '">' +
      '<div class="row-between" style="margin-bottom:14px">' +
      '<div><strong class="zone-title">' + esc(title) + '</strong>' +
      '<div class="muted" style="font-size:12px">' + esc(subtitle) + '</div></div>' +
      '</div>' +
      (top3.length ? '<div class="podium">' + podiumHtml + '</div>' : '<p class="muted">Chưa có dữ liệu</p>') +
      '<div style="display:flex;flex-direction:column;gap:6px">' + listHtml + '</div>' +
      '</div>'
    );
  }

  function renderKpiBoard(state) {
    var utils = window.AppUtils;
    var esc = utils.esc;
    var kpiOpts = { completedOnly: kpiOrderMode === 'completed' };

    var kpiList = state.staff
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

    var doneMembers = kpiList.filter(function (r) { return r.kpi.totalRemaining === 0; }).length;
    var modeLabel = kpiOrderMode === 'active'
      ? 'Mọi đơn bán (trừ huỷ/hoàn)'
      : 'Chỉ đơn đã hoàn thành';

    var top3 = kpiList.slice(0, 3);
    var podiumHtml = top3
      .map(function (r, idx) {
        var rankCls = idx === 0 ? ' first' : idx === 1 ? ' second' : ' third';
        var badgeCls = idx === 0 ? 'badge-amber' : idx === 1 ? 'badge-blue' : 'badge-accent';
        return (
          '<div class="podium-item' + rankCls + '">' +
          '<span class="badge ' + badgeCls + '" style="width:fit-content">Hạng ' + (idx + 1) + '</span>' +
          '<strong style="font-size:15px">' + esc(r.staff.name) + '</strong>' +
          '<span class="mono" style="font-size:18px;font-weight:600">' + r.kpi.totalSold + '/' + r.kpi.totalTarget + ' SP</span>' +
          '<span class="muted" style="font-size:12px">' + r.kpi.progressPct + '% · ' + r.kpi.completedDishes + '/' + r.kpi.totalDishes + ' món đạt · ' + utils.formatVnd(r.kpi.revenue) + '</span>' +
          '</div>'
        );
      })
      .join('');

    var rowsHtml = kpiList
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

    return (
      '<div class="card card-pad zone-card zone-coral">' +
      '<div class="row-between" style="margin-bottom:14px;flex-wrap:wrap;gap:10px">' +
      '<div>' +
      '<strong class="zone-title">Xếp hạng KPI tất cả thành viên</strong>' +
      '<div class="muted" style="font-size:12px">' + kpiList.length + ' thành viên · ' + doneMembers + '/' + kpiList.length + ' đạt KPI · ' + esc(modeLabel) + '</div>' +
      '</div>' +
      '<div class="row-gap" style="flex-wrap:wrap">' +
      '<button type="button" class="chip chip-sm ' + (kpiOrderMode === 'active' ? 'active' : '') + '" data-lb-kpi-mode="active">Mọi đơn bán</button>' +
      '<button type="button" class="chip chip-sm ' + (kpiOrderMode === 'completed' ? 'active' : '') + '" data-lb-kpi-mode="completed">Chỉ đơn hoàn thành</button>' +
      '</div>' +
      '</div>' +
      (top3.length ? '<div class="podium">' + podiumHtml + '</div>' : '<p class="muted">Chưa có dữ liệu</p>') +
      '<div class="table-wrap" style="margin-top:14px"><table>' +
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
      '<tbody>' + (rowsHtml || '<tr><td colspan="8" class="muted" style="text-align:center">Chưa có thành viên đang hoạt động</td></tr>') + '</tbody>' +
      '</table></div>' +
      '</div>'
    );
  }

  function render() {
    var state = window.AppStore.getState();
    var utils = window.AppUtils;

    var shipMap = {};
    var shiftMap = {};

    state.staff.forEach(function (s) {
      if (!s.active) return;
      shipMap[s.id] = { name: s.name, value: 0, count: 0 };
      shiftMap[s.id] = { name: s.name, value: 0 };
    });

    state.orders.forEach(function (o) {
      if (o.status !== 'completed') return;
      if (o.orderType === 'ship' && o.shipperId && shipMap[o.shipperId]) {
        shipMap[o.shipperId].value += Number(o.shipFee) || 0;
        shipMap[o.shipperId].count += 1;
      }
    });

    Object.keys(state.schedule || {}).forEach(function (date) {
      var dayObj = state.schedule[date] || {};
      Object.keys(dayObj).forEach(function (shId) {
        var slot = dayObj[shId] || {};
        ['truong_ca', 'truc_don', 'shipper'].forEach(function (roleKey) {
          (slot[roleKey] || []).forEach(function (uid) {
            if (shiftMap[uid]) shiftMap[uid].value += 1;
          });
        });
      });
    });

    var shipList = Object.keys(shipMap)
      .map(function (k) {
        return { name: shipMap[k].name, value: shipMap[k].value, meta: shipMap[k].count + ' đơn giao' };
      })
      .sort(function (a, b) { return b.value - a.value; });

    var shiftList = Object.keys(shiftMap)
      .map(function (k) {
        return { name: shiftMap[k].name, value: shiftMap[k].value, meta: shiftMap[k].value + ' ca phân công' };
      })
      .sort(function (a, b) { return b.value - a.value; });

    return (
      renderKpiBoard(state) +
      renderBoard('Doanh thu Shipper', 'Tổng phí ship từ các đơn giao thành công', shipList, utils.formatVnd, 'zone-teal') +
      renderBoard('Chăm chỉ nhất', 'Tổng số ca trực được phân công (Trưởng ca, Trực đơn, Shipper)', shiftList, function (v) { return v + ' ca'; }, 'zone-blue')
    );
  }

  function bind(root) {
    if (!root) return;
    root.querySelectorAll('[data-lb-kpi-mode]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        kpiOrderMode = btn.getAttribute('data-lb-kpi-mode') || 'active';
        window.AppMain.render();
      });
    });
  }

  return { render: render, bind: bind };
})();
