-- Stage advance records and season snapshots.
-- Start from today; no backfill. Reuses the SendRecord stamp/queue/sync pattern.

create table if not exists stage_records (
  id text primary key,
  field_id text not null,
  varietal_id text,
  season integer not null,
  from_stage text,
  to_stage text not null,
  advanced_at timestamptz not null,
  author_user_id text,
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index if not exists stage_records_field_idx on stage_records (field_id);
create index if not exists stage_records_varietal_idx on stage_records (varietal_id);

create table if not exists season_snapshots (
  id text primary key,
  field_id text not null,
  varietal_id text,
  season integer not null,
  kind text not null check (kind in ('stage', 'season_close')),
  stage text,
  taken_at timestamptz not null,
  author_user_id text,
  payload jsonb not null,
  updated_at timestamptz not null default now()
);

create index if not exists season_snapshots_field_idx on season_snapshots (field_id);
create index if not exists season_snapshots_varietal_season_idx on season_snapshots (varietal_id, season);
