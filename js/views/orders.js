window.AppViews = window.AppViews || {};

window.AppViews.Orders = (function () {
  function emptyDraft(userId) {
    return {
      customerName: '',
      customerPhone: '',
      createdBy: '',
      kpiStaffId: userId || '',
      orderType: 'ship',
      address: '',
      shipFee: 0,
      shipperId: '',
      scheduledDate: '',
      scheduledTime: '',
      discountType: 'amount',
      discountValue: 0,
      isPaid: false,
      note: '',
      items: []
    };
  }

  var draft = emptyDraft('');

  var lastUserId = null;
  var catalogSearch = '';
  var activeCategory = 'all';
  var queueTab = 'active';
  var queueFilter = 'all';
  var queueSearch = '';
  var editingOrderId = null;
  var detailOrderId = null;
  var submitting = false;
  var schedOpen = false; // đã bấm "Hẹn giờ…" nhưng chưa chọn giờ
  var sheetOpen = false; // giỏ hàng dạng khay trượt trên điện thoại
  var mobilePane = null; // 'new' | 'queue'; null = theo vai
  var custOpen = false; // khối khách trên điện thoại: thu gọn thành 1 dòng tóm tắt
  var comboOpen = false;
  var modalKey = '';
  var modalOpenedAt = 0;
  var scrollMem = {};

  var ACTIVE_STATUSES = ['waiting_shipper', 'picked_up', 'delivering', 'counter_ready', 'pending_approval'];
  var STRIPE = {
    pending_approval: 's-red',
    waiting_shipper: 's-amber',
    picked_up: 's-blue',
    delivering: 's-blue',
    counter_ready: 's-green',
    scheduled: 's-violet'
  };

  function ensureDraftDefaults() {
    var user = window.AppStore.getCurrentUser();
    var shiftInfo = window.AppStore.getActiveShiftStaff();

    if (user && user.id !== lastUserId) {
      lastUserId = user.id;
      draft.createdBy = '';
      draft.kpiStaffId = user.id;
      mobilePane = null;
    }

    var creatorValid = shiftInfo.entries.some(function (e) {
      return e.staff.id === draft.createdBy;
    });
    if (!creatorValid) {
      var userInShift = user && shiftInfo.entries.some(function (e) {
        return e.staff.id === user.id;
      });
      if (userInShift) {
        draft.createdBy = user.id;
      } else if (shiftInfo.entries.length) {
        draft.createdBy = shiftInfo.entries[0].staff.id;
      } else {
        draft.createdBy = user ? user.id : '';
      }
    }

    if (!draft.kpiStaffId && user) {
      draft.kpiStaffId = user.id;
    }
  }

  function findProduct(id) {
    return window.AppStore.getState().products.find(function (p) {
      return p.id === id;
    });
  }

  function findOrder(id) {
    return window.AppStore.getState().orders.find(function (o) {
      return o.id === id;
    });
  }

  function staffName(id, short) {
    if (!id) return '';
    var s = window.AppStore.getState().staff.find(function (x) {
      return x.id === id;
    });
    if (!s) return '';
    return short ? window.AppUtils.shortName(s.name) : s.name;
  }

  function addItem(productId) {
    var prod = findProduct(productId);
    if (!prod || prod.stock <= 0) return;

    var existing = draft.items.find(function (it) {
      return it.productId === productId;
    });
    if (existing) {
      if (existing.qty >= prod.stock) {
        window.AppMain.toast('Chỉ còn ' + prod.stock + ' ' + prod.name);
        return;
      }
      existing.qty += 1;
    } else {
      draft.items.push({
        productId: prod.id,
        name: prod.name,
        price: prod.price,
        qty: 1,
        note: ''
      });
    }
    window.AppMain.render();
  }

  function changeItemQty(productId, delta) {
    var prod = findProduct(productId);
    var idx = draft.items.findIndex(function (it) {
      return it.productId === productId;
    });
    if (idx === -1) return;
    var nextQty = draft.items[idx].qty + delta;
    if (nextQty <= 0) {
      draft.items.splice(idx, 1);
      if (!draft.items.length) sheetOpen = false;
    } else {
      var maxStock = prod ? prod.stock : nextQty;
      if (delta > 0 && nextQty > maxStock) {
        window.AppMain.toast('Chỉ còn ' + maxStock + ' ' + draft.items[idx].name);
      }
      draft.items[idx].qty = Math.min(nextQty, maxStock);
    }
    window.AppMain.render();
  }

  function clearDraft() {
    var user = window.AppStore.getCurrentUser();
    draft = emptyDraft(user ? user.id : '');
    schedOpen = false;
    sheetOpen = false;
    custOpen = false;
    ensureDraftDefaults();
  }

  // Mọi ô cần sửa khi bấm "Tạo đơn" đều nằm trong khối khách → mở khối trước khi focus.
  function focusField(id) {
    sheetOpen = false;
    custOpen = true;
    window.AppMain.render();
    var el = document.getElementById(id);
    if (el) el.focus();
  }

  function submitOrder() {
    if (!draft.customerName.trim()) {
      window.AppMain.toast('Vui lòng nhập tên khách hàng');
      focusField('ord-cust');
      return;
    }
    if (!draft.items.length) {
      window.AppMain.toast('Vui lòng chọn ít nhất 1 món');
      return;
    }
    if (draft.orderType === 'ship' && !draft.address.trim()) {
      window.AppMain.toast('Vui lòng nhập địa chỉ giao hàng cho Shipper');
      focusField('ord-addr');
      return;
    }
    if (draft.scheduledDate && !draft.scheduledTime) {
      window.AppMain.toast('Đơn hẹn cần có giờ giao');
      focusField('ord-sched');
      return;
    }

    if (submitting) return;
    submitting = true;
    window.AppMain.render();
    // Chờ database cấp mã đơn; lỗi thì giữ nguyên giỏ hàng để bấm lại.
    window.AppStore.createOrder(draft)
      .then(function (created) {
        var sp = created.shipperId
          ? window.AppStore.getState().staff.find(function (s) { return s.id === created.shipperId; })
          : null;
        clearDraft();
        var msg =
          created.status === 'delivering' && sp
            ? 'Đã tạo ' + created.id + ' và phân công Shipper ' + sp.name
            : created.status === 'waiting_shipper'
              ? 'Đã tạo ' + created.id + ' (chờ phân công Shipper)'
              : created.status === 'scheduled'
                ? 'Đã lưu đơn đặt trước ' + created.id
                : 'Đã tạo đơn tại chỗ ' + created.id;
        window.AppMain.toast(msg);
      })
      .catch(function (err) {
        window.AppMain.toast('Chưa tạo được đơn (giỏ hàng vẫn giữ nguyên): ' + (err.message || err));
      })
      .then(function () {
        submitting = false;
        window.AppMain.render();
      });
  }

  // ── Nhãn & tính giờ ──────────────────────────────────────────────

  function schedShort(d, t) {
    var utils = window.AppUtils;
    var today = utils.todayIso();
    if (!d || d === today) return t || 'hôm nay';
    if (d === utils.addDaysIso(today, 1)) return (t ? t + ' ' : '') + 'ngày mai';
    return utils.formatScheduledLabel(d, t);
  }

  function ctaLabel() {
    if (draft.scheduledDate || draft.scheduledTime) {
      return 'Tạo đơn · hẹn ' + schedShort(draft.scheduledDate, draft.scheduledTime);
    }
    if (draft.orderType === 'pickup') return 'Tạo đơn tại quầy';
    if (draft.shipperId) return 'Tạo đơn · giao ' + staffName(draft.shipperId, true);
    return 'Tạo đơn';
  }

  function minutesSince(dateIso, time) {
    if (!dateIso || !time) return null;
    var t = new Date(dateIso + 'T' + time + ':00').getTime();
    if (isNaN(t)) return null;
    return Math.round((Date.now() - t) / 60000);
  }

  // Số phút tới giờ hẹn (âm = đã quá giờ); null nếu chưa có giờ.
  function minutesToSchedule(o) {
    if (!o.scheduledTime) return null;
    var m = minutesSince(o.scheduledDate || window.AppUtils.todayIso(), o.scheduledTime);
    return m === null ? null : -m;
  }

  function orderArea(o) {
    if (o.orderType !== 'ship') return 'Tại quầy';
    return o.address || 'Chưa ghi địa chỉ';
  }

  function orderStatusText(o) {
    var sp = staffName(o.shipperId, true);
    switch (o.status) {
      case 'waiting_shipper':
        return 'chờ phân shipper';
      case 'delivering':
        return sp ? sp + ' đang giao' : 'đang giao';
      case 'picked_up':
        return sp ? sp + ' đã lấy hàng' : 'đã lấy hàng';
      case 'counter_ready':
        return 'chờ khách nhận';
      case 'pending_approval':
        return 'khách đặt, chờ duyệt';
      case 'scheduled':
        return sp ? 'giao cho ' + sp : 'chưa phân shipper';
      default:
        return window.AppUtils.statusMeta(o.status).label.toLowerCase();
    }
  }

  function shipperOptions(selectedId, emptyLabel, withLoad) {
    var state = window.AppStore.getState();
    var esc = window.AppUtils.esc;
    var shippers = window.AppStore.getActiveShiftShippers();
    var html =
      '<option value="">' + esc(emptyLabel) + '</option>' +
      shippers
        .map(function (s) {
          var load = '';
          if (withLoad) {
            var n = state.orders.filter(function (ord) {
              return ord.shipperId === s.id && (ord.status === 'delivering' || ord.status === 'picked_up');
            }).length;
            load = ' (' + n + ' đang giao)';
          }
          return '<option value="' + esc(s.id) + '"' + (selectedId === s.id ? ' selected' : '') + '>' + esc(s.name) + load + '</option>';
        })
        .join('');
    if (selectedId && !shippers.some(function (s) { return s.id === selectedId; })) {
      var orig = state.staff.find(function (s) { return s.id === selectedId; });
      if (orig) html += '<option value="' + esc(orig.id) + '" selected>' + esc(orig.name) + '</option>';
    }
    return html;
  }

  function matchesCatalog(p) {
    if (activeCategory !== 'all' && p.categoryId !== activeCategory) return false;
    var q = window.AppUtils.normalizeVi(catalogSearch);
    return !q || window.AppUtils.normalizeVi(p.name).indexOf(q) !== -1;
  }

  function orderHay(o) {
    return window.AppUtils.normalizeVi(o.id + ' ' + o.customerName + ' ' + o.customerPhone + ' ' + o.address);
  }

  function matchesQueueSearch(hay) {
    var q = window.AppUtils.normalizeVi(queueSearch);
    return !q || hay.indexOf(q) !== -1;
  }

  // ── Khối khách hàng ──────────────────────────────────────────────

  // Dòng tóm tắt khi khối khách thu gọn (điện thoại).
  function custSummary() {
    var esc = window.AppUtils.esc;
    var isShip = draft.orderType === 'ship';
    var name = draft.customerName.trim();
    var parts = [name, isShip ? 'Giao tận nơi' : 'Lấy tại quầy'];
    if (isShip) {
      var zone = window.AppStore.getState().shipZones.find(function (z) {
        return Number(z.fee) === Number(draft.shipFee);
      });
      parts.push(draft.address.trim(), zone ? zone.label : '');
      parts.push(draft.scheduledDate || draft.scheduledTime ? 'Hẹn ' + schedShort(draft.scheduledDate, draft.scheduledTime) : 'Giao ngay');
    }
    var text = esc(parts.filter(Boolean).join(' · '));
    return name ? text : '<span class="od-muted">Chưa nhập khách</span> · ' + text;
  }

  function renderCustomer() {
    var state = window.AppStore.getState();
    var utils = window.AppUtils;
    var esc = utils.esc;
    var ic = window.AppIcons.icon;
    var isShip = draft.orderType === 'ship';
    var hasSched = Boolean(draft.scheduledDate || draft.scheduledTime);
    var showSched = isShip && (schedOpen || hasSched);
    var today = utils.todayIso();
    var tomorrow = utils.addDaysIso(today, 1);

    var placeField = isShip
      ? '<div class="field od-f od-f-addr"><label class="field-label" for="ord-addr">Địa chỉ</label>' +
        '<div class="od-inp-icon">' + ic('mapPin') +
        '<input id="ord-addr" class="input" autocomplete="off" placeholder="Toà, phòng…" value="' + esc(draft.address) + '" /></div></div>'
      : '';

    var shipRows = '';
    if (isShip) {
      var zoneChips = state.shipZones
        .map(function (z) {
          var active = Number(draft.shipFee) === Number(z.fee);
          var feeText = Number(z.fee) === 0 ? 'miễn phí' : utils.formatVnd(z.fee);
          return (
            '<button type="button" class="chip' + (active ? ' active' : '') + '" data-ship-fee="' + z.fee + '" aria-pressed="' + active + '">' +
            esc(z.label) + ' · ' + feeText +
            '</button>'
          );
        })
        .join('');

      var schedChipLabel = hasSched ? 'Hẹn ' + schedShort(draft.scheduledDate, draft.scheduledTime) : 'Hẹn giờ…';

      shipRows =
        '<div class="od-chiprow chip-scroll" aria-label="Địa điểm nhanh">' +
        '<span class="od-chiprow-label">Đến nhanh</span>' +
        state.quickLocations
          .map(function (loc) {
            return '<button type="button" class="chip" data-quick-loc="' + esc(loc) + '">' + esc(loc) + '</button>';
          })
          .join('') +
        '</div>' +
        '<div class="od-zone-time">' +
        '<div class="od-chiprow chip-scroll">' +
        '<span class="od-chiprow-label">Khoảng cách</span>' +
        zoneChips +
        '</div>' +
        '<div class="od-chiprow od-timerow chip-scroll">' +
        '<span class="od-vsep" aria-hidden="true"></span>' +
        '<span class="od-chiprow-label">Thời gian</span>' +
        '<button type="button" class="chip od-chip-time' + (!showSched ? ' active' : '') + '" data-sched-mode="now">Giao ngay</button>' +
        '<button type="button" class="chip od-chip-time' + (showSched ? ' active' : '') + '" data-sched-mode="later">' + ic('clock') + '<span id="od-sched-chip-label">' + esc(schedChipLabel) + '</span></button>' +
        '</div>' +
        '</div>' +
        (showSched
          ? '<div class="od-sched">' +
            '<div class="od-sched-inputs">' +
            '<label class="field od-f"><span class="field-label">Ngày</span><input id="ord-sched-date" type="date" class="input" value="' + esc(draft.scheduledDate) + '" /></label>' +
            '<label class="field od-f"><span class="field-label">Giờ</span><input id="ord-sched" type="time" class="input" value="' + esc(draft.scheduledTime) + '" /></label>' +
            '</div>' +
            '<div class="od-sched-quick">' +
            '<button type="button" class="chip chip-sm' + (draft.scheduledDate === today ? ' active' : '') + '" data-quick-sched-date="0">Hôm nay</button>' +
            '<button type="button" class="chip chip-sm' + (draft.scheduledDate === tomorrow ? ' active' : '') + '" data-quick-sched-date="1">Ngày mai</button>' +
            '<button type="button" class="chip chip-sm" data-quick-sched="30">+30 phút</button>' +
            '<button type="button" class="chip chip-sm" data-quick-sched="60">+1 giờ</button>' +
            '<button type="button" class="chip chip-sm" data-quick-sched="120">+2 giờ</button>' +
            '</div>' +
            '</div>'
          : '');
    }

    return (
      '<section class="card od-cust' + (custOpen ? ' is-open' : '') + '" id="od-cust" aria-label="Khách & giao hàng">' +
      '<button type="button" class="od-cust-sum" id="od-cust-toggle" aria-expanded="' + custOpen + '" aria-controls="od-cust-body">' +
      '<span class="od-cust-sum-t">Khách &amp; giao hàng</span>' +
      '<span class="od-cust-sum-l" id="od-cust-line">' + custSummary() + '</span>' +
      ic('chevRight') +
      '</button>' +
      '<div class="od-cust-body" id="od-cust-body">' +
      '<div class="od-cust-row' + (isShip ? ' has-addr' : '') + '">' +
      '<div class="seg seg-sm od-type" role="group" aria-label="Loại đơn">' +
      '<button type="button" class="' + (isShip ? 'active' : '') + '" data-order-type="ship" aria-pressed="' + isShip + '">' + ic('truck') + 'Giao tận nơi</button>' +
      '<button type="button" class="' + (!isShip ? 'active' : '') + '" data-order-type="pickup" aria-pressed="' + !isShip + '">' + ic('store') + 'Lấy tại quầy</button>' +
      '</div>' +
      '<div class="field od-f"><label class="field-label" for="ord-cust">Tên khách</label><input id="ord-cust" class="input" autocomplete="off" placeholder="Tên khách hàng" value="' + esc(draft.customerName) + '" /></div>' +
      '<div class="field od-f"><label class="field-label" for="ord-phone">Số điện thoại</label><input id="ord-phone" class="input" type="tel" inputmode="tel" autocomplete="off" placeholder="09xx xxx xxx" value="' + esc(draft.customerPhone) + '" /></div>' +
      placeField +
      '</div>' +
      shipRows +
      '</div>' +
      '</section>'
    );
  }

  // ── Lưới món ─────────────────────────────────────────────────────

  function renderProducts() {
    var state = window.AppStore.getState();
    var utils = window.AppUtils;
    var esc = utils.esc;
    var ic = window.AppIcons.icon;
    var comboInfo = utils.calcOrderCombos(draft);
    var anyVisible = false;

    var catChips =
      '<button type="button" class="chip' + (activeCategory === 'all' ? ' active' : '') + '" data-cat="all">Tất cả</button>' +
      state.categories
        .map(function (c) {
          return '<button type="button" class="chip' + (activeCategory === c.id ? ' active' : '') + '" data-cat="' + esc(c.id) + '">' + esc(c.name) + '</button>';
        })
        .join('');

    var comboHints = utils.AUTO_COMBO_RULES
      .map(function (r) {
        var matched = comboInfo.combos.some(function (c) { return c.id === r.id; });
        return (
          '<span class="od-combo-hint' + (matched ? ' on' : '') + '" title="' + esc(r.desc) + '">' +
          (matched ? ic('check') : '') + esc(r.name) + ' <span class="od-muted">' + esc(r.desc) + ' · ' + utils.formatVnd(r.price) + '</span>' +
          '</span>'
        );
      })
      .join('');

    var flashHints = (utils.FLASH_SALE_HINTS || [])
      .map(function (h) {
        var matched = comboInfo.combos.some(function (c) {
          return h.ruleIds.indexOf(c.id) !== -1;
        });
        return (
          '<span class="od-combo-hint' + (matched ? ' on' : '') + '">' +
          (matched ? ic('check') : '') + 'Flash Sale ' + esc(h.name) + ' <span class="od-muted">' + esc(h.label) + '</span>' +
          '</span>'
        );
      })
      .join('');

    var cards = state.products
      .filter(function (p) {
        return p.visible;
      })
      .map(function (p) {
        var cat = state.categories.find(function (c) {
          return c.id === p.categoryId;
        });
        var inCart = draft.items.find(function (it) {
          return it.productId === p.id;
        });
        var out = p.stock <= 0;
        var meta = window.AppIcons.productIconMeta(p, cat);
        var show = matchesCatalog(p);
        if (show) anyVisible = true;
        var stockCls = out ? ' none' : p.stock <= 5 ? ' low' : '';

        var action;
        if (out) {
          action = '<button type="button" class="btn btn-soft od-add" disabled>Hết hàng</button>';
        } else if (inCart) {
          action =
            '<div class="od-step">' +
            '<button type="button" data-qty-minus="' + esc(p.id) + '" aria-label="Bớt 1 ' + esc(p.name) + '">' + ic('minus') + '</button>' +
            '<span>' + inCart.qty + '</span>' +
            '<button type="button" data-qty-plus="' + esc(p.id) + '" aria-label="Thêm 1 ' + esc(p.name) + '"' + (inCart.qty >= p.stock ? ' disabled' : '') + '>' + ic('plus') + '</button>' +
            '</div>';
        } else {
          action = '<button type="button" class="btn od-add" data-add-prod="' + esc(p.id) + '" aria-label="Thêm ' + esc(p.name) + '">' + ic('plus') + '<span class="od-add-t">Thêm</span></button>';
        }

        return (
          '<article class="card od-prod' + (inCart ? ' in' : '') + (out ? ' out' : '') + '" data-name="' + esc(utils.normalizeVi(p.name)) + '" data-cat="' + esc(p.categoryId) + '"' + (show ? '' : ' hidden') + '>' +
          '<div class="od-prod-img">' +
          (meta.img
            ? '<img src="' + esc(meta.img) + '" alt="" width="64" height="64" decoding="async" />'
            : ic(meta.icon, 'icon-lg')) +
          '</div>' +
          '<span class="od-stock' + stockCls + '">' + (out ? 'Hết hàng' : 'Còn ' + p.stock) + '</span>' +
          (inCart ? '<span class="od-prod-qty" aria-label="' + inCart.qty + ' trong giỏ">' + inCart.qty + '</span>' : '') +
          '<h3 class="od-prod-name">' + esc(p.name) + '</h3>' +
          '<div class="od-prod-price mono">' + utils.formatVnd(p.price) + '</div>' +
          action +
          '</article>'
        );
      })
      .join('');

    return (
      '<div class="od-prodbar">' +
      '<label class="od-search">' + ic('search') +
      '<input id="cat-search" class="input" type="search" autocomplete="off" placeholder="Tìm món" aria-label="Tìm món" value="' + esc(catalogSearch) + '" /></label>' +
      '<div class="od-cats chip-scroll" role="group" aria-label="Danh mục">' + catChips + '</div>' +
      '</div>' +
      '<details class="od-combo-hints" id="od-combos"' + (comboOpen ? ' open' : '') + '>' +
      '<summary>' + utils.AUTO_COMBO_RULES.length + ' combo &amp; ' + (utils.FLASH_SALE_HINTS || []).length + ' Flash Sale đang có' +
      (comboInfo.combos.length ? ' · <span class="od-green">đã áp ' + comboInfo.combos.length + '</span>' : '') +
      ' · <span class="od-combo-xem">' + (comboOpen ? 'ẩn' : 'xem') + '</span></summary>' +
      '<div class="od-combo-list">' + comboHints + flashHints + '</div>' +
      '</details>' +
      '<div class="od-prods" id="od-prods">' + cards + '</div>' +
      '<p class="od-empty" id="od-prods-empty"' + (anyVisible ? ' hidden' : '') + '>Không có món phù hợp</p>'
    );
  }

  // ── Đơn mới (giỏ) ────────────────────────────────────────────────

  function renderOrderPanel() {
    var state = window.AppStore.getState();
    var utils = window.AppUtils;
    var esc = utils.esc;
    var ic = window.AppIcons.icon;
    var isShip = draft.orderType === 'ship';

    var subtotal = utils.calcOrderSubtotal(draft);
    var comboInfo = utils.calcOrderCombos(draft);
    var total = utils.calcOrderTotal(draft);
    var totalQty = draft.items.reduce(function (s, it) {
      return s + it.qty;
    }, 0);

    var lines = draft.items.length
      ? draft.items
          .map(function (it) {
            var p = findProduct(it.productId);
            var cat = p ? state.categories.find(function (c) { return c.id === p.categoryId; }) : null;
            var meta = window.AppIcons.productIconMeta(p || { name: it.name }, cat);
            var atMax = p && it.qty >= p.stock;
            return (
              '<div class="od-line">' +
              '<div class="od-line-img">' + (meta.img ? '<img src="' + esc(meta.img) + '" alt="" width="36" height="36" decoding="async" />' : ic(meta.icon)) + '</div>' +
              '<div class="od-line-main">' +
              '<div class="od-line-name">' + esc(it.name) + '</div>' +
              '<div class="od-line-q mono">' + it.qty + ' × ' + utils.formatVnd(it.price) + '</div>' +
              '</div>' +
              '<div class="od-line-end">' +
              '<div class="od-line-total mono">' + utils.formatVnd(it.price * it.qty) + '</div>' +
              '<div class="od-step od-step-sm">' +
              '<button type="button" data-qty-minus="' + esc(it.productId) + '" aria-label="' + (it.qty === 1 ? 'Bỏ ' : 'Bớt 1 ') + esc(it.name) + '">' + ic(it.qty === 1 ? 'trash' : 'minus') + '</button>' +
              '<span>' + it.qty + '</span>' +
              '<button type="button" data-qty-plus="' + esc(it.productId) + '" aria-label="Thêm 1 ' + esc(it.name) + '"' + (atMax ? ' disabled' : '') + '>' + ic('plus') + '</button>' +
              '</div>' +
              '</div>' +
              '<input class="od-line-note" data-item-note="' + esc(it.productId) + '" placeholder="Ghi chú món" aria-label="Ghi chú cho ' + esc(it.name) + '" value="' + esc(it.note) + '" />' +
              '</div>'
            );
          })
          .join('')
      : '<p class="od-empty od-empty-cart">Chưa có món. Chọn món ở danh sách món.</p>';

    var combos = comboInfo.combos
      .map(function (c) {
        return '<div class="od-combo"><span>Đã áp ' + (c.qty > 1 ? c.qty + ' × ' : '') + esc(c.name) + '</span><span class="mono">−' + utils.formatVnd(c.savings) + '</span></div>';
      })
      .join('');

    var zone = state.shipZones.find(function (z) {
      return Number(z.fee) === Number(draft.shipFee);
    });

    var shiftInfo = window.AppStore.getActiveShiftStaff();
    var creatorOptions = shiftInfo.entries
      .map(function (e) {
        var tag = e.role === 'off' ? (e.staff.isAdmin ? 'Admin' : 'Ngoài ca') : utils.roleLabel(e.role);
        return '<option value="' + esc(e.staff.id) + '"' + (draft.createdBy === e.staff.id ? ' selected' : '') + '>' + esc(e.staff.name) + ' (' + esc(tag) + ')</option>';
      })
      .join('');
    var kpiOptions = state.staff
      .filter(function (s) {
        return s.active;
      })
      .map(function (s) {
        var tag = s.isAdmin ? 'Admin' : utils.roleLabel(window.AppStore.getUserShiftRole(s.id));
        return '<option value="' + esc(s.id) + '"' + (draft.kpiStaffId === s.id ? ' selected' : '') + '>' + esc(s.name) + ' (' + esc(tag) + ')</option>';
      })
      .join('');

    return (
      '<section class="card od-order' + (sheetOpen ? ' is-open' : '') + '" id="od-order" aria-label="Đơn mới" data-keep-scroll="sheet">' +
      '<div class="od-order-h">' +
      '<h2>Đơn mới</h2>' +
      (totalQty ? '<span class="od-muted">' + totalQty + ' món</span>' : '') +
      (draft.items.length ? '<button type="button" class="btn btn-sm btn-ghost" id="clear-cart">Xoá hết</button>' : '') +
      '<button type="button" class="icon-btn od-sheet-close" id="od-sheet-close" aria-label="Thu gọn giỏ">' + ic('x') + '</button>' +
      '</div>' +
      '<div class="od-lines" data-keep-scroll="lines">' + lines + '</div>' +
      combos +
      '<div class="od-sum">' +
      '<div><span>Tiền món</span><span class="mono">' + utils.formatVnd(Math.max(0, subtotal - comboInfo.totalSavings)) + '</span></div>' +
      (isShip
        ? '<div><span>Phí ship' + (zone ? ' · ' + esc(zone.label) : '') + '</span><span class="mono">' + (Number(draft.shipFee) ? utils.formatVnd(draft.shipFee) : 'miễn phí') + '</span></div>'
        : '') +
      '<div class="od-tot"><span>Tổng thu</span><b class="mono">' + utils.formatVnd(total) + '</b></div>' +
      '</div>' +
      '<div class="od-opts">' +
      (isShip
        ? '<label class="od-opt"><span>Shipper</span><select id="ord-shipper" class="select select-sm">' + shipperOptions(draft.shipperId, 'Chưa phân (chờ phân công)', true) + '</select></label>'
        : '') +
      // Người tạo · KPI luôn hiện (trước đây nằm trong mục thu gọn, trên điện thoại khó tìm).
      '<div class="od-people">' +
      '<label class="od-pf"><span>' + (shiftInfo.hasSchedule ? 'Người tạo · ' + esc(shiftInfo.shift.name) : 'Người tạo') + '</span><select id="ord-creator" class="select select-sm">' + creatorOptions + '</select></label>' +
      '<label class="od-pf"><span>Người nhận KPI</span><select id="ord-kpi" class="select select-sm">' + kpiOptions + '</select></label>' +
      '</div>' +
      '<div class="od-pay">' +
      '<button type="button" class="chip od-paid' + (draft.isPaid ? ' on' : '') + '" id="toggle-draft-paid" aria-pressed="' + draft.isPaid + '">' +
      ic('check') + (draft.isPaid ? 'Đã thu VietQR' : 'Chưa thu tiền') +
      '</button>' +
      '<button type="button" class="btn btn-sm btn-secondary" id="preview-draft-qr"' + (total <= 0 ? ' disabled' : '') + '>' + ic('qr') + 'Mã QR</button>' +
      '</div>' +
      '<input id="ord-note" class="input input-sm" placeholder="Ghi chú đơn (tuỳ chọn)" value="' + esc(draft.note) + '" />' +
      '</div>' +
      '<div class="od-cta">' +
      '<button type="button" class="btn btn-lg btn-primary btn-block" id="submit-order"' + (submitting ? ' disabled' : '') + '>' +
      ic('check') + '<span id="od-cta-label">' + esc(submitting ? 'Đang lưu đơn…' : ctaLabel()) + '</span>' +
      '</button>' +
      '</div>' +
      '</section>'
    );
  }

  function renderBar() {
    var utils = window.AppUtils;
    var ic = window.AppIcons.icon;
    var totalQty = draft.items.reduce(function (s, it) {
      return s + it.qty;
    }, 0);
    var total = utils.calcOrderTotal(draft);
    return (
      '<div class="od-sheet-backdrop" id="od-sheet-backdrop"></div>' +
      '<div class="od-bar" id="od-bar">' +
      // Luôn mở được khay (kể cả khi chưa có món) để chỉnh Người tạo/KPI, shipper, ghi chú.
      '<button type="button" class="od-bar-sum" id="od-bar-open" aria-controls="od-order" aria-expanded="' + sheetOpen + '" aria-label="Xem chi tiết đơn">' +
      ic('cart') +
      '<span class="od-bar-txt">' +
      '<span class="od-bar-l1"><span>' + (totalQty ? totalQty + ' món' : 'Chưa có món') + ' · </span><b class="mono">' + utils.formatVnd(total) + '</b></span>' +
      '<span class="od-bar-l2">Chi tiết đơn · KPI ' + window.AppUtils.esc(staffName(draft.kpiStaffId, true) || '—') + '</span>' +
      '</span>' +
      '</button>' +
      '<button type="button" class="btn btn-primary od-bar-cta" id="submit-order-bar"' + (submitting ? ' disabled' : '') + '>' + (submitting ? 'Đang lưu…' : 'Tạo đơn') + '</button>' +
      '</div>'
    );
  }

  // ── Hàng chờ ─────────────────────────────────────────────────────

  function renderQueueRow(o) {
    var utils = window.AppUtils;
    var esc = utils.esc;
    var ic = window.AppIcons.icon;
    var total = utils.calcOrderTotal(o);
    var hay = orderHay(o);
    var timeHtml = '';

    if (o.status === 'scheduled') {
      var mins = minutesToSchedule(o);
      var soon = mins !== null && mins <= 30;
      timeHtml =
        '<span class="od-q-time' + (soon ? ' due' : '') + '">' +
        (soon ? '<span class="od-dot" aria-hidden="true"></span>' : '') +
        'hẹn ' + esc(schedShort(o.scheduledDate, o.scheduledTime)) +
        '</span>';
    } else {
      var wait = o.date === utils.todayIso() ? minutesSince(o.date, o.time) : null;
      timeHtml =
        wait !== null && wait >= 0
          ? '<span class="od-q-time' + (wait >= 20 ? ' late' : '') + '">' + wait + ' phút</span>'
          : '<span class="od-q-time">' + esc(o.time || '') + '</span>';
    }

    var inline = '';
    if (o.status === 'waiting_shipper' && o.orderType === 'ship') {
      inline =
        '<label class="od-q-act"><span class="od-muted">Phân shipper</span>' +
        '<select class="select select-sm" data-assign-order-shipper="' + esc(o.id) + '" aria-label="Phân shipper cho ' + esc(o.id) + '">' +
        shipperOptions(o.shipperId, 'Chọn shipper', true) +
        '</select></label>';
    } else if (o.status === 'counter_ready') {
      inline =
        '<div class="od-q-act"><span class="od-muted">' + (o.isPaid ? 'Đã thu' : 'Chưa thu') + '</span>' +
        '<button type="button" class="btn btn-sm btn-green" data-complete="' + esc(o.id) + '">' + ic('check') + 'Khách đã nhận</button></div>';
    }

    return (
      '<div class="od-q stripe ' + (STRIPE[o.status] || '') + '" data-hay="' + esc(hay) + '"' + (matchesQueueSearch(hay) ? '' : ' hidden') + '>' +
      '<button type="button" class="od-q-main" data-open-order="' + esc(o.id) + '" aria-label="Xem đơn ' + esc(o.id) + '">' +
      '<span class="od-q1"><span class="od-q-name">' + esc(o.customerName) + '</span><span class="ticket">' + esc(o.id) + '</span>' +
      (o.status === 'pending_approval' ? '<span class="badge badge-red">Chờ duyệt</span>' : '') +
      '</span>' +
      '<span class="od-q2">' + esc(orderArea(o)) + ' · ' + esc(orderStatusText(o)) + '</span>' +
      '</button>' +
      '<div class="od-q-end"><b class="mono">' + utils.formatVnd(total) + '</b>' + timeHtml + '</div>' +
      inline +
      '</div>'
    );
  }

  function renderQueue(activeOrders, scheduledOrders) {
    var esc = window.AppUtils.esc;
    var list = queueTab === 'scheduled' ? scheduledOrders : activeOrders;
    var countBy = function (fn) {
      return activeOrders.filter(fn).length;
    };
    var filtered = list.filter(function (o) {
      if (queueTab !== 'active' || queueFilter === 'all') return true;
      if (queueFilter === 'delivering') return o.status === 'delivering' || o.status === 'picked_up';
      return o.status === queueFilter;
    });
    if (queueTab === 'scheduled') {
      filtered = filtered.slice().sort(function (a, b) {
        return ((a.scheduledDate || '') + (a.scheduledTime || '')).localeCompare((b.scheduledDate || '') + (b.scheduledTime || ''));
      });
    }
    var anyVisible = filtered.some(function (o) {
      return matchesQueueSearch(orderHay(o));
    });
    var dueSoon = scheduledOrders.some(function (o) {
      var m = minutesToSchedule(o);
      return m !== null && m <= 30;
    });
    // Một hàng chip duy nhất: các bộ lọc đơn đang xử lý + "Đặt trước" (queueTab).
    var filters = [
      ['all', 'Tất cả', activeOrders.length],
      ['waiting_shipper', 'Chờ shipper', countBy(function (o) { return o.status === 'waiting_shipper'; })],
      ['delivering', 'Đang giao', countBy(function (o) { return o.status === 'delivering' || o.status === 'picked_up'; })],
      ['counter_ready', 'Tại quầy', countBy(function (o) { return o.status === 'counter_ready'; })],
      ['scheduled', 'Đặt trước', scheduledOrders.length]
    ];
    var curFilter = queueTab === 'scheduled' ? 'scheduled' : queueFilter;

    return (
      '<section class="card od-queue" aria-label="Hàng chờ">' +
      '<div class="od-qfilters chip-scroll" role="group" aria-label="Lọc hàng chờ">' +
      filters
        .map(function (f) {
          var on = curFilter === f[0];
          return (
            '<button type="button" class="chip chip-sm' + (on ? ' active' : '') + '" data-qfilter="' + f[0] + '" aria-pressed="' + on + '">' +
            (f[0] === 'scheduled' && dueSoon ? '<span class="od-dot" aria-label="Có đơn sắp tới giờ hẹn"></span>' : '') +
            f[1] + ' ' + f[2] +
            '</button>'
          );
        })
        .join('') +
      '</div>' +
      '<div class="od-queue-h">' +
      '<label class="od-search od-search-sm">' + window.AppIcons.icon('search') +
      '<input id="queue-search" class="input input-sm" type="search" autocomplete="off" placeholder="Tìm mã, tên, SĐT" aria-label="Tìm đơn" value="' + esc(queueSearch) + '" /></label>' +
      '</div>' +
      '<div class="od-qlist" id="od-qlist">' +
      filtered.map(renderQueueRow).join('') +
      '</div>' +
      '<p class="od-empty" id="od-qlist-empty"' + (anyVisible ? ' hidden' : '') + '>' +
      (list.length ? 'Không có đơn phù hợp' : queueTab === 'scheduled' ? 'Chưa có đơn đặt trước' : 'Chưa có đơn đang xử lý') +
      '</p>' +
      '</section>'
    );
  }

  // ── Modal: chi tiết đơn & sửa đơn ────────────────────────────────

  function modalClass(key) {
    // Lần vẽ lại do realtime không chạy lại hiệu ứng mở modal.
    if (key !== modalKey) {
      modalKey = key;
      modalOpenedAt = Date.now();
    }
    return Date.now() - modalOpenedAt > 260 ? ' od-modal-static' : '';
  }

  function renderDetailModal() {
    if (!detailOrderId) return '';
    var o = findOrder(detailOrderId);
    if (!o) return '';
    var utils = window.AppUtils;
    var esc = utils.esc;
    var ic = window.AppIcons.icon;
    var isAdmin = window.AppStore.isAdminView();
    var meta = utils.statusMeta(o.status);
    var comboInfo = utils.calcOrderCombos(o);
    var total = utils.calcOrderTotal(o);
    var canAssign = o.orderType === 'ship' && ['waiting_shipper', 'scheduled', 'delivering', 'picked_up'].indexOf(o.status) !== -1;
    var sched = utils.formatScheduledLabel(o.scheduledDate, o.scheduledTime);
    var people = [
      ['Tạo', staffName(o.createdBy, true)],
      ['KPI', staffName(o.kpiStaffId, true)],
      ['Ship', staffName(o.shipperId, true)]
    ].filter(function (p) {
      return p[1];
    });

    return (
      '<div class="modal-backdrop' + modalClass('d:' + o.id) + '" id="order-detail-modal">' +
      '<div class="modal-card od-detail" role="dialog" aria-modal="true" aria-labelledby="od-detail-title">' +
      '<div class="modal-head">' +
      '<h3 class="modal-title" id="od-detail-title"><span class="ticket">' + esc(o.id) + '</span> ' + esc(o.customerName) + '</h3>' +
      (window.AppChat ? '<button type="button" class="btn btn-sm btn-soft chat-topbar-btn" data-chat-open="order:' + esc(o.id) + '">' + window.AppChat.icon + ' Nhắn<span class="count-badge" data-chat-badge="order:' + esc(o.id) + '" hidden></span></button>' : '') +
      '<button type="button" class="icon-btn" id="close-detail" aria-label="Đóng">' + ic('x') + '</button>' +
      '</div>' +
      '<div class="od-detail-status"><span class="badge ' + meta.cls + '"><span class="status-dot"></span>' + esc(meta.label) + '</span>' +
      '<span class="od-muted mono">' + esc(o.time || '') + '</span></div>' +
      '<dl class="od-dl">' +
      (o.customerPhone ? '<dt>SĐT</dt><dd><a class="mono" href="tel:' + esc(o.customerPhone) + '">' + esc(o.customerPhone) + '</a></dd>' : '') +
      '<dt>' + (o.orderType === 'ship' ? 'Giao tới' : 'Nhận tại') + '</dt><dd>' + esc(orderArea(o)) + '</dd>' +
      (sched ? '<dt>Hẹn</dt><dd>' + esc(sched) + '</dd>' : '') +
      (o.note ? '<dt>Ghi chú</dt><dd>' + esc(o.note) + '</dd>' : '') +
      (people.length ? '<dt>Nhân sự</dt><dd>' + people.map(function (p) { return esc(p[0] + ': ' + p[1]); }).join(' · ') + '</dd>' : '') +
      '</dl>' +
      '<div class="od-detail-items">' +
      o.items
        .map(function (it) {
          return (
            '<div class="od-detail-row"><span><b class="mono">' + it.qty + '×</b> ' + esc(it.name) +
            (it.note ? ' <span class="od-muted">(' + esc(it.note) + ')</span>' : '') +
            '</span><span class="mono">' + utils.formatVnd(it.price * it.qty) + '</span></div>'
          );
        })
        .join('') +
      comboInfo.combos
        .map(function (c) {
          return '<div class="od-detail-row od-green"><span>' + c.qty + '× ' + esc(c.name) + '</span><span class="mono">−' + utils.formatVnd(c.savings) + '</span></div>';
        })
        .join('') +
      (o.shipFee > 0 && o.orderType === 'ship'
        ? '<div class="od-detail-row od-muted"><span>Phí ship</span><span class="mono">' + utils.formatVnd(o.shipFee) + '</span></div>'
        : '') +
      '<div class="od-detail-row od-detail-total"><span>Tổng thu</span><b class="mono">' + utils.formatVnd(total) + '</b></div>' +
      '</div>' +
      '<div class="od-pay">' +
      '<button type="button" class="chip od-paid' + (o.isPaid ? ' on' : '') + '" data-toggle-paid="' + esc(o.id) + '" aria-pressed="' + Boolean(o.isPaid) + '">' +
      ic('check') + (o.isPaid ? 'Đã thu VietQR' : 'Chưa thu · bấm khi đã thu') +
      '</button>' +
      '<button type="button" class="btn btn-sm btn-secondary" data-show-qr="' + esc(o.id) + '">' + ic('qr') + 'Mã VietQR</button>' +
      '</div>' +
      (canAssign
        ? '<label class="od-opt"><span>Phân shipper</span><select class="select select-sm" data-assign-order-shipper="' + esc(o.id) + '">' + shipperOptions(o.shipperId, 'Chưa phân shipper', true) + '</select></label>'
        : '') +
      '<div class="od-detail-actions">' +
      (o.status === 'scheduled'
        ? '<button type="button" class="btn btn-primary" data-to-shipper="' + esc(o.id) + '">' + ic('truck') + (o.shipperId ? 'Giao ngay cho shipper' : 'Đẩy chờ phân shipper') + '</button>'
        : '') +
      (o.status === 'counter_ready'
        ? '<button type="button" class="btn btn-green" data-complete="' + esc(o.id) + '">' + ic('check') + 'Hoàn thành</button>'
        : '') +
      '<button type="button" class="btn btn-secondary" data-edit-order="' + esc(o.id) + '">' + ic('edit') + 'Sửa</button>' +
      '<button type="button" class="btn btn-danger-outline" data-cancel-order="' + esc(o.id) + '">' + ic('x') + 'Huỷ đơn</button>' +
      (isAdmin ? '<button type="button" class="btn btn-ghost od-del" data-del-order="' + esc(o.id) + '">' + ic('trash') + 'Xoá</button>' : '') +
      '</div>' +
      '</div>' +
      '</div>'
    );
  }

  function renderEditModal() {
    if (!editingOrderId) return '';
    var state = window.AppStore.getState();
    var esc = window.AppUtils.esc;
    var ic = window.AppIcons.icon;
    var o = findOrder(editingOrderId);
    if (!o) return '';

    var shiftInfo = window.AppStore.getActiveShiftStaff();
    var editCreatorOpts = shiftInfo.entries.slice();
    if (o.createdBy && !editCreatorOpts.some(function (e) { return e.staff.id === o.createdBy; })) {
      var origCreator = state.staff.find(function (s) { return s.id === o.createdBy; });
      if (origCreator) {
        editCreatorOpts.unshift({ staff: origCreator, role: window.AppStore.getUserShiftRole(origCreator.id) });
      }
    }
    var editCreatorHtml = editCreatorOpts
      .map(function (e) {
        var tag = e.role === 'off' ? (e.staff.isAdmin ? 'Admin' : 'Ngoài ca') : window.AppUtils.roleLabel(e.role);
        return '<option value="' + esc(e.staff.id) + '"' + (o.createdBy === e.staff.id ? ' selected' : '') + '>' + esc(e.staff.name) + ' (' + esc(tag) + ')</option>';
      })
      .join('');

    var hasSched = Boolean(o.scheduledDate || o.scheduledTime);

    return (
      '<div class="modal-backdrop' + modalClass('e:' + o.id) + '" id="edit-order-modal">' +
      '<div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="od-edit-title">' +
      '<div class="modal-head">' +
      '<h3 class="modal-title" id="od-edit-title">Sửa đơn <span class="ticket">' + esc(o.id) + '</span></h3>' +
      '<button type="button" class="icon-btn" id="close-edit-order" aria-label="Đóng">' + ic('x') + '</button>' +
      '</div>' +
      '<div class="od-edit">' +
      '<div class="od-edit-2">' +
      '<div class="field"><label class="field-label" for="ed-name">Khách hàng</label><input id="ed-name" class="input" value="' + esc(o.customerName) + '" /></div>' +
      '<div class="field"><label class="field-label" for="ed-phone">SĐT</label><input id="ed-phone" class="input mono" type="tel" inputmode="tel" value="' + esc(o.customerPhone) + '" /></div>' +
      '</div>' +
      '<div class="od-edit-2">' +
      '<div class="field"><label class="field-label" for="ed-creator">Người tạo (trực ca)</label><select id="ed-creator" class="select">' + editCreatorHtml + '</select></div>' +
      (o.orderType === 'ship'
        ? '<div class="field"><label class="field-label" for="ed-shipper">Phân công shipper</label><select id="ed-shipper" class="select">' + shipperOptions(o.shipperId, 'Chưa phân shipper', false) + '</select></div>'
        : '') +
      '</div>' +
      '<div class="od-edit-2">' +
      '<div class="field"><label class="field-label" for="ed-addr">Địa chỉ giao</label><input id="ed-addr" class="input" value="' + esc(o.address) + '" /></div>' +
      '<div class="field"><label class="field-label" for="ed-ship">Phí ship (đ)</label><input id="ed-ship" type="number" inputmode="numeric" min="0" step="1000" class="input mono" value="' + Number(o.shipFee || 0) + '" /></div>' +
      '</div>' +
      '<div class="field"><span class="field-label">Hẹn giao</span>' +
      '<div class="od-edit-sched">' +
      '<input id="ed-sched-date" type="date" class="input" aria-label="Ngày hẹn" value="' + esc(o.scheduledDate || '') + '" />' +
      '<input id="ed-sched" type="time" class="input" aria-label="Giờ hẹn" value="' + esc(o.scheduledTime || '') + '" />' +
      '<button type="button" class="icon-btn" id="clear-ed-sched" aria-label="Xoá lịch hẹn"' + (hasSched ? '' : ' hidden') + '>' + ic('x') + '</button>' +
      '</div></div>' +
      '<div class="field"><label class="field-label" for="ed-note">Ghi chú đơn</label><textarea id="ed-note" class="textarea">' + esc(o.note) + '</textarea></div>' +
      '<div class="od-edit-actions">' +
      '<button type="button" class="btn btn-secondary" id="cancel-edit-order">Đóng</button>' +
      '<button type="button" class="btn btn-primary" id="save-edit-order">Lưu thay đổi</button>' +
      '</div>' +
      '</div>' +
      '</div>' +
      '</div>'
    );
  }

  // ── Render ───────────────────────────────────────────────────────

  function render() {
    ensureDraftDefaults();
    var state = window.AppStore.getState();
    var user = window.AppStore.getCurrentUser();

    if (!mobilePane) {
      // Trưởng ca/Admin chủ yếu điều phối → mở hàng chờ; Trực đơn mở form tạo đơn.
      var role = user ? window.AppStore.getUserShiftRole(user.id) : 'off';
      mobilePane = role === 'truc_don' || role === 'shipper' ? 'new' : 'queue';
    }

    var activeOrders = state.orders.filter(function (o) {
      return ACTIVE_STATUSES.indexOf(o.status) !== -1;
    });
    var scheduledOrders = state.orders.filter(function (o) {
      return o.status === 'scheduled';
    });
    if (!editingOrderId && !detailOrderId) modalKey = '';

    return (
      '<div class="od' + (sheetOpen ? ' sheet-open' : '') + '" id="od-root" data-pane="' + mobilePane + '">' +
      '<div class="seg od-pane-seg" role="group" aria-label="Chế độ xem">' +
      '<button type="button" class="' + (mobilePane === 'new' ? 'active' : '') + '" data-pane="new">Tạo đơn</button>' +
      '<button type="button" class="' + (mobilePane === 'queue' ? 'active' : '') + '" data-pane="queue">Hàng chờ' + (activeOrders.length + scheduledOrders.length ? ' <span class="count-badge">' + (activeOrders.length + scheduledOrders.length) + '</span>' : '') + '</button>' +
      '</div>' +
      '<div class="od-left">' +
      renderCustomer() +
      renderProducts() +
      '</div>' +
      '<aside class="od-side" data-keep-scroll="side">' +
      renderOrderPanel() +
      renderQueue(activeOrders, scheduledOrders) +
      '</aside>' +
      renderBar() +
      '</div>' +
      renderDetailModal() +
      renderEditModal()
    );
  }

  // ── Bind ─────────────────────────────────────────────────────────

  function setSheet(root, open) {
    sheetOpen = Boolean(open);
    var panel = root.querySelector('#od-order');
    var od = root.querySelector('#od-root');
    var btn = root.querySelector('#od-bar-open');
    if (panel) panel.classList.toggle('is-open', sheetOpen);
    if (od) od.classList.toggle('sheet-open', sheetOpen);
    if (btn) btn.setAttribute('aria-expanded', String(sheetOpen));
  }

  function applyCatalogFilter(root) {
    var q = window.AppUtils.normalizeVi(catalogSearch);
    var any = false;
    root.querySelectorAll('.od-prod').forEach(function (card) {
      var show =
        (activeCategory === 'all' || card.getAttribute('data-cat') === activeCategory) &&
        (!q || card.getAttribute('data-name').indexOf(q) !== -1);
      card.hidden = !show;
      if (show) any = true;
    });
    var empty = root.querySelector('#od-prods-empty');
    if (empty) empty.hidden = any;
  }

  function applyQueueFilter(root) {
    var any = false;
    root.querySelectorAll('.od-q').forEach(function (row) {
      var show = matchesQueueSearch(row.getAttribute('data-hay') || '');
      row.hidden = !show;
      if (show) any = true;
    });
    var empty = root.querySelector('#od-qlist-empty');
    if (empty) {
      empty.hidden = any;
      if (!any && root.querySelector('.od-q')) empty.textContent = 'Không có đơn phù hợp';
    }
  }

  // Ô tìm kiếm chỉ lọc DOM của lưới/danh sách, không vẽ lại cả trang.
  function bindSearch(root, id, onValue) {
    var el = root.querySelector('#' + id);
    if (!el) return;
    el.addEventListener('input', function (e) {
      onValue(e.target.value);
    });
  }

  function bind(root) {
    var utils = window.AppUtils;

    // Giữ vị trí cuộn của các vùng cuộn riêng khi vẽ lại.
    root.querySelectorAll('[data-keep-scroll]').forEach(function (el) {
      var key = el.getAttribute('data-keep-scroll');
      if (scrollMem[key]) el.scrollTop = scrollMem[key];
      el.addEventListener(
        'scroll',
        function () {
          scrollMem[key] = el.scrollTop;
        },
        { passive: true }
      );
    });

    var bindInput = function (id, key) {
      var el = root.querySelector('#' + id);
      if (!el) return;
      el.addEventListener('input', function (e) {
        draft[key] = e.target.value;
      });
    };
    bindInput('ord-cust', 'customerName');
    bindInput('ord-phone', 'customerPhone');
    bindInput('ord-addr', 'address');
    bindInput('ord-note', 'note');

    var bindSelect = function (id, key, rerender) {
      var el = root.querySelector('#' + id);
      if (!el) return;
      el.addEventListener('change', function (e) {
        draft[key] = e.target.value;
        if (rerender) window.AppMain.render();
      });
    };
    bindSelect('ord-creator', 'createdBy', true);
    bindSelect('ord-kpi', 'kpiStaffId', true);
    bindSelect('ord-shipper', 'shipperId', true);

    var custToggle = root.querySelector('#od-cust-toggle');
    if (custToggle) {
      custToggle.addEventListener('click', function () {
        custOpen = !custOpen;
        var sec = root.querySelector('#od-cust');
        if (sec) sec.classList.toggle('is-open', custOpen);
        custToggle.setAttribute('aria-expanded', String(custOpen));
        var line = root.querySelector('#od-cust-line');
        if (line) line.innerHTML = custSummary(); // ô nhập không vẽ lại khi gõ → cập nhật dòng tóm tắt tại đây
      });
    }

    var combos = root.querySelector('#od-combos');
    if (combos) {
      combos.addEventListener('toggle', function () {
        comboOpen = combos.open;
        var xem = combos.querySelector('.od-combo-xem');
        if (xem) xem.textContent = comboOpen ? 'ẩn' : 'xem';
      });
    }

    root.querySelectorAll('[data-pane]').forEach(function (btn) {
      if (btn.tagName !== 'BUTTON') return;
      btn.addEventListener('click', function () {
        mobilePane = btn.getAttribute('data-pane');
        sheetOpen = false;
        window.AppMain.render();
      });
    });

    root.querySelectorAll('[data-order-type]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        draft.orderType = btn.getAttribute('data-order-type');
        window.AppMain.render();
      });
    });

    root.querySelectorAll('[data-quick-loc]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var loc = btn.getAttribute('data-quick-loc');
        draft.address = draft.address ? draft.address + ', ' + loc : loc;
        var addr = root.querySelector('#ord-addr');
        if (addr) addr.value = draft.address;
      });
    });

    root.querySelectorAll('[data-ship-fee]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        draft.shipFee = Number(btn.getAttribute('data-ship-fee')) || 0;
        window.AppMain.render();
      });
    });

    // Hẹn giờ
    root.querySelectorAll('[data-sched-mode]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (btn.getAttribute('data-sched-mode') === 'now') {
          schedOpen = false;
          draft.scheduledDate = '';
          draft.scheduledTime = '';
        } else {
          schedOpen = true;
        }
        window.AppMain.render();
      });
    });

    var schedDateEl = root.querySelector('#ord-sched-date');
    var schedEl = root.querySelector('#ord-sched');
    // Cập nhật chữ trên nút/chip tại chỗ, không vẽ lại để ô ngày/giờ không mất tiêu điểm.
    var updateSchedUi = function () {
      var todayStr = utils.todayIso();
      root.querySelectorAll('[data-quick-sched-date]').forEach(function (chip) {
        var delta = Number(chip.getAttribute('data-quick-sched-date')) || 0;
        chip.classList.toggle('active', draft.scheduledDate === utils.addDaysIso(todayStr, delta));
      });
      var label = root.querySelector('#od-cta-label');
      if (label && !submitting) label.textContent = ctaLabel();
      var chipLabel = root.querySelector('#od-sched-chip-label');
      if (chipLabel) {
        chipLabel.textContent = draft.scheduledDate || draft.scheduledTime
          ? 'Hẹn ' + schedShort(draft.scheduledDate, draft.scheduledTime)
          : 'Hẹn giờ…';
      }
    };
    if (schedDateEl) {
      var onSchedDateChange = function (e) {
        draft.scheduledDate = e.target.value || '';
        updateSchedUi();
      };
      schedDateEl.addEventListener('input', onSchedDateChange);
      schedDateEl.addEventListener('change', onSchedDateChange);
    }
    if (schedEl) {
      var onSchedChange = function (e) {
        draft.scheduledTime = e.target.value || '';
        if (draft.scheduledTime && !draft.scheduledDate) {
          draft.scheduledDate = utils.todayIso();
          if (schedDateEl) schedDateEl.value = draft.scheduledDate;
        }
        updateSchedUi();
      };
      schedEl.addEventListener('input', onSchedChange);
      schedEl.addEventListener('change', onSchedChange);
    }
    root.querySelectorAll('[data-quick-sched-date]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var delta = Number(btn.getAttribute('data-quick-sched-date')) || 0;
        draft.scheduledDate = utils.addDaysIso(utils.todayIso(), delta);
        if (schedDateEl) schedDateEl.value = draft.scheduledDate;
        updateSchedUi();
      });
    });
    root.querySelectorAll('[data-quick-sched]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var mins = Number(btn.getAttribute('data-quick-sched')) || 30;
        var dt = new Date(Date.now() + mins * 60000);
        draft.scheduledTime = String(dt.getHours()).padStart(2, '0') + ':' + String(dt.getMinutes()).padStart(2, '0');
        if (!draft.scheduledDate) {
          draft.scheduledDate =
            dt.getFullYear() + '-' + String(dt.getMonth() + 1).padStart(2, '0') + '-' + String(dt.getDate()).padStart(2, '0');
          if (schedDateEl) schedDateEl.value = draft.scheduledDate;
        }
        if (schedEl) schedEl.value = draft.scheduledTime;
        updateSchedUi();
      });
    });

    // Lưới món
    bindSearch(root, 'cat-search', function (v) {
      catalogSearch = v;
      applyCatalogFilter(root);
    });
    root.querySelectorAll('[data-cat]').forEach(function (btn) {
      if (btn.tagName !== 'BUTTON') return;
      btn.addEventListener('click', function () {
        activeCategory = btn.getAttribute('data-cat');
        root.querySelectorAll('button[data-cat]').forEach(function (b) {
          b.classList.toggle('active', b === btn);
        });
        applyCatalogFilter(root);
      });
    });

    root.querySelectorAll('[data-add-prod]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        addItem(btn.getAttribute('data-add-prod'));
      });
    });
    root.querySelectorAll('[data-qty-plus]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        changeItemQty(btn.getAttribute('data-qty-plus'), 1);
      });
    });
    root.querySelectorAll('[data-qty-minus]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        changeItemQty(btn.getAttribute('data-qty-minus'), -1);
      });
    });
    root.querySelectorAll('[data-item-note]').forEach(function (inp) {
      inp.addEventListener('input', function (e) {
        var pid = inp.getAttribute('data-item-note');
        var item = draft.items.find(function (it) { return it.productId === pid; });
        if (item) item.note = e.target.value;
      });
    });

    // Giỏ / khay trượt
    var clearBtn = root.querySelector('#clear-cart');
    if (clearBtn) {
      clearBtn.addEventListener('click', function () {
        draft.items = [];
        sheetOpen = false;
        window.AppMain.render();
      });
    }
    var barOpen = root.querySelector('#od-bar-open');
    if (barOpen) {
      barOpen.addEventListener('click', function () {
        setSheet(root, !sheetOpen);
      });
    }
    var sheetClose = root.querySelector('#od-sheet-close');
    if (sheetClose) sheetClose.addEventListener('click', function () { setSheet(root, false); });
    var sheetBackdrop = root.querySelector('#od-sheet-backdrop');
    if (sheetBackdrop) sheetBackdrop.addEventListener('click', function () { setSheet(root, false); });

    var paidBtn = root.querySelector('#toggle-draft-paid');
    if (paidBtn) {
      paidBtn.addEventListener('click', function () {
        draft.isPaid = !draft.isPaid;
        window.AppMain.render();
      });
    }

    var previewQr = root.querySelector('#preview-draft-qr');
    if (previewQr) {
      previewQr.addEventListener('click', function () {
        window.AppMain.openQrModal({
          title: 'Thanh toán VietQR cho đơn mới',
          amount: utils.calcOrderTotal(draft),
          addInfo: 'Thanh toan don ' + (draft.customerName || 'BaBayBite')
        });
      });
    }

    ['#submit-order', '#submit-order-bar'].forEach(function (sel) {
      var b = root.querySelector(sel);
      if (b) b.addEventListener('click', submitOrder);
    });

    // Hàng chờ
    root.querySelectorAll('[data-qfilter]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var f = btn.getAttribute('data-qfilter');
        queueTab = f === 'scheduled' ? 'scheduled' : 'active';
        if (f !== 'scheduled') queueFilter = f;
        window.AppMain.render();
      });
    });
    bindSearch(root, 'queue-search', function (v) {
      queueSearch = v;
      applyQueueFilter(root);
    });

    root.querySelectorAll('[data-open-order]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        detailOrderId = btn.getAttribute('data-open-order');
        window.AppMain.render();
      });
    });

    var closeDetail = function () {
      detailOrderId = null;
      window.AppMain.render();
    };
    var closeDetailBtn = root.querySelector('#close-detail');
    if (closeDetailBtn) closeDetailBtn.addEventListener('click', closeDetail);
    var detailBackdrop = root.querySelector('#order-detail-modal');
    if (detailBackdrop) {
      detailBackdrop.addEventListener('click', function (e) {
        if (e.target === detailBackdrop) closeDetail();
      });
    }

    root.querySelectorAll('[data-toggle-paid]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-toggle-paid');
        var o = findOrder(id);
        if (o) window.AppStore.updateOrderStatus(id, o.status, { isPaid: !o.isPaid });
      });
    });

    root.querySelectorAll('[data-show-qr]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var o = findOrder(btn.getAttribute('data-show-qr'));
        if (o) {
          window.AppMain.openQrModal({
            title: 'Mã VietQR · ' + o.id,
            amount: utils.calcOrderTotal(o),
            addInfo: o.id + ' ' + o.customerName
          });
        }
      });
    });

    root.querySelectorAll('[data-assign-order-shipper]').forEach(function (sel) {
      sel.addEventListener('change', function (e) {
        var id = sel.getAttribute('data-assign-order-shipper');
        var spId = e.target.value;
        window.AppStore.assignOrderShipper(id, spId);
        var sp = spId ? window.AppStore.getState().staff.find(function (s) { return s.id === spId; }) : null;
        window.AppMain.toast(sp ? 'Đã phân công ' + sp.name + ' giao đơn ' + id : 'Đã gỡ phân công Shipper đơn ' + id);
      });
    });

    root.querySelectorAll('[data-to-shipper]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-to-shipper');
        var o = findOrder(id);
        detailOrderId = null;
        window.AppStore.updateOrderStatus(id, o && o.shipperId ? 'delivering' : 'waiting_shipper');
      });
    });

    root.querySelectorAll('[data-complete]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        detailOrderId = null;
        window.AppStore.updateOrderStatus(btn.getAttribute('data-complete'), 'completed');
      });
    });

    root.querySelectorAll('[data-cancel-order]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-cancel-order');
        if (!window.confirm('Huỷ đơn ' + id + '? Hàng sẽ được hoàn lại kho.')) return;
        detailOrderId = null;
        window.AppStore.updateOrderStatus(id, 'cancelled');
      });
    });

    root.querySelectorAll('[data-del-order]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-del-order');
        if (!window.confirm('Xoá vĩnh viễn đơn ' + id + '? Không khôi phục được.')) return;
        detailOrderId = null;
        window.AppStore.deleteOrder(id);
      });
    });

    root.querySelectorAll('[data-edit-order]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        editingOrderId = btn.getAttribute('data-edit-order');
        detailOrderId = null;
        window.AppMain.render();
      });
    });

    // Modal sửa đơn
    var closeEdit = function () {
      editingOrderId = null;
      window.AppMain.render();
    };
    var closeBtn = root.querySelector('#close-edit-order');
    var cancelEditBtn = root.querySelector('#cancel-edit-order');
    if (closeBtn) closeBtn.addEventListener('click', closeEdit);
    if (cancelEditBtn) cancelEditBtn.addEventListener('click', closeEdit);

    var edSchedDateEl = root.querySelector('#ed-sched-date');
    var edSchedEl = root.querySelector('#ed-sched');
    var clearEdSchedBtn = root.querySelector('#clear-ed-sched');
    if (clearEdSchedBtn && (edSchedDateEl || edSchedEl)) {
      var syncEdSched = function () {
        clearEdSchedBtn.hidden = !((edSchedDateEl && edSchedDateEl.value) || (edSchedEl && edSchedEl.value));
      };
      if (edSchedDateEl) {
        edSchedDateEl.addEventListener('input', syncEdSched);
        edSchedDateEl.addEventListener('change', syncEdSched);
      }
      if (edSchedEl) {
        var onEdTimeChange = function () {
          if (edSchedEl.value && edSchedDateEl && !edSchedDateEl.value) {
            edSchedDateEl.value = utils.todayIso();
          }
          syncEdSched();
        };
        edSchedEl.addEventListener('input', onEdTimeChange);
        edSchedEl.addEventListener('change', onEdTimeChange);
      }
      clearEdSchedBtn.addEventListener('click', function () {
        if (edSchedDateEl) edSchedDateEl.value = '';
        if (edSchedEl) edSchedEl.value = '';
        syncEdSched();
      });
    }

    var saveEdit = root.querySelector('#save-edit-order');
    if (saveEdit) {
      saveEdit.addEventListener('click', function () {
        var edCreator = root.querySelector('#ed-creator');
        var edShipper = root.querySelector('#ed-shipper');
        var patch = {
          customerName: root.querySelector('#ed-name').value.trim(),
          customerPhone: root.querySelector('#ed-phone').value.trim(),
          address: root.querySelector('#ed-addr').value.trim(),
          shipFee: Math.max(0, Number(root.querySelector('#ed-ship').value) || 0),
          scheduledDate: edSchedDateEl ? edSchedDateEl.value.trim() : '',
          scheduledTime: edSchedEl ? edSchedEl.value.trim() : '',
          note: root.querySelector('#ed-note').value.trim()
        };
        if (edCreator && edCreator.value) {
          patch.createdBy = edCreator.value;
        }
        if (edShipper) {
          patch.shipperId = edShipper.value;
        }
        window.AppStore.updateOrderDetails(editingOrderId, patch);
        editingOrderId = null;
      });
    }
  }

  return { render: render, bind: bind };
})();
