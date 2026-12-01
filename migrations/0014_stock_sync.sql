-- Signed-in stock. Append-only movements, lots, and bottles. Nothing removed from older tables.

create table if not exists stock_records (
  id text primary key,
  kind text not null check (kind in ('movement', 'lot', 'bottle')),
  body jsonb not null,
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index if not exists stock_records_kind_idx on stock_records (kind);
