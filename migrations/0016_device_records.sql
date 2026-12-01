-- Device Plan, lab, and stock settings. Additive only. Nothing older is altered or dropped.

create table if not exists device_records (
  store text not null,
  id text not null,
  field_id text not null default '',
  body jsonb not null,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  user_id text not null default '',
  device_id text not null default '',
  primary key (store, id)
);

create index if not exists device_records_store_idx on device_records (store);

create table if not exists device_snapshots (
  id text primary key,
  device_id text not null,
  user_id text not null default '',
  taken_at timestamptz not null default now(),
  bytes int not null default 0,
  keys jsonb not null
);

create table if not exists lab_files (
  report_id text primary key,
  file_name text not null default '',
  data text not null,
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
