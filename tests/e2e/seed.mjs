// Dữ liệu mẫu cho thử nghiệm nhiều vai (chỉ dùng với tests/e2e/server.mjs, không đưa lên Supabase thật).
// Tài khoản thử (tên đăng nhập / PIN):
//   admin / 9000   Admin
//   tc    / 1001   Trưởng ca
//   td    / 1002   Trực đơn
//   sp1   / 1003   Shipper 1
//   sp2   / 1004   Shipper 2
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function seed() {
  const staff = [
    ['st-admin', 'admin', 'Admin Thử', true, '9000'],
    ['st-tc', 'tc', 'Trưởng Ca Thử', false, '1001'],
    ['st-td', 'td', 'Trực Đơn Thử', false, '1002'],
    ['st-sp1', 'sp1', 'Shipper Một', false, '1003'],
    ['st-sp2', 'sp2', 'Shipper Hai', false, '1004']
  ].map(([id, username, name, isAdmin, pin], i) => ({
    id, username, name, is_admin: isAdmin, active: true, tg_chat_id: '',
    created_at: `2026-01-01T00:00:0${i}Z`, auth_id: 'uid-' + username, pin
  }));

  const products = [
    ['p-tra', 'Trà bí đao', 'cat-drink', 15000, 20],
    ['p-nuoc', 'Nước suối', 'cat-drink', 8000, 30],
    ['p-banh', 'Bánh tráng trộn', 'cat-snack', 20000, 15],
    ['p-milo', 'Milo', 'cat-drink', 20000, 20],
    ['p-quy', 'Bánh quy que', 'cat-snack', 15000, 20]
  ].map(([id, name, categoryId, price, stock], i) => ({
    id, name, category_id: categoryId, price, stock, visible: true, created_at: `2026-01-01T00:00:0${i}Z`
  }));

  // Lịch: mọi ca hôm nay và ngày mai, để test lúc nào cũng có ca đang chạy.
  const slot = { truong_ca: ['st-tc'], truc_don: ['st-td'], shipper: ['st-sp1', 'st-sp2'] };
  const day = Object.fromEntries(['ca1', 'ca2', 'ca3', 'ca4', 'ca5'].map((c) => [c, slot]));
  const today = new Date();
  const tomorrow = new Date(today.getTime() + 86400000);
  const config = [
    { key: 'settings', value: { bankId: 'MB', accountNo: '0000000000', accountName: 'CLB THU NGHIEM', shipBonusPerOrder: 2000 } },
    { key: 'schedule:' + iso(today), value: day },
    { key: 'schedule:' + iso(tomorrow), value: day }
  ];

  // Số bịa để thử màn Tài chính & P/L.
  const finance_items = [
    ['milo', 'product', { name: 'Milo', unit: 'Cốc', qty: 100, price: 20000 }],
    ['banh_quy', 'product', { name: 'Bánh quy que', unit: 'Gói', qty: 100, price: 15000 }],
    ['fc-1', 'material', { name: 'Bột milo', amount: 800000, by: 'even', targets: ['milo'] }],
    ['fc-2', 'material', { name: 'Bánh quy', amount: 600000, by: 'even', targets: ['banh_quy'] }],
    ['fc-3', 'marketing', { name: 'Tờ rơi', amount: 350000, by: 'revenue', targets: [] }]
  ].map(([id, kind, data], sort) => ({ id, kind, data, sort }));

  return { staff, products, orders: [], config, logs: [], chat_messages: [], chat_reads: [], finance_items };
}
