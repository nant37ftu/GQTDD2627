window.AppMain = (function () {
  var rootEl = null;
  var toastRoot = null;
  var modalRoot = null;
  var mobileMenuOpen = false;
  var qrModal = null;
  var shellMounted = false;
  var lastRenderedTab = null;
  var lastViewHtml = null;
  var rafId = 0;

  function ensureOverlays() {
    if (!toastRoot) {
      toastRoot = document.getElementById('toast-root');
      if (!toastRoot) {
        toastRoot = document.createElement('div');
        toastRoot.id = 'toast-root';
        toastRoot.className = 'toast-stack';
        document.body.appendChild(toastRoot);
      }
    }
    if (!modalRoot) {
      modalRoot = document.getElementById('modal-root');
      if (!modalRoot) {
        modalRoot = document.createElement('div');
        modalRoot.id = 'modal-root';
        document.body.appendChild(modalRoot);
      }
    }
  }

  function toast(msg) {
    ensureOverlays();
    var el = document.createElement('div');
    el.className = 'toast toast-enter';
    el.textContent = String(msg || '');
    toastRoot.appendChild(el);
    setTimeout(function () {
      el.classList.remove('toast-enter');
      el.classList.add('toast-leave');
      setTimeout(function () {
        if (el.parentNode) el.parentNode.removeChild(el);
      }, 220);
    }, 3000);
  }

  function renderQrModalOverlay() {
    ensureOverlays();
    if (!qrModal) {
      modalRoot.innerHTML = '';
      return;
    }
    var state = window.AppStore.getState();
    var utils = window.AppUtils;
    var esc = utils.esc;
    var ic = window.AppIcons.icon;

    var url = utils.buildVietQrUrl(state.settings, qrModal.amount, qrModal.addInfo);
    modalRoot.innerHTML =
      '<div class="modal-backdrop" id="qr-modal">' +
      '<div class="modal-card" style="max-width:420px;text-align:center">' +
      '<div class="modal-head">' +
      '<h3 class="modal-title">' + esc(qrModal.title) + '</h3>' +
      '<button type="button" class="btn btn-sm btn-ghost" id="close-qr">' + ic('x') + '</button>' +
      '</div>' +
      (url
        ? '<img src="' + esc(url) + '" alt="Mã thanh toán VietQR" style="width:260px;max-width:100%;border-radius:12px;border:1px solid var(--border);margin:0 auto 12px;display:block" />'
        : '<p class="muted">Chưa cấu hình tài khoản ngân hàng trong Cài đặt</p>') +
      '<div style="display:flex;flex-direction:column;gap:4px;padding:12px;background:var(--surface-subtle);border:1px solid var(--border);border-radius:var(--radius-md)">' +
      '<div class="mono" style="font-size:20px;font-weight:600;color:var(--accent-hover)">' + utils.formatVnd(qrModal.amount) + '</div>' +
      '<div style="font-size:13px">' + esc(state.settings.bankId) + ' · <strong class="mono">' + esc(state.settings.accountNo) + '</strong></div>' +
      '<div class="muted" style="font-size:12px">' + esc(state.settings.accountName) + '</div>' +
      '<div class="muted" style="font-size:12px">Nội dung: ' + esc(qrModal.addInfo) + '</div>' +
      '</div>' +
      '</div>' +
      '</div>';

    var closeQr = modalRoot.querySelector('#close-qr');
    var qrModalEl = modalRoot.querySelector('#qr-modal');
    if (closeQr) {
      closeQr.addEventListener('click', function () {
        qrModal = null;
        renderQrModalOverlay();
      });
    }
    if (qrModalEl) {
      qrModalEl.addEventListener('click', function (e) {
        if (e.target === qrModalEl) {
          qrModal = null;
          renderQrModalOverlay();
        }
      });
    }
  }

  function openQrModal(cfg) {
    qrModal = cfg;
    renderQrModalOverlay();
  }

  function getNavItems(isAdmin, shiftRole) {
    var state = window.AppStore.getState();
    var activeCount = state.orders.filter(function (o) {
      return ['waiting_shipper', 'picked_up', 'delivering', 'counter_ready', 'scheduled'].indexOf(o.status) !== -1;
    }).length;
    var waitingShipCount = state.orders.filter(function (o) {
      return o.status === 'waiting_shipper';
    }).length;
    var unpaidShipCount = state.orders.filter(function (o) {
      return o.orderType === 'ship' && o.status === 'completed' && !o.isPaid;
    }).length;
    var completedCount = state.orders.filter(function (o) {
      return o.status === 'completed' && o.isPaid;
    }).length;
    var desk = isAdmin || shiftRole === 'truong_ca' || shiftRole === 'truc_don';
    var ops = 'Vận hành';
    var mgmt = 'Quản lý';

    var all = [
      { id: 'dashboard', group: ops, label: 'Tổng quan', sub: 'Doanh thu và đơn trong ngày', icon: 'dashboard', show: isAdmin },
      { id: 'orders', group: ops, label: 'Trực đơn', sub: 'Tạo đơn và theo dõi hàng chờ', icon: 'orders', count: activeCount, show: desk },
      { id: 'delivery', group: ops, label: 'Giao hàng', sub: 'Phân shipper và theo dõi giao hàng', icon: 'truck', count: waitingShipCount, show: desk },
      { id: 'unpaid', group: ops, label: 'Đơn chưa thu tiền', sub: 'Đơn đã giao, chờ thu tiền', icon: 'clock', count: unpaidShipCount, countVariant: 'red', show: desk },
      { id: 'completed', group: ops, label: 'Đơn đã hoàn thành', sub: 'Đơn đã giao và đã thu tiền', icon: 'check', count: completedCount, countVariant: 'green', show: desk },
      { id: 'shipper', group: ops, label: 'Màn shipper', sub: isAdmin ? 'Xem trước màn hình của shipper' : 'Đơn của bạn trong ca', icon: 'truck', show: isAdmin || shiftRole === 'shipper' },
      { id: 'staff_kpi', group: mgmt, label: 'Nhân sự & KPI', sub: 'Chỉ tiêu và kết quả từng người', icon: 'users', show: true },
      { id: 'reports', group: mgmt, label: 'Báo cáo', sub: 'Số liệu theo ngày, ca, sản phẩm', icon: 'chart', show: isAdmin },
      { id: 'finance', group: mgmt, label: 'Tài chính & P/L', sub: 'Lãi lỗ, hòa vốn và chi phí, chỉ Admin thấy', icon: 'pkg', show: isAdmin },
      { id: 'leaderboard', group: mgmt, label: 'Bảng xếp hạng', sub: 'Xếp hạng doanh số', icon: 'trophy', show: true },
      { id: 'settings', group: mgmt, label: 'Cài đặt', sub: 'Nhân sự, sản phẩm, lịch ca', icon: 'settings', show: isAdmin }
    ];
    return all.filter(function (it) { return it.show; });
  }

  function captureFocus() {
    var el = document.activeElement;
    if (!el || !el.id) return null;
    var snap = { id: el.id };
    if (typeof el.selectionStart === 'number') {
      snap.start = el.selectionStart;
      snap.end = el.selectionEnd;
    }
    return snap;
  }

  function restoreFocus(snap) {
    if (!snap || !snap.id) return;
    var next = document.getElementById(snap.id);
    if (!next) return;
    try {
      next.focus({ preventScroll: true });
    } catch (e) {
      next.focus();
    }
    if (typeof snap.start === 'number' && typeof next.setSelectionRange === 'function') {
      try {
        next.setSelectionRange(snap.start, snap.end);
      } catch (e) {
        // Ignore inputs that do not support selection ranges
      }
    }
  }

  function setMobileMenu(open) {
    mobileMenuOpen = Boolean(open);
    var sb = rootEl ? rootEl.querySelector('#app-sidebar') : null;
    var bd = rootEl ? rootEl.querySelector('#sb-backdrop') : null;
    if (sb) sb.classList.toggle('open', mobileMenuOpen);
    if (bd) bd.classList.toggle('open', mobileMenuOpen);
  }

  function mountShell() {
    var ic = window.AppIcons.icon;
    rootEl.innerHTML =
      '<div class="app-shell">' +
      '<div class="sidebar-backdrop" id="sb-backdrop"></div>' +
      '<aside class="sidebar" id="app-sidebar">' +
      '<div class="sidebar-brand">' +
      '<img class="sidebar-logo" src="./assets/logo.svg?v=1" alt="" />' +
      '<div class="sidebar-brand-text"><div class="sidebar-brand-name" id="shell-brand-name"></div><div class="sidebar-brand-ver" id="shell-brand-ver"></div></div>' +
      '<button type="button" class="icon-btn sidebar-menu-btn" id="close-menu" aria-label="Đóng menu">' + ic('x') + '</button>' +
      '</div>' +

      '<div class="sidebar-user">' +
      '<div class="avatar" id="shell-user-avatar"></div>' +
      '<div class="sidebar-user-text"><div class="sidebar-user-name" id="shell-user-name"></div><div class="sidebar-user-role" id="shell-user-role"></div></div>' +
      '</div>' +
      '<div class="shift-band" id="shell-shift-band"></div>' +

      '<nav class="sidebar-nav" id="shell-nav"></nav>' +

      '<div class="sidebar-footer" id="shell-footer">' +
      '<button type="button" class="btn btn-secondary btn-block" id="toggle-preview-member" style="display:none"></button>' +
      '<button type="button" class="btn btn-secondary btn-block" id="open-chat-menu" data-chat-open="">' + window.AppChat.icon + ' Tin nhắn <span class="count-badge" data-chat-badge="total" hidden></span></button>' +
      '<button type="button" class="btn btn-secondary btn-block" id="logout-btn">' + ic('logout') + ' Đăng xuất</button>' +
      '</div>' +
      '</aside>' +

      '<div class="main-col">' +
      '<header class="topbar">' +
      '<button type="button" class="icon-btn topbar-menu-btn" id="open-menu" aria-label="Mở menu">' + ic('menu') + '</button>' +
      '<div class="topbar-heading"><div class="topbar-title-row"><h1 class="topbar-title" id="topbar-title"></h1>' +
      '<button type="button" class="topbar-sync-btn" id="manual-sync-btn"></button></div>' +
      '<div class="topbar-sub" id="topbar-sub"></div></div>' +
      '<div class="topbar-right">' +
      '<span class="pill mono topbar-clock" id="topbar-clock"></span>' +
      '<button type="button" class="icon-btn chat-topbar-btn" id="open-chat" data-chat-open="" aria-label="Tin nhắn" title="Tin nhắn">' + window.AppChat.icon +
      '<span class="count-badge" data-chat-badge="total" hidden></span></button>' +
      '<button type="button" class="icon-btn" id="toggle-sound" aria-label="Âm thanh"></button>' +
      '<button type="button" class="icon-btn" id="toggle-notify" aria-label="Thông báo"></button>' +
      '</div>' +
      '</header>' +
      '<main class="page-content" id="page-content"></main>' +
      '</div>' +
      '</div>';

    var openMenu = rootEl.querySelector('#open-menu');
    if (openMenu) {
      openMenu.addEventListener('click', function () {
        setMobileMenu(true);
      });
    }
    var closeMenu = rootEl.querySelector('#close-menu');
    if (closeMenu) {
      closeMenu.addEventListener('click', function () {
        setMobileMenu(false);
      });
    }
    var backdrop = rootEl.querySelector('#sb-backdrop');
    if (backdrop) {
      backdrop.addEventListener('click', function () {
        setMobileMenu(false);
      });
    }
    var previewBtn = rootEl.querySelector('#toggle-preview-member');
    if (previewBtn) {
      previewBtn.addEventListener('click', function () {
        window.AppStore.togglePreviewAsMember();
      });
    }
    var logoutBtn = rootEl.querySelector('#logout-btn');
    if (logoutBtn) {
      logoutBtn.addEventListener('click', function () {
        window.AppStore.logout();
      });
    }
    var soundBtn = rootEl.querySelector('#toggle-sound');
    if (soundBtn) {
      soundBtn.addEventListener('click', function () {
        window.AppStore.toggleSound();
      });
    }
    var notifyBtn = rootEl.querySelector('#toggle-notify');
    if (notifyBtn) {
      notifyBtn.addEventListener('click', function () {
        window.AppPush.toggle();
      });
    }
    var syncBtn = rootEl.querySelector('#manual-sync-btn');
    if (syncBtn) {
      syncBtn.addEventListener('click', function () {
        window.AppStore.syncNow().then(function (info) {
          if (info) toast(info.label + ' — ' + info.detail);
        });
      });
    }

    var navEl = rootEl.querySelector('#shell-nav');
    if (navEl) {
      navEl.addEventListener('click', function (e) {
        var btn = e.target.closest ? e.target.closest('[data-nav]') : null;
        if (!btn) return;
        setMobileMenu(false);
        window.AppStore.setTab(btn.getAttribute('data-nav'));
      });
    }

    shellMounted = true;
    lastViewHtml = null;
  }

  function navCountCls(it) {
    return 'nav-count' + (it.countVariant === 'red' ? ' nav-count-red' : it.countVariant === 'green' ? ' nav-count-green' : '');
  }

  function updateNavInPlace(navItems, activeTab) {
    var navEl = rootEl.querySelector('#shell-nav');
    if (!navEl) return;
    var esc = window.AppUtils.esc;
    var ic = window.AppIcons.icon;

    var existingBtns = navEl.querySelectorAll('[data-nav]');
    var sameStructure = existingBtns.length === navItems.length;
    if (sameStructure) {
      for (var i = 0; i < navItems.length; i++) {
        if (existingBtns[i].getAttribute('data-nav') !== navItems[i].id) {
          sameStructure = false;
          break;
        }
      }
    }

    if (sameStructure) {
      for (var j = 0; j < navItems.length; j++) {
        var it = navItems[j];
        var btn = existingBtns[j];
        btn.classList.toggle('active', it.id === activeTab);
        if (it.id === activeTab) btn.setAttribute('aria-current', 'page');
        else btn.removeAttribute('aria-current');
        var countEl = btn.querySelector('.nav-count');
        var countCls = navCountCls(it);
        if (it.count > 0) {
          if (!countEl) {
            countEl = document.createElement('span');
            btn.appendChild(countEl);
          }
          if (countEl.className !== countCls) countEl.className = countCls;
          var txt = String(it.count);
          if (countEl.textContent !== txt) countEl.textContent = txt;
        } else if (countEl) {
          countEl.parentNode.removeChild(countEl);
        }
      }
      return;
    }

    var lastGroup = null;
    navEl.innerHTML = navItems
      .map(function (it) {
        var head = '';
        if (it.group !== lastGroup) {
          lastGroup = it.group;
          head = '<div class="nav-group">' + esc(it.group) + '</div>';
        }
        return (
          head +
          '<button type="button" class="nav-item' + (it.id === activeTab ? ' active" aria-current="page' : '') + '" data-nav="' + esc(it.id) + '">' +
          ic(it.icon) +
          '<span class="nav-label">' + esc(it.label) + '</span>' +
          (it.count > 0 ? '<span class="' + navCountCls(it) + '">' + it.count + '</span>' : '') +
          '</button>'
        );
      })
      .join('');
  }

  var VIEWS = {
    dashboard: ['Dashboard', 'render', 'bind'],
    orders: ['Orders', 'render', 'bind'],
    delivery: ['Delivery', 'render', 'bind'],
    unpaid: ['Delivery', 'renderUnpaid', 'bindUnpaid'],
    completed: ['Delivery', 'renderCompleted', 'bindCompleted'],
    shipper: ['Shipper', 'render', 'bind'],
    staff_kpi: ['StaffKpi', 'render', 'bind'],
    reports: ['Reports', 'render', 'bind'],
    finance: ['Finance', 'render', 'bind'],
    leaderboard: ['Leaderboard', 'render', 'bind'],
    settings: ['Settings', 'render', 'bind']
  };

  // Vẽ view vào container. Bỏ qua nếu HTML không đổi (vd. realtime vọng lại đúng thay đổi vừa ghi)
  // để không mất trạng thái DOM và không giật trang.
  function paintView(container, tab, focusSnap, scrollX, scrollY) {
    var v = VIEWS[tab];
    var mod = v ? window.AppViews[v[0]] : null;
    var viewHtml = mod ? mod[v[1]]() : '';

    var tabChanged = lastRenderedTab !== tab;
    var firstPaint = lastRenderedTab === null;
    lastRenderedTab = tab;
    if (!tabChanged && viewHtml === lastViewHtml && container.firstChild) return;
    lastViewHtml = viewHtml;

    var activeModalCard = container.querySelector('.modal-card');
    var modalScrollTop = activeModalCard ? activeModalCard.scrollTop : 0;
    // Giữ chữ đang gõ trong modal (vd. Sửa đơn) khi dữ liệu realtime làm vẽ lại trang.
    var modalVals = {};
    container.querySelectorAll('.modal-backdrop input[id], .modal-backdrop select[id], .modal-backdrop textarea[id]').forEach(function (el) {
      modalVals[el.id] = el.value;
    });

    container.innerHTML = viewHtml;
    Object.keys(modalVals).forEach(function (id) {
      var el = document.getElementById(id);
      if (el && el.closest('.modal-backdrop')) el.value = modalVals[id];
    });
    if (tabChanged && !firstPaint) {
      container.classList.remove('page-enter');
      void container.offsetWidth;
      container.classList.add('page-enter');
    }

    if (mod) mod[v[2]](container);

    if (tabChanged) {
      window.scrollTo(0, 0);
    } else {
      window.scrollTo(scrollX, scrollY);
      var nextModalCard = container.querySelector('.modal-card');
      if (nextModalCard && modalScrollTop > 0) {
        nextModalCard.scrollTop = modalScrollTop;
      }
      restoreFocus(focusSnap);
    }
  }

  // Store phát emit theo từng dòng realtime → gom lại, vẽ tối đa 1 lần mỗi khung hình.
  function scheduleRender() {
    if (rafId) return;
    rafId = window.requestAnimationFrame(function () {
      rafId = 0;
      render();
    });
  }

  function render() {
    if (rafId) {
      window.cancelAnimationFrame(rafId);
      rafId = 0;
    }
    if (!rootEl) return;
    ensureOverlays();
    var focusSnap = captureFocus();
    var scrollX = window.scrollX || window.pageXOffset || 0;
    var scrollY = window.scrollY || window.pageYOffset || 0;

    var user = window.AppStore.getCurrentUser();
    if (!user) {
      shellMounted = false;
      lastRenderedTab = null;
      lastViewHtml = null;
      qrModal = null;
      renderQrModalOverlay();
      rootEl.innerHTML = window.AppViews.Login.render();
      window.AppViews.Login.bind(rootEl);
      restoreFocus(focusSnap);
      return;
    }

    var state = window.AppStore.getState();
    var session = window.AppStore.getSession();
    var utils = window.AppUtils;
    var esc = utils.esc;
    var ic = window.AppIcons.icon;
    var isAdmin = window.AppStore.isAdminView();
    var shiftRole = window.AppStore.getUserShiftRole(user.id);
    maybeWelcome(user);

    // Non-admin off-shift guard
    if (!isAdmin && shiftRole === 'off' && session.activeTab !== 'leaderboard' && session.activeTab !== 'staff_kpi') {
      shellMounted = false;
      lastRenderedTab = null;
      lastViewHtml = null;
      rootEl.innerHTML = window.AppViews.OffShift.render(user);
      window.AppViews.OffShift.bind(rootEl, render);
      return;
    }

    // Shipper (không phải admin) trong ca: màn riêng toàn màn hình, không sidebar/topbar.
    // Vẫn cho mở Bảng xếp hạng / Nhân sự & KPI trong khung thường (nav có mục "Màn shipper" để quay lại).
    if (!isAdmin && shiftRole === 'shipper' && session.activeTab !== 'leaderboard' && session.activeTab !== 'staff_kpi') {
      var shipRoot = rootEl.querySelector('#shipper-root');
      if (!shipRoot) {
        shellMounted = false;
        lastRenderedTab = null;
        lastViewHtml = null;
        rootEl.innerHTML = '<div class="shipper-app" id="shipper-root"></div>';
        shipRoot = rootEl.querySelector('#shipper-root');
      }
      paintView(shipRoot, 'shipper', focusSnap, scrollX, scrollY);
      return;
    }

    if (!shellMounted || !rootEl.querySelector('#page-content')) {
      mountShell();
    }

    var navItems = getNavItems(isAdmin, shiftRole);
    var activeTab = session.activeTab;
    if (!navItems.some(function (n) { return n.id === activeTab; })) {
      activeTab = navItems[0] ? navItems[0].id : 'leaderboard';
    }

    var activeNavObj = navItems.find(function (n) { return n.id === activeTab; }) || { label: state.brandName, sub: '' };
    var roleKey = isAdmin ? 'admin' : shiftRole;
    var shift = window.AppStore.getActiveShift();
    var syncInfo = window.AppStore.getSyncStatus();
    var syncCls = syncInfo.status === 'synced' ? 'sync-live' : syncInfo.status === 'error' ? 'sync-error' : 'sync-wait';
    var syncShortLabel = syncInfo.status === 'synced' ? 'Realtime' : syncInfo.status === 'error' ? 'Mất kết nối' : 'Đang đồng bộ';

    // Patch shell chrome in-place (zero flicker on sidebar & topbar)
    setMobileMenu(mobileMenuOpen);
    setText('#shell-brand-name', state.brandName);
    setText('#shell-brand-ver', 'v' + state.version);
    var avatarEl = rootEl.querySelector('#shell-user-avatar');
    avatarEl.className = 'avatar avatar-md role-' + roleKey;
    setText('#shell-user-avatar', utils.initials(user.name));
    setText('#shell-user-name', user.name);
    setText('#shell-user-role', (isAdmin ? 'Admin' : utils.roleLabel(shiftRole)) + (shift ? ' · ' + shift.name : ''));
    rootEl.querySelector('#shell-user-role').className = 'sidebar-user-role role-text-' + roleKey;
    var bandHtml = shift ? ic('clock') + '<span>' + esc(shift.name + ' · ' + shift.start + '–' + shift.end) + '</span>' : '';
    var bandEl = rootEl.querySelector('#shell-shift-band');
    if (bandEl.innerHTML !== bandHtml) bandEl.innerHTML = bandHtml;

    var previewBtn = rootEl.querySelector('#toggle-preview-member');
    if (previewBtn) {
      if (user.isAdmin) {
        previewBtn.style.display = '';
        var pv = ic('eye') + (session.previewAsMember ? ' Về chế độ Admin' : ' Xem như thành viên');
        if (previewBtn.innerHTML !== pv) previewBtn.innerHTML = pv;
      } else {
        previewBtn.style.display = 'none';
      }
    }

    updateNavInPlace(navItems, activeTab);

    setText('#topbar-title', activeNavObj.label);
    setText('#topbar-sub', activeNavObj.sub || '');

    var syncBtn = rootEl.querySelector('#manual-sync-btn');
    syncBtn.className = 'topbar-sync-btn ' + syncCls;
    syncBtn.title = syncInfo.detail + ' · Bấm để đồng bộ ngay';
    syncBtn.setAttribute('aria-label', syncShortLabel + ' · ' + syncBtn.title);
    var syncHtml = '<span class="status-dot"></span><span class="topbar-sync-label">' + esc(syncShortLabel) + '</span>';
    if (syncBtn.innerHTML !== syncHtml) syncBtn.innerHTML = syncHtml;

    setText('#topbar-clock', utils.nowTimeStr() + ' · ' + utils.formatDateVi(utils.todayIso()));

    var soundBtn = rootEl.querySelector('#toggle-sound');
    var soundHtml = ic(session.soundOn ? 'volume' : 'volumeMute');
    if (soundBtn.innerHTML !== soundHtml) soundBtn.innerHTML = soundHtml;
    soundBtn.title = session.soundOn ? 'Âm báo đơn mới: bật' : 'Âm báo đơn mới: tắt';
    soundBtn.classList.toggle('is-on', Boolean(session.soundOn));

    var notifyBtn = rootEl.querySelector('#toggle-notify');
    var notifyHtml = ic('bell');
    if (notifyBtn.innerHTML !== notifyHtml) notifyBtn.innerHTML = notifyHtml;
    notifyBtn.title = window.AppPush.label().trim();
    notifyBtn.setAttribute('aria-label', notifyBtn.title);
    notifyBtn.classList.toggle('is-on', window.AppPush.isOn());

    paintView(rootEl.querySelector('#page-content'), activeTab, focusSnap, scrollX, scrollY);
  }

  function setText(sel, txt) {
    var el = rootEl.querySelector(sel);
    if (el && el.textContent !== txt) el.textContent = txt;
  }

  // Gỡ màn chờ khi đã biết nên vẽ gì: chưa đăng nhập (màn PIN) hoặc đã tải xong dữ liệu.
  var splashGone = false;
  function hideSplash() {
    if (splashGone) return;
    var st = window.AppStore;
    if (st.isSignedIn() && !(st.isReady() && st.getCurrentUser())) return;
    splashGone = true;
    var el = document.getElementById('splash');
    if (!el) return;
    el.style.opacity = '0';
    setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 320);
  }

  var WELCOME_QUOTES = [
    'Mỗi đơn giao đúng giờ là một nụ cười được gửi đi.',
    'Ca nào cũng vui khi cả đội cùng chạy.',
    'Chậm mà chắc, đúng đơn, đúng người, đúng giờ.',
    'Một tin nhắn báo trước bằng mười lần xin lỗi sau.',
    'Hôm nay bán đắt như tôm tươi nhé.',
    'Đồ ăn ngon hơn khi được giao bằng sự nhiệt tình.',
    'Gọi khách trước khi lên, đỡ chờ cả hai bên.',
    'Kiểm lại món trước khi đi, về đỡ phải quay lại.',
    'Đội mình nhỏ nhưng có võ.',
    'Thu đủ tiền, ghi đủ đơn, cuối ca nhẹ đầu.',
    'Cười một cái rồi vào ca thôi.',
    'Đơn đầu tiên trong ca luôn mở hàng may mắn.',
    'Cẩn thận trên đường, đơn có thể chờ, bạn thì không.',
    'Làm hết sức, chơi hết mình, chia ca công bằng.'
  ];
  var ROLE_LABELS = { truong_ca: 'Trưởng ca', truc_don: 'Trực đơn', shipper: 'Shipper', off: 'Ngoài ca' };

  // Lời chào một lần ngay sau khi đăng nhập (login.js đặt cờ bb_welcome).
  function maybeWelcome(user) {
    if (sessionStorage.getItem('bb_welcome') !== '1') return;
    sessionStorage.removeItem('bb_welcome');
    var st = window.AppStore;
    var esc = window.AppUtils.esc;
    var hour = new Date().getHours();
    var hello = hour < 11 ? 'Chào buổi sáng' : hour < 14 ? 'Chào buổi trưa' : hour < 18 ? 'Chào buổi chiều' : 'Chào buổi tối';
    var role = st.isAdminView() ? 'Admin' : ROLE_LABELS[st.getUserShiftRole(user.id)] || '';
    var shift = st.getActiveShift();
    var quote = WELCOME_QUOTES[Math.floor(Math.random() * WELCOME_QUOTES.length)];
    var el = document.createElement('div');
    el.className = 'welcome-backdrop';
    el.innerHTML =
      '<div class="welcome-card" role="dialog" aria-label="Lời chào">' +
      '<img src="./assets/logo.svg" alt="" class="welcome-logo" />' +
      '<div class="welcome-hello">' + hello + ',</div>' +
      '<div class="welcome-name">' + esc(user.name) + '</div>' +
      '<div class="welcome-meta">' + esc([shift && shift.name, role].filter(Boolean).join(' · ')) + '</div>' +
      '<p class="welcome-quote">“' + esc(quote) + '”</p>' +
      '<button type="button" class="btn btn-primary btn-lg btn-block">Vào ca</button>' +
      '</div>';
    function close() {
      el.classList.add('welcome-leave');
      setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 220);
    }
    el.addEventListener('click', close);
    document.body.appendChild(el);
    setTimeout(close, 6000);
  }

  function init() {
    rootEl = document.getElementById('root');
    window.AppStore.subscribe(hideSplash);
    // Mạng chậm/lỗi: không giữ màn chờ quá 8 giây.
    setTimeout(function () {
      var el = document.getElementById('splash');
      splashGone = true;
      if (el && el.parentNode) el.parentNode.removeChild(el);
    }, 8000);
    ensureOverlays();
    window.AppStore.subscribe(scheduleRender);
    render();
    hideSplash();
    // Trang chỉ vẽ lại khi dữ liệu đổi, nên tự cập nhật đồng hồ và vẽ lại khi sang ca mới.
    var lastShiftId = window.AppStore.getActiveShift().id;
    setInterval(function () {
      var clock = rootEl.querySelector('#topbar-clock');
      if (clock) clock.textContent = window.AppUtils.nowTimeStr() + ' · ' + window.AppUtils.formatDateVi(window.AppUtils.todayIso());
      var shiftId = window.AppStore.getActiveShift().id;
      if (shiftId !== lastShiftId) {
        lastShiftId = shiftId;
        render();
      }
    }, 20000);
  }

  document.addEventListener('DOMContentLoaded', init);

  return {
    render: render,
    toast: toast,
    openQrModal: openQrModal
  };
})();
