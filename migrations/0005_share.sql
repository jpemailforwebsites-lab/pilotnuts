-- View-only share links. The role is always viewer; the link cannot grant Editor or Admin.

create table if not exists share_links (
  token text primary key,
  created_at timestamptz not null default now()
);
