-- G-1: one legacy farm, and a farm_id on every farm-owned row.
-- Additive and idempotent. Safe on live data: no grower row is deleted,
-- updated, or rewritten. Postgres fills the new column from the default.
-- No primary key is changed. Writers do not stamp farm_id yet (G-2).
-- The default stays 'farm-legacy' until G-2 drops it, so new rows keep
-- landing in the current book. G-2 will change keys to include farm_id
-- (device_records (farm_id, store, id), members (farm_id, user_id),
-- invites (farm_id, email), access_requests (farm_id, user_id),
-- settings per farm) and then drop these defaults.
--
-- Owner of farm-legacy is resolved at apply time, not hardcoded:
--   1. book_owner.user_id, if that runtime table exists and has a row
--   2. else the earliest active members row with role in ('admin', 'owner')
--      (order by created_at asc, user_id asc). The one book is settings id = 1.
--   3. else null (empty preview / test DB). owner_user_id is nullable so
--      this migration never fails on an empty book.
-- Name comes from settings.farm_name, or 'Farm' if that is blank.
-- Paid is true.
-- Stored member roles are left as they are (viewer / editor / admin).
-- A stored 'owner' is accepted in the fallback; the check constraint
-- still only allows viewer/editor/admin. Admin folds into Owner in G-2.

create table if not exists farms (
  id text primary key,
  name text not null default '',
  owner_user_id text,
  paid boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists farms_owner_idx on farms (owner_user_id);

do $$
declare
  owner_id text;
  farm_label text;
begin
  if to_regclass('public.book_owner') is not null then
    select user_id into owner_id from book_owner limit 1;
  end if;

  if owner_id is null then
    select user_id into owner_id
      from members
     where removed_at is null
       and role in ('admin', 'owner')
     order by created_at asc, user_id asc
     limit 1;
  end if;

  select coalesce(nullif(trim(farm_name), ''), 'Farm')
    into farm_label
    from settings
   where id = 1;

  if farm_label is null then
    farm_label := 'Farm';
  end if;

  insert into farms (id, name, owner_user_id, paid)
  values ('farm-legacy', farm_label, owner_id, true)
  on conflict (id) do nothing;
end $$;

alter table fields add column if not exists farm_id text not null default 'farm-legacy';
alter table members add column if not exists farm_id text not null default 'farm-legacy';
alter table invites add column if not exists farm_id text not null default 'farm-legacy';
alter table share_links add column if not exists farm_id text not null default 'farm-legacy';
alter table access_requests add column if not exists farm_id text not null default 'farm-legacy';
alter table settings add column if not exists farm_id text not null default 'farm-legacy';
alter table stock_records add column if not exists farm_id text not null default 'farm-legacy';
alter table send_records add column if not exists farm_id text not null default 'farm-legacy';
alter table device_records add column if not exists farm_id text not null default 'farm-legacy';
alter table device_snapshots add column if not exists farm_id text not null default 'farm-legacy';
alter table lab_files add column if not exists farm_id text not null default 'farm-legacy';
alter table stage_records add column if not exists farm_id text not null default 'farm-legacy';
alter table season_snapshots add column if not exists farm_id text not null default 'farm-legacy';
alter table applied_ops add column if not exists farm_id text not null default 'farm-legacy';

alter table invites add column if not exists sent_at timestamptz;
alter table invites add column if not exists send_error text;

create index if not exists fields_farm_idx on fields (farm_id);
create index if not exists members_farm_idx on members (farm_id);
create index if not exists invites_farm_idx on invites (farm_id);
create index if not exists share_links_farm_idx on share_links (farm_id);
create index if not exists access_requests_farm_idx on access_requests (farm_id);
create index if not exists settings_farm_idx on settings (farm_id);
create index if not exists stock_records_farm_idx on stock_records (farm_id);
create index if not exists send_records_farm_idx on send_records (farm_id);
create index if not exists device_records_farm_idx on device_records (farm_id);
create index if not exists device_snapshots_farm_idx on device_snapshots (farm_id);
create index if not exists lab_files_farm_idx on lab_files (farm_id);
create index if not exists stage_records_farm_idx on stage_records (farm_id);
create index if not exists season_snapshots_farm_idx on season_snapshots (farm_id);
create index if not exists applied_ops_farm_idx on applied_ops (farm_id);
