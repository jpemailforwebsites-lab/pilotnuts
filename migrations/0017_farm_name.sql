-- Farm name is stored for later account screens. No other column changes.

alter table settings add column if not exists farm_name text not null default '';
