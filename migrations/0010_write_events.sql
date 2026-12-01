-- Public proof log and the device that saved a row. Forward only.

create table if not exists write_events (
  id bigserial primary key,
  at timestamptz not null default now(),
  kind text not null,
  field_id text not null default '',
  count double precision not null default 0,
  user_hash text not null default '',
  device text not null default '',
  device_id text not null default '',
  via text not null default 'online',
  queued_at timestamptz,
  result text not null default 'ok'
);

create index if not exists write_events_recent_idx on write_events (at desc, id desc);

alter table vine_marks add column if not exists device_id text not null default '';
alter table labor_revs add column if not exists device_id text not null default '';
alter table fields add column if not exists device_id text not null default '';
