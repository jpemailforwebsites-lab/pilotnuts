-- Years already filled from the Open-Meteo archive, per field location.
-- Renumbered from the duplicate 0004 so the book is 0001…0008 with no repeated numbers.
-- A database that already applied the old name drops that bookkeeping row. The table is unchanged.

create table if not exists weather_archive (
  field_id text not null,
  year integer not null,
  point_key text not null,
  through_date date not null,
  primary key (field_id, year)
);

delete from _migrations where name = '0004_weather_archive.sql';
