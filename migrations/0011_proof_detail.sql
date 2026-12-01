-- Extra proof columns. Forward only. No personal data.

alter table write_events add column if not exists category text not null default '';
alter table write_events add column if not exists work_date text not null default '';
alter table write_events add column if not exists hours double precision;
alter table write_events add column if not exists target text not null default '';
