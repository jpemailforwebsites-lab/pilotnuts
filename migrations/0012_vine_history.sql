-- Vine marks keep every version. The current row is deleted_at null.
-- Older vacant rows used deleted_at as a flag. They are still the current state.

update vine_marks set deleted_at = null where deleted_at is not null;

alter table vine_marks drop constraint if exists vine_marks_pkey;

alter table vine_marks add column id bigint;

create sequence if not exists vine_marks_id_seq;

update vine_marks set id = nextval('vine_marks_id_seq') where id is null;

alter table vine_marks alter column id set default nextval('vine_marks_id_seq');

alter table vine_marks alter column id set not null;

alter sequence vine_marks_id_seq owned by vine_marks.id;

alter table vine_marks add primary key (id);

create unique index if not exists vine_marks_current_idx
  on vine_marks (field_id, row_n, vine_n)
  where deleted_at is null;
