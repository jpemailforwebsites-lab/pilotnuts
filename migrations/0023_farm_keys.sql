-- G-2: composite keys, settings per farm, allow stored 'owner',
-- and drop the farm-legacy defaults so a forgotten farm_id fails
-- loudly instead of filing into Jordin's farm.
-- Idempotent. Safe on live data: no grower row is deleted, updated,
-- or rewritten. Only constraints, indexes, and column defaults change.
-- Primary keys become:
--   members (farm_id, user_id)
--   invites (farm_id, email)
--   access_requests (farm_id, user_id)
--   device_records (farm_id, store, id)
--   settings (farm_id)
-- Other tagged tables keep their existing keys and must have farm_id
-- stamped by writers. Foreign keys to farms(id) are added last.
-- Stored member roles are left as they are (viewer / editor / admin).
-- The check constraint also allows 'owner' so new farms can insert it.
-- Admin folds into Owner at read time (G-2 app code), not here.

do $$
declare
  r record;
begin
  -- members: PK (farm_id, user_id)
  if not exists (
    select 1
      from pg_index i
      join pg_class c on c.oid = i.indrelid
      join pg_attribute a on a.attrelid = c.oid and a.attnum = any(i.indkey)
     where c.relname = 'members' and i.indisprimary and a.attname = 'farm_id'
  ) then
    select conname into r
      from pg_constraint
     where conrelid = 'members'::regclass and contype = 'p';
    if found then
      execute format('alter table members drop constraint %I', r.conname);
    end if;
    alter table members add primary key (farm_id, user_id);
  end if;

  -- invites: PK (farm_id, email)
  if not exists (
    select 1
      from pg_index i
      join pg_class c on c.oid = i.indrelid
      join pg_attribute a on a.attrelid = c.oid and a.attnum = any(i.indkey)
     where c.relname = 'invites' and i.indisprimary and a.attname = 'farm_id'
  ) then
    select conname into r
      from pg_constraint
     where conrelid = 'invites'::regclass and contype = 'p';
    if found then
      execute format('alter table invites drop constraint %I', r.conname);
    end if;
    alter table invites add primary key (farm_id, email);
  end if;

  -- access_requests: PK (farm_id, user_id)
  if not exists (
    select 1
      from pg_index i
      join pg_class c on c.oid = i.indrelid
      join pg_attribute a on a.attrelid = c.oid and a.attnum = any(i.indkey)
     where c.relname = 'access_requests' and i.indisprimary and a.attname = 'farm_id'
  ) then
    select conname into r
      from pg_constraint
     where conrelid = 'access_requests'::regclass and contype = 'p';
    if found then
      execute format('alter table access_requests drop constraint %I', r.conname);
    end if;
    alter table access_requests add primary key (farm_id, user_id);
  end if;

  -- device_records: PK (farm_id, store, id)
  if not exists (
    select 1
      from pg_index i
      join pg_class c on c.oid = i.indrelid
      join pg_attribute a on a.attrelid = c.oid and a.attnum = any(i.indkey)
     where c.relname = 'device_records' and i.indisprimary and a.attname = 'farm_id'
  ) then
    select conname into r
      from pg_constraint
     where conrelid = 'device_records'::regclass and contype = 'p';
    if found then
      execute format('alter table device_records drop constraint %I', r.conname);
    end if;
    alter table device_records add primary key (farm_id, store, id);
  end if;

  -- settings: drop the id primary key and the check (id = 1).
  -- The id column stays (existing values untouched, default 1, no longer
  -- unique) so a second farm can have its own settings row. PK is farm_id.
  if not exists (
    select 1
      from pg_index i
      join pg_class c on c.oid = i.indrelid
      join pg_attribute a on a.attrelid = c.oid and a.attnum = any(i.indkey)
     where c.relname = 'settings' and i.indisprimary and a.attname = 'farm_id'
  ) then
    for r in
      select conname
        from pg_constraint
       where conrelid = 'settings'::regclass
         and (
           contype = 'p'
           or (contype = 'c' and pg_get_constraintdef(oid) ilike '%id = 1%')
           or (contype = 'u' and pg_get_constraintdef(oid) ilike '%(id)%'
               and pg_get_constraintdef(oid) not ilike '%farm_id%')
         )
    loop
      execute format('alter table settings drop constraint %I', r.conname);
    end loop;
    alter table settings add primary key (farm_id);
  end if;
end $$;

alter table members drop constraint if exists members_role_check;
alter table members add constraint members_role_check
  check (role in ('viewer', 'editor', 'admin', 'owner'));

alter table fields alter column farm_id drop default;
alter table members alter column farm_id drop default;
alter table invites alter column farm_id drop default;
alter table share_links alter column farm_id drop default;
alter table access_requests alter column farm_id drop default;
alter table settings alter column farm_id drop default;
alter table stock_records alter column farm_id drop default;
alter table send_records alter column farm_id drop default;
alter table device_records alter column farm_id drop default;
alter table device_snapshots alter column farm_id drop default;
alter table lab_files alter column farm_id drop default;
alter table stage_records alter column farm_id drop default;
alter table season_snapshots alter column farm_id drop default;
alter table applied_ops alter column farm_id drop default;

do $$
declare
  r record;
  stmt text;
begin
  for r in
    select * from (values
      ('fields_farm_fk',            'fields',            'farm_id'),
      ('members_farm_fk',           'members',           'farm_id'),
      ('invites_farm_fk',           'invites',           'farm_id'),
      ('share_links_farm_fk',       'share_links',       'farm_id'),
      ('access_requests_farm_fk',   'access_requests',   'farm_id'),
      ('settings_farm_fk',          'settings',          'farm_id'),
      ('stock_records_farm_fk',     'stock_records',     'farm_id'),
      ('send_records_farm_fk',      'send_records',      'farm_id'),
      ('device_records_farm_fk',    'device_records',    'farm_id'),
      ('device_snapshots_farm_fk',  'device_snapshots',  'farm_id'),
      ('lab_files_farm_fk',         'lab_files',         'farm_id'),
      ('stage_records_farm_fk',     'stage_records',     'farm_id'),
      ('season_snapshots_farm_fk',  'season_snapshots',  'farm_id'),
      ('applied_ops_farm_fk',       'applied_ops',       'farm_id')
    ) as t(conname, table_name, col)
  loop
    if not exists (
      select 1 from pg_constraint
       where conname = r.conname
    ) then
      stmt := format(
        'alter table %I add constraint %I foreign key (%I) references farms(id)',
        r.table_name, r.conname, r.col
      );
      execute stmt;
    end if;
  end loop;
end $$;
