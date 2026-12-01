-- Viewer, Editor, and Admin. Invites pre-approve an email before that person signs in.

alter table members add column if not exists email text not null default '';

do $$
declare r record;
begin
  for r in
    select conname from pg_constraint
    where conrelid = 'members'::regclass and contype = 'c'
  loop
    execute format('alter table members drop constraint %I', r.conname);
  end loop;
end $$;

alter table members add constraint members_role_check check (role in ('viewer', 'editor', 'admin'));

update members set role = 'admin'
where user_id = (
  select user_id from members
  where role in ('editor', 'admin')
  order by created_at asc
  limit 1
)
and not exists (select 1 from members where role = 'admin');

create table if not exists invites (
  email text primary key,
  role text not null check (role in ('viewer', 'editor', 'admin')),
  created_at timestamptz not null default now()
);
