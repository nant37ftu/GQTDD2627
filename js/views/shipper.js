// Màn Shipper: app riêng toàn màn hình trên điện thoại (header tối, thẻ đơn lớn, dock chốt đơn).
// app.js gọi render() lấy HTML rồi bind(root) sau khi gắn vào DOM. Trạng thái giao diện giữ trong biến module.
window.AppViews = window.AppViews || {};
window.AppViews.Shipper = (function () {
  var ACTIVE = ['scheduled', 'waiting_shipper', 'picked_up', 'delivering'];
  var REASONS = ['Khách không nghe máy', 'Sai địa chỉ', 'Khách huỷ', 'Khác'];
  var PHONE_SVG =
    '<span class="icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2Z"/></svg></span>';

  var tab = 'active'; // active | history | earn
  var focusId = '';
  var sheet = ''; // '' | menu | return
  var returnReason = '';
  var undo = null; // { id, prevStatus, prevPaid, label, until }
  var notice = null; // { id, until }
  var knownIds = null;
  var knownUser = '';
  var tickTimer = 0;

  function rerender() {
    if (window.AppMain) window.AppMain.render();
  }

  function at(dateIso, hhmm) {
    var d = String(dateIso || '').split('-').map(Number);
    var t = String(hhmm || '00:00').split(':').map(Number);
    if (d.length !== 3 || !d[0]) return null;
    return new Date(d[0], d[1] - 1, d[2], t[0] || 0, t[1] || 0).getTime();
  }

  function schedTs(o) {
    return o.scheduledTime ? at(o.scheduledDate || o.date, o.scheduledTime) : null;
  }

  function createdTs(o) {
    return at(o.date, o.time) || 0;
  }

  // Hẹn giờ trước (sớm nhất lên đầu), rồi đơn cũ nhất.
  function byUrgency(a, b) {
    var sa = schedTs(a);
    var sb = schedTs(b);
    if (sa !== null && sb !== null) return sa - sb;
    if (sa !== null) return -1;
    if (sb !== null) return 1;
    return createdTs(a) - createdTs(b) || (a.num || 0) - (b.num || 0);
  }

  function minutesFromNow(ts) {
    return Math.round((ts - Date.now()) / 60000);
  }

  function telHref(phone) {
    var digits = String(phone || '').replace(/\D/g, '');
    return digits ? 'tel:' + (/^\s*\+/.test(phone) ? '+' : '') + digits : '';
  }

  function mapsHref(address) {
    return 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(address);
  }

  function headMeta(o) {
    if (o.status === 'scheduled') return { tone: 'violet', title: 'Đơn hẹn giờ', sub: 'Lấy hàng trước giờ hẹn' };
    if (o.status === 'picked_up') return { tone: 'amber', title: 'Đang trên đường giao', sub: 'Đã lấy hàng' };
    if (o.status === 'waiting_shipper') return { tone: 'accent', title: 'Chờ phân công', sub: 'Đơn tạo lúc ' + o.time };
    return { tone: 'blue', title: 'Đến quầy lấy hàng', sub: 'Đơn tạo lúc ' + o.time };
  }

  // Đơn mới được giao cho mình trong lúc đang mở app → banner trong luồng 5 giây.
  function trackNew(userId, active) {
    if (knownUser !== userId) {
      knownUser = userId;
      knownIds = null;
      focusId = '';
    }
    var ids = active.map(function (o) { return o.id; });
    if (knownIds) {
      var fresh = ids.filter(function (id) { return knownIds.indexOf(id) === -1; });
      if (fresh.length) {
        notice = { id: fresh[fresh.length - 1], until: Date.now() + 5000 };
        setTimeout(rerender, 5100);
      }
    }
    knownIds = ids;
  }

  function dishThumb(name) {
    var meta = window.AppIcons.productIconMeta({ name: name });
    return meta.img
      ? '<img class="sh-thumb" src="' + window.AppUtils.esc(meta.img) + '" alt="" loading="lazy" decoding="async" />'
      : '<span class="sh-thumb">' + window.AppIcons.icon(meta.icon) + '</span>';
  }

  function renderFocus(o) {
    var utils = window.AppUtils;
    var esc = utils.esc;
    var ic = window.AppIcons.icon;
    var total = utils.calcOrderTotal(o);
    var head = headMeta(o);
    var tel = telHref(o.customerPhone);

    var due = '';
    var sts = schedTs(o);
    if (sts !== null) {
      var left = minutesFromNow(sts);
      var dueCls = left < 0 ? 'is-late' : left <= 30 ? 'is-soon' : '';
      var dueText = left < 0 ? 'trễ ' + -left + ' phút' : 'còn ' + left + ' phút';
      due =
        '<div class="sh-due ' + dueCls + '">' +
        '<span class="sh-due-l">' + ic('clock') + 'Hẹn giao</span>' +
        '<span class="sh-due-v num">' + esc(!o.scheduledDate || o.scheduledDate === utils.todayIso() ? o.scheduledTime : utils.formatScheduledLabel(o.scheduledDate, o.scheduledTime)) + ' · ' + dueText + '</span>' +
        '</div>';
    }

    var combos = o.appliedCombos && o.appliedCombos.length ? o.appliedCombos : utils.calcOrderCombos(o).combos;
    var items = (o.items || [])
      .map(function (it) {
        return (
          '<li class="sh-item">' + dishThumb(it.name) +
          '<span class="sh-item-n">' + esc(it.name) + (it.note ? '<small>' + esc(it.note) + '</small>' : '') + '</span>' +
          '<span class="sh-item-q num">×' + Number(it.qty || 0) + '</span></li>'
        );
      })
      .join('');

    return (
      '<article class="card sh-focus">' +
      '<div class="sh-fhead tone-' + head.tone + '">' +
      '<span class="sh-fdot" aria-hidden="true"></span>' +
      '<div class="sh-fh-t"><b>' + esc(head.title) + '</b><span>' + esc(head.sub) + '</span></div>' +
      '<span class="ticket">' + esc(o.id) + '</span>' +
      '</div>' +
      '<div class="sh-fbody">' +
      '<div class="sh-cus">' +
      '<div class="sh-cus-t"><div class="sh-cn">' + esc(o.customerName || 'Khách') + '</div>' +
      (o.customerPhone ? '<div class="sh-cp num">' + esc(o.customerPhone) + '</div>' : '<div class="sh-cp">Không có số điện thoại</div>') +
      '</div>' +
      (window.AppChat ? '<button type="button" class="sh-call sh-msg chat-topbar-btn" data-chat-open="order:' + esc(o.id) + '" aria-label="Nhắn về đơn ' + esc(o.id) + '">' + window.AppChat.icon + '<span class="count-badge" data-chat-badge="order:' + esc(o.id) + '" hidden></span></button>' : '') +
      (tel ? '<a class="sh-call" href="' + tel + '" aria-label="Gọi ' + esc(o.customerName || 'khách') + '">' + PHONE_SVG + '</a>' : '') +
      '</div>' +
      due +
      '<div class="sh-route">' +
      '<div class="sh-stop is-drop"><span class="sh-dot"></span><div><span class="sh-sl">Giao đến</span><b>' + esc(o.address || 'Chưa có địa chỉ') + '</b></div></div>' +
      '</div>' +
      (o.address
        ? '<a class="btn btn-secondary btn-block sh-maps" href="' + esc(mapsHref(o.address)) + '" target="_blank" rel="noopener">' + ic('send') + 'Mở Google Maps</a>'
        : '') +
      '<ul class="sh-items">' + items + '</ul>' +
      (combos.length
        ? '<div class="sh-combos">' + combos.map(function (c) { return '<span class="badge badge-green">' + c.qty + '× ' + esc(c.name) + '</span>'; }).join('') + '</div>'
        : '') +
      '<div class="sh-money">' +
      '<div><span>Khách trả</span><b class="num">' + utils.formatVnd(total) + '</b></div>' +
      '<div class="is-fee"><span>Phí ship của bạn</span><b class="num">' + utils.formatVnd(o.shipFee) + '</b></div>' +
      '</div>' +
      (o.isPaid
        ? '<div class="sh-paid">' + ic('check') + 'Đã thanh toán</div>'
        : '<button type="button" class="btn btn-secondary btn-block sh-qr" data-act="qr" data-id="' + esc(o.id) + '">' + ic('qr') + 'Hiện QR thu tiền · ' + utils.formatVnd(total) + '</button>') +
      (o.note ? '<div class="sh-note"><b>Ghi chú</b>' + esc(o.note) + '</div>' : '') +
      '</div>' +
      '</article>'
    );
  }

  function renderNext(list) {
    if (!list.length) return '';
    var utils = window.AppUtils;
    var esc = utils.esc;
    return (
      '<section class="card sh-next">' +
      '<div class="sh-nh">Đơn tiếp theo <span>' + list.length + '</span></div>' +
      list
        .map(function (o) {
          var sts = schedTs(o);
          var waited = Math.max(0, -minutesFromNow(createdTs(o)));
          var meta = sts !== null ? 'hẹn ' + o.scheduledTime : waited ? 'chờ ' + waited + ' phút' : 'vừa tạo';
          var tone = sts !== null ? (minutesFromNow(sts) <= 30 ? 'var(--red)' : 'var(--violet)') : 'var(--blue)';
          return (
            '<button type="button" class="sh-nrow stripe" style="--s:' + tone + '" data-focus="' + esc(o.id) + '">' +
            '<span class="sh-nm"><span class="sh-n1"><span class="ticket">' + esc(o.id) + '</span>' + esc(o.customerName || 'Khách') + '</span>' +
            '<span class="sh-n2">' + esc(o.address || 'Chưa có địa chỉ') + '</span></span>' +
            '<span class="sh-ne num">' + utils.formatVnd(utils.calcOrderTotal(o)) + '<span>' + esc(meta) + '</span></span>' +
            '</button>'
          );
        })
        .join('') +
      '</section>'
    );
  }

  function renderActive(active) {
    var esc = window.AppUtils.esc;
    var ic = window.AppIcons.icon;
    var html = '';
    if (notice && Date.now() < notice.until) {
      var no = active.find(function (o) { return o.id === notice.id; });
      if (no) {
        html +=
          '<div class="sh-notice" role="status"><span class="sh-notice-i">' + ic('bell') + '</span>' +
          '<div><b>Bạn vừa được giao ' + esc(no.id) + '</b><span>' + esc((no.customerName || 'Khách') + ' · ' + (no.address || 'Chưa có địa chỉ')) + '</span></div></div>';
      }
    }
    if (!active.length) {
      return (
        html +
        '<div class="sh-empty">' +
        '<span class="sh-empty-i">' + ic('truck') + '</span>' +
        '<b>Chưa có đơn nào được giao cho bạn</b>' +
        '<span>Khi Trực đơn phân đơn, đơn sẽ hiện ở đây và máy sẽ kêu nếu bật âm thanh.</span>' +
        '</div>'
      );
    }
    var focus = active.find(function (o) { return o.id === focusId; }) || active[0];
    return html + renderFocus(focus) + renderNext(active.filter(function (o) { return o !== focus; }));
  }

  function timelineItem(o, kind) {
    var utils = window.AppUtils;
    var esc = utils.esc;
    var ic = window.AppIcons.icon;
    var cfg = {
      next: { icon: 'truck', label: 'Tiếp theo' },
      paid: { icon: 'check', label: 'Đã giao · đã thu' },
      unpaid: { icon: 'clock', label: 'Đã giao · chưa thu' },
      ret: { icon: 'refresh', label: 'Hoàn hàng' }
    }[kind];
    var end =
      kind === 'ret'
        ? '<span class="sh-tl-fee is-muted num">0đ</span>'
        : '<span class="sh-tl-fee num">+' + utils.formatVnd(o.shipFee) + '</span>';
    if (kind === 'unpaid') end += '<button type="button" class="btn btn-sm btn-green" data-act="collect" data-id="' + esc(o.id) + '">Đã thu</button>';
    return (
      '<li class="sh-tl-i is-' + kind + '">' +
      '<span class="sh-tl-dot">' + ic(cfg.icon) + '</span>' +
      '<div class="sh-tl-c">' +
      '<div class="sh-tl-t"><span class="num">' + esc(o.time) + '</span><span class="sh-tl-tag">' + cfg.label + '</span></div>' +
      '<div class="sh-tl-h"><span class="ticket">' + esc(o.id) + '</span>' + esc(o.customerName || 'Khách') + '</div>' +
      '<div class="sh-tl-s">' + esc(o.address || '') + '</div>' +
      '</div>' +
      '<div class="sh-tl-e">' + end + '</div>' +
      '</li>'
    );
  }

  function renderHistory(active, doneToday) {
    var list = doneToday.slice().sort(function (a, b) { return (b.num || 0) - (a.num || 0) || createdTs(b) - createdTs(a); });
    if (!list.length && !active.length) {
      return '<div class="sh-empty"><b>Chưa có đơn nào hôm nay</b><span>Đơn đã giao hoặc hoàn trong ngày sẽ hiện ở đây.</span></div>';
    }
    var focus = active.find(function (o) { return o.id === focusId; }) || active[0];
    return (
      '<section class="card sh-hist">' +
      '<ol class="sh-tl">' +
      (focus ? timelineItem(focus, 'next') : '') +
      list
        .map(function (o) {
          return timelineItem(o, o.status === 'returned' ? 'ret' : o.isPaid ? 'paid' : 'unpaid');
        })
        .join('') +
      '</ol>' +
      '<p class="sh-foot">Giờ hiển thị là giờ tạo đơn.</p>' +
      '</section>'
    );
  }

  function renderEarn(completed, fee) {
    var utils = window.AppUtils;
    var esc = utils.esc;
    return (
      '<section class="card sh-earn-card">' +
      '<div class="sh-ec-l">Phí ship hôm nay</div>' +
      '<div class="sh-ec-v num">' + utils.formatVnd(fee) + '</div>' +
      '<div class="sh-ec-s">' + completed.length + ' đơn đã giao</div>' +
      '</section>' +
      (completed.length
        ? '<section class="card sh-earn-list">' +
          completed
            .map(function (o) {
              return (
                '<div class="sh-er"><span class="ticket">' + esc(o.id) + '</span>' +
                '<span class="sh-er-n">' + esc(o.customerName || 'Khách') + '<small class="num">' + esc(o.time) + '</small></span>' +
                '<b class="num">+' + utils.formatVnd(o.shipFee) + '</b></div>'
              );
            })
            .join('') +
          '</section>'
        : '<div class="sh-empty"><span>Giao xong đơn đầu tiên để bắt đầu tính phí ship.</span></div>')
    );
  }

  function renderSheet(user, focus) {
    var esc = window.AppUtils.esc;
    var ic = window.AppIcons.icon;
    if (sheet === 'menu') {
      var push = window.AppPush;
      return (
        '<div class="modal-backdrop sh-backdrop" data-act="close">' +
        '<div class="modal-card sh-sheet" role="dialog" aria-modal="true" aria-label="Menu">' +
        '<div class="modal-head"><h2 class="modal-title">' + esc(user.name) + '</h2>' +
        '<button type="button" class="icon-btn" data-act="close" aria-label="Đóng">' + ic('x') + '</button></div>' +
        '<div class="sh-menu">' +
        (push ? '<button type="button" class="sh-mi" data-act="push">' + ic('bell') + '<span>' + esc(push.label() || 'Bật thông báo') + '</span></button>' : '') +
        '<button type="button" class="sh-mi" data-act="leaderboard">' + ic('trophy') + '<span>Bảng xếp hạng</span></button>' +
        '<button type="button" class="sh-mi" data-act="kpi">' + ic('chart') + '<span>KPI của tôi</span></button>' +
        '<button type="button" class="sh-mi is-red" data-act="logout">' + ic('logout') + '<span>Đăng xuất</span></button>' +
        '</div></div></div>'
      );
    }
    if (sheet === 'return' && focus) {
      return (
        '<div class="modal-backdrop sh-backdrop" data-act="close">' +
        '<div class="modal-card sh-sheet" role="dialog" aria-modal="true" aria-label="Hoàn hàng">' +
        '<div class="modal-head"><h2 class="modal-title">Hoàn đơn ' + esc(focus.id) + '</h2>' +
        '<button type="button" class="icon-btn" data-act="close" aria-label="Đóng">' + ic('x') + '</button></div>' +
        '<p class="sh-sheet-p">Lý do hoàn hàng</p>' +
        '<div class="sh-reasons">' +
        REASONS.map(function (r) {
          return '<button type="button" class="chip' + (returnReason === r ? ' active' : '') + '" data-reason="' + esc(r) + '" aria-pressed="' + (returnReason === r) + '">' + esc(r) + '</button>';
        }).join('') +
        '</div>' +
        '<button type="button" class="btn btn-red btn-lg btn-block" data-act="return-confirm" data-id="' + esc(focus.id) + '"' + (returnReason ? '' : ' disabled') + '>Xác nhận hoàn hàng</button>' +
        '</div></div>'
      );
    }
    return '';
  }

  function render() {
    var store = window.AppStore;
    var utils = window.AppUtils;
    var esc = utils.esc;
    var ic = window.AppIcons.icon;
    var state = store.getState();
    var session = store.getSession();
    var user = store.getCurrentUser();
    if (!user) return '';
    var today = utils.todayIso();
    var shift = store.getActiveShift();

    var mine = state.orders.filter(function (o) { return o.orderType === 'ship' && o.shipperId === user.id; });
    var active = mine.filter(function (o) { return ACTIVE.indexOf(o.status) !== -1; }).sort(byUrgency);
    var doneToday = mine.filter(function (o) { return o.date === today && (o.status === 'completed' || o.status === 'returned'); });
    var completed = doneToday.filter(function (o) { return o.status === 'completed'; });
    var fee = completed.reduce(function (s, o) { return s + (Number(o.shipFee) || 0); }, 0);
    trackNew(user.id, active);

    if (focusId && !active.some(function (o) { return o.id === focusId; })) focusId = '';
    var focus = active.find(function (o) { return o.id === focusId; }) || active[0] || null;
    if (sheet === 'return' && (!focus || focus.id !== focusId)) sheet = ''; // đơn vừa rời tay thì đóng sheet hoàn
    if (undo && Date.now() >= undo.until) undo = null;

    var sync = store.getSyncStatus();
    var online = sync.status === 'synced';
    var syncLabel = online ? 'Online' : sync.status === 'error' ? 'Mất kết nối' : 'Đang nối';

    var body = tab === 'history' ? renderHistory(active, doneToday) : tab === 'earn' ? renderEarn(completed, fee) : renderActive(active);

    var dock = '';
    if (tab === 'active' && (focus || undo)) {
      var total = focus ? utils.calcOrderTotal(focus) : 0;
      dock =
        '<div class="sh-dock">' +
        (undo
          ? '<div class="sh-undo" role="status"><span>' + esc(undo.label) + '</span><button type="button" data-act="undo">Hoàn tác</button></div>'
          : '') +
        (focus
          ? '<button type="button" class="btn btn-green btn-lg btn-block sh-done" data-act="paid" data-id="' + esc(focus.id) + '">' + ic('check') +
            (focus.isPaid ? 'Đã giao · khách đã trả' : 'Đã giao · đã thu ' + utils.formatVnd(total)) + '</button>' +
            '<div class="sh-row2' + (focus.isPaid ? ' is-single' : '') + '">' +
            (focus.isPaid ? '' : '<button type="button" class="btn btn-secondary" data-act="unpaid" data-id="' + esc(focus.id) + '">Giao rồi, chưa thu</button>') +
            '<button type="button" class="btn btn-secondary sh-ret" data-act="return" data-id="' + esc(focus.id) + '">' + ic('refresh') + 'Hoàn hàng</button>' +
            '</div>'
          : '') +
        '</div>';
    }

    function tabBtn(id, label, count) {
      return (
        '<button type="button" role="tab" class="sh-tab' + (tab === id ? ' is-on' : '') + '" aria-selected="' + (tab === id) + '" data-tab="' + id + '">' +
        label + (count ? '<span class="sh-tab-c num">' + count + '</span>' : '') + '</button>'
      );
    }

    return (
      '<div class="sh-app' + (store.isAdminView() ? ' is-preview' : '') + '">' +
      '<header class="sh-top">' +
      '<div class="sh-bar">' +
      '<div class="sh-title">' + ic('truck') + 'Shipper <small>· ' + esc(shift ? shift.name : 'Ngoài ca') + '</small></div>' +
      '<span class="sh-online' + (online ? '' : ' is-off') + '"><span class="sh-online-dot"></span>' + syncLabel + '</span>' +
      (window.AppChat ? '<button type="button" class="sh-ib chat-topbar-btn" data-chat-open="" aria-label="Tin nhắn">' + window.AppChat.icon + '<span class="count-badge" data-chat-badge="total" hidden></span></button>' : '') +
      '<button type="button" class="sh-ib' + (session.soundOn ? ' is-on' : '') + '" data-act="sound" aria-pressed="' + Boolean(session.soundOn) + '" aria-label="' + (session.soundOn ? 'Tắt âm thanh' : 'Bật âm thanh') + '">' +
      ic(session.soundOn ? 'volume' : 'volumeMute') + '</button>' +
      '<button type="button" class="sh-ib" data-act="menu" aria-label="Menu">' + ic('menu') + '</button>' +
      '</div>' +
      // Một dòng tóm tắt; chi tiết nằm ở tab Thu nhập.
      '<div class="sh-earn">Hôm nay <b class="sh-earn-v num">' + utils.formatVnd(fee) + '</b>' +
      ' · <span class="num">' + completed.length + '</span> đã giao · <span class="num">' + active.length + '</span> đang giao</div>' +
      '</header>' +
      '<nav class="sh-tabs" role="tablist">' +
      tabBtn('active', 'Đang giao', active.length) + tabBtn('history', 'Lịch sử', 0) + tabBtn('earn', 'Thu nhập', 0) +
      '</nav>' +
      '<main class="sh-body">' + body + '</main>' +
      dock +
      renderSheet(user, focus) +
      '</div>'
    );
  }

  function findOrder(id) {
    return window.AppStore.getState().orders.find(function (o) { return o.id === id; });
  }

  function finish(id, isPaid, label) {
    var o = findOrder(id);
    if (!o) return;
    undo = { id: id, prevStatus: o.status, prevPaid: Boolean(o.isPaid), label: label + ' ' + id, until: Date.now() + 8000 };
    focusId = '';
    window.scrollTo(0, 0);
    window.AppStore.updateOrderStatus(id, 'completed', { isPaid: isPaid });
    setTimeout(rerender, 5100);
  }

  function onClick(e) {
    var store = window.AppStore;
    var t = e.target.closest('[data-act],[data-tab],[data-focus],[data-reason]');
    if (!t) return;
    var act = t.getAttribute('data-act');
    // Bấm vào nền mờ (không phải thẻ) mới đóng sheet.
    if (act === 'close' && t.classList.contains('sh-backdrop') && e.target !== t) return;

    if (t.hasAttribute('data-tab')) {
      tab = t.getAttribute('data-tab');
      window.scrollTo(0, 0);
    } else if (t.hasAttribute('data-focus')) {
      focusId = t.getAttribute('data-focus');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else if (t.hasAttribute('data-reason')) {
      returnReason = t.getAttribute('data-reason');
    } else if (act === 'close') {
      sheet = '';
    } else if (act === 'menu') {
      sheet = 'menu';
    } else if (act === 'sound') {
      store.toggleSound();
      return;
    } else if (act === 'push') {
      sheet = '';
      window.AppPush.toggle();
    } else if (act === 'leaderboard' || act === 'kpi') {
      sheet = '';
      store.setTab(act === 'kpi' ? 'staff_kpi' : 'leaderboard');
      return;
    } else if (act === 'logout') {
      sheet = '';
      store.logout();
      return;
    } else if (act === 'qr') {
      var qo = findOrder(t.getAttribute('data-id'));
      if (qo) {
        window.AppMain.openQrModal({ title: 'Thu tiền · ' + qo.id, amount: window.AppUtils.calcOrderTotal(qo), addInfo: qo.id + ' ' + qo.customerName });
      }
      return;
    } else if (act === 'paid') {
      finish(t.getAttribute('data-id'), true, 'Đã giao');
      return;
    } else if (act === 'unpaid') {
      finish(t.getAttribute('data-id'), false, 'Đã giao, chưa thu');
      return;
    } else if (act === 'collect') {
      store.updateOrderStatus(t.getAttribute('data-id'), 'completed', { isPaid: true });
      window.AppMain.toast('Đã thu tiền đơn ' + t.getAttribute('data-id'));
      return;
    } else if (act === 'undo') {
      if (undo) {
        var u = undo;
        undo = null;
        focusId = u.id;
        if (knownIds) knownIds.push(u.id); // đơn quay lại do hoàn tác, không phải đơn mới
        store.updateOrderStatus(u.id, u.prevStatus, { isPaid: u.prevPaid });
        window.AppMain.toast('Đã hoàn tác ' + u.id);
      }
      return;
    } else if (act === 'return') {
      focusId = t.getAttribute('data-id');
      sheet = 'return';
      returnReason = '';
    } else if (act === 'return-confirm') {
      var ro = findOrder(t.getAttribute('data-id'));
      if (!ro || !returnReason) return;
      sheet = '';
      store.updateOrderStatus(ro.id, 'returned');
      // Lý do hoàn ghi nối vào ghi chú đơn để Trưởng ca/Admin thấy.
      store.updateOrderDetails(ro.id, { note: (ro.note ? ro.note + ' · ' : '') + 'Hoàn: ' + returnReason });
      window.AppMain.toast('Đã hoàn đơn ' + ro.id + ' · ' + returnReason);
      return;
    } else {
      return;
    }
    rerender();
  }

  function bind(root) {
    // .sh-app được tạo mới mỗi lần vẽ nên gắn listener ở đây không bị nhân đôi.
    var app = root.querySelector('.sh-app');
    if (app) app.addEventListener('click', onClick);
    // shortcut: cập nhật "còn n phút" mỗi 30 giây; app.js bỏ qua nếu HTML không đổi nên rẻ.
    if (!tickTimer) {
      tickTimer = setInterval(function () {
        if (document.querySelector('.sh-app')) rerender();
      }, 30000);
    }
  }

  return { render: render, bind: bind };
})();
