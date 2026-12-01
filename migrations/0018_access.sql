-- Removed members stay on the book. Editor requests are a separate row.

alter table members add column if not exists removed_at timestamptz;

create table if not exists access_requests (
  user_id text primary key,
  display_name text not null default '',
  email text not null default '',
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined')),
  created_at timestamptz not null default now(),
  decided_by text,
  decided_at timestamptz
);
