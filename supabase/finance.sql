-- Tài chính & P/L (chỉ Admin). Chạy SAU schema.sql (cần is_admin). Chạy lại vẫn an toàn, không xoá dữ liệu.
-- Không để số liệu thật trong file này: repo và GitHub Pages là công khai.
--
-- kind = 'product': data { name, unit, qty, price } (kế hoạch bán), id = mã món trong AppUtils.STAFF_KPI_TARGETS
-- kind còn lại   : data { name, amount, by, targets, periods, note } (một khoản chi, xem js/views/finance.js)

create table if not exists public.finance_items (
  id          text primary key,
  kind        text not null check (kind in ('product', 'material', 'packaging', 'marketing', 'invest', 'ops')),
  data        jsonb not null check (jsonb_typeof(data) = 'object'),
  sort        integer not null default 0,
  updated_at  timestamptz not null default now()
);

-- Không thêm vào realtime và không để trong bảng config: cả hai đều mở cho mọi thành viên.
alter table public.finance_items enable row level security;
drop policy if exists finance_admin on public.finance_items;
create policy finance_admin on public.finance_items for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
revoke all on public.finance_items from anon, authenticated;
grant select, insert, update, delete on public.finance_items to authenticated;
