-- Projects and extended labor metadata. Forward only. Safe on live data.
alter table labor_revs add column if not exists project_id text not null default '';
alter table labor_revs add column if not exists project_name text not null default '';
alter table write_events add column if not exists project_name text not null default '';
