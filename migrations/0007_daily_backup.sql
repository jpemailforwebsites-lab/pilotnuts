-- Daily copies of vine marks and labor. Forward only. Does not change farm rows.

create table if not exists field_backups (
  field_id text not null,
  day date not null,
  states jsonb not null,
  labor jsonb not null,
  created_at timestamptz not null default now(),
  primary key (field_id, day)
);

create index if not exists field_backups_day_idx on field_backups (day);

-- Per-cell and per-labor clocks. Newest write wins. Hours stay exact (float8).
create table if not exists vine_marks (
  field_id text not null,
  row_n int not null,
  vine_n int not null,
  state text not null,
  updated_at timestamptz not null,
  primary key (field_id, row_n, vine_n)
);

create table if not exists labor_revs (
  entry_id text primary key,
  field_id text not null,
  hours double precision not null,
  updated_at timestamptz not null
);
