# BaBayBite — Quản lý bán hàng & Giao nhận (GQTDD2627)

Ứng dụng web tĩnh quản lý bán hàng nội bộ (`Trực đơn`), điều phối giao nhận (`Shipper`), ca trực, KPI và báo cáo. Chạy trên GitHub Pages, dữ liệu dùng chung qua Supabase (Postgres + Realtime).

## Điểm nghiệp vụ chính
- **Không có role Pha chế:** không có màn KDS, không có trạng thái `Đang pha` / `Sẵn sàng`.
- **Trực đơn phân công trực tiếp Shipper.** Shipper chỉ xác nhận `Đã giao hàng và thu tiền` hoặc `Đã giao hàng và chưa thu tiền`. Đơn chưa thu tiền có mục riêng kèm nút `Đã thu`.
- **Chỉ thanh toán qua VietQR / chuyển khoản.** Mã VietQR được tạo động theo tổng tiền của đơn.

## Kiến trúc dữ liệu (v3)
- Mỗi loại dữ liệu là một bảng riêng: `orders`, `products`, `staff`, `config`, `logs`. Mọi thay đổi được đẩy tức thì tới mọi máy qua **Supabase Realtime**.
- **Mã đơn** (`ĐH` + số) do database cấp nên không trùng giữa các máy.
- **Tồn kho** do trigger trong database tự trừ/hoàn khi tạo, huỷ hoặc xoá đơn.
- **Đăng nhập như năm ngoái:** mỗi người 1 tài khoản (tên đăng nhập + PIN 4 số) do Admin cấp trong **Cài đặt → Nhân sự**. Đăng nhập 1 lần, máy nhớ phiên cho tới khi bấm Đăng xuất.
- **Bảo mật:** mỗi tài khoản là 1 user Supabase Auth; PIN được băm, không lưu ở máy khách. Chỉ thành viên **đang hoạt động** mới đọc/ghi được dữ liệu. Khoá tài khoản thì người đó mất quyền ngay. Chỉ Admin được cấp tài khoản, đổi PIN và sửa danh sách nhân sự.
- **Phân quyền theo ca** (Trưởng ca / Trực đơn / Shipper) chỉ nằm ở giao diện: thành viên biết dùng DevTools vẫn sửa được đơn, sản phẩm, cấu hình.

## Dựng project Supabase mới (làm 1 lần)
1. Tạo project mới tại https://supabase.com (region **Singapore**).
2. **SQL Editor:** mở [`supabase/schema.sql`](supabase/schema.sql), đổi PIN `'0000'` của admin ở cuối file, rồi **Run**. Chạy lại file sau mỗi lần cập nhật code vẫn an toàn.
3. **Authentication → Sign In / Providers → Email:** **tắt "Allow new users to sign up"** (tài khoản chỉ do Admin cấp trong app).
4. **Settings → API Keys:** copy *Project URL* và *Publishable key*, dán vào đầu [`js/store.js`](js/store.js) (`SUPABASE_URL`, `SUPABASE_KEY`).
5. Mở app, đăng nhập `admin` + PIN vừa đặt. Vào **Cài đặt** để cấp tài khoản cho từng thành viên (mỗi người 1 PIN riêng, **không dùng ngày sinh**), thêm sản phẩm, tài khoản VietQR và lịch ca.

## Thông báo lên điện thoại (Web Push, tuỳ chọn)
Báo **đơn mới** cho Trưởng ca + Trực đơn đang trong ca, **đơn được giao** cho đúng Shipper, và **nhắc trước 30 phút** với đơn có giờ hẹn. Không ai trong ca thì báo Admin.
1. Deploy Edge Function: `supabase functions deploy push-notify --no-verify-jwt` (code ở [`supabase/functions/push-notify`](supabase/functions/push-notify/index.ts)). Hàm tự tạo khoá VAPID ở lần gọi đầu và cất trong Vault.
2. **SQL Editor:** mở [`supabase/push.sql`](supabase/push.sql), sửa URL `push_function_url` thành URL project của bạn, rồi **Run**.
3. Mỗi người bấm **Bật thông báo** trên thanh trên cùng. **iPhone (iOS 16.4+):** phải mở bằng Safari → Chia sẻ → *Thêm vào MH chính*, rồi mở app từ biểu tượng đó mới bật được. Android: dùng Chrome là được.
4. Đăng xuất thì máy đó thôi nhận thông báo của người vừa thoát; người đăng nhập sau trên cùng máy tự nhận thay.

## Cấu trúc dự án
- `index.html`, `styles.css`: giao diện (tinh chỉnh theo [unslop](https://github.com/heydamir/unslop) của [@heydamir](https://x.com/heydamir), CC BY 4.0).
- `js/vendor/supabase-*.js`: thư viện supabase-js ghim cố định phiên bản, không tải từ CDN để tránh app trắng màn hình khi CDN đổi bản.
- `js/store.js`: tải dữ liệu, ghi theo từng dòng, nhận realtime, đăng nhập.
- `js/data.js`: cấu hình mặc định (ca, phí ship, điểm lấy hàng…).
- `js/views/*`, `js/app.js`: các màn hình.
- `supabase/schema.sql`: bảng, trigger tồn kho, RPC đăng nhập PIN, RLS, realtime.
- `supabase/push.sql`, `supabase/functions/push-notify`, `sw.js`, `js/push.js`, `manifest.webmanifest`: thông báo lên điện thoại.
- `js/views/finance.js`, `supabase/finance.sql`: màn **Tài chính & P/L**, chỉ Admin (database chặn bằng RLS). Không ghi số liệu thật vào repo vì repo công khai.
- `tests/finance.test.mjs`: kiểm tra công thức P/L. Chạy bằng `node tests/finance.test.mjs`.
- `tests/store.test.mjs`: kiểm tra logic `store.js` với Supabase giả. Chạy bằng `node tests/store.test.mjs`.
