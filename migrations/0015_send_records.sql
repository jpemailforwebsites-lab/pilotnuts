-- Signed-in sends. One row per send id. A field snapshot must not replace these.

create table if not exists send_records (
  id text primary key,
  field_id text not null,
  kind text not null check (kind in ('soil', 'foliar')),
  body jsonb not null,
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index if not exists send_records_field_idx on send_records (field_id);
