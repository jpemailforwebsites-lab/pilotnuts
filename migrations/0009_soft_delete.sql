-- Soft delete and who-saved columns. Forward only. No hard deletes of farm rows.

alter table fields add column if not exists user_id text not null default '';

alter table vine_marks add column if not exists user_id text not null default '';
alter table vine_marks add column if not exists deleted_at timestamptz;

alter table labor_revs add column if not exists user_id text not null default '';
alter table labor_revs add column if not exists deleted_at timestamptz;
alter table labor_revs add column if not exists category text not null default '';
alter table labor_revs add column if not exists work_date date;
alter table labor_revs add column if not exists varietal_id text not null default '';
alter table labor_revs add column if not exists valve_id text not null default '';
