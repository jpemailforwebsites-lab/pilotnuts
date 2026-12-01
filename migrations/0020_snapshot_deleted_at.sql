-- DQ-1: a stepped-back stage marks its snapshot undone. Additive; no row is changed or deleted.
alter table season_snapshots add column if not exists deleted_at timestamptz;
