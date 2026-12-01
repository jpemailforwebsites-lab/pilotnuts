-- MP-1: append-only owner audit. One row per successful owner view of /master.
create table if not exists owner_audit (
  id bigserial primary key,
  at timestamptz not null default now(),
  user_id text not null,
  action text not null,
  path text not null,
  detail jsonb not null default '{}'::jsonb
);

create or replace function owner_audit_append_only() returns trigger as $$
begin
  raise exception 'owner_audit is append-only';
end;
$$ language plpgsql;

drop trigger if exists owner_audit_no_change on owner_audit;
create trigger owner_audit_no_change
  before update or delete on owner_audit
  for each row execute function owner_audit_append_only();

drop trigger if exists owner_audit_no_truncate on owner_audit;
create trigger owner_audit_no_truncate
  before truncate on owner_audit
  for each statement execute function owner_audit_append_only();
