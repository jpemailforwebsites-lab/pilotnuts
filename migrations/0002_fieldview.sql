-- FieldView book: shared fields, roles, and an idempotent op log.

create table if not exists members (
  user_id text primary key,
  role text not null check (role in ('editor', 'viewer')),
  display_name text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists settings (
  id int primary key check (id = 1),
  timezone text not null default 'America/Phoenix',
  area_unit text not null default 'acres',
  volume_unit text not null default 'gal',
  temp_unit text not null default 'F',
  length_unit text not null default 'ft',
  water_season_start text not null default '01-01',
  labor_season_start text not null default '01-01',
  headland_ft double precision not null default 12
);

insert into settings (id) values (1) on conflict (id) do nothing;

create table if not exists fields (
  id text primary key,
  name text not null,
  is_sample boolean not null default false,
  version int not null default 1,
  deleted_at timestamptz,
  doc jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists applied_ops (
  op_id text primary key,
  field_id text not null,
  actor_id text not null,
  actor_name text not null default '',
  op_type text not null,
  base_version int not null,
  version_after int,
  touched jsonb not null default '[]'::jsonb,
  structural boolean not null default false,
  status text not null check (status in ('applied', 'rejected')),
  reason text,
  summary text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists applied_ops_field_idx
  on applied_ops (field_id, version_after);
