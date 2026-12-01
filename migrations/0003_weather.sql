-- Daily weather cache per field. Grid values only; gauge readings live on the field document.

create table if not exists weather_days (
  field_id text not null,
  date date not null,
  tmax_f double precision,
  tmin_f double precision,
  precip_in double precision,
  et0_mm double precision,
  humidity_pct double precision,
  rain_chance_pct double precision,
  wind_mph double precision,
  source text not null default 'open-meteo',
  primary key (field_id, date)
);

create table if not exists weather_meta (
  field_id text primary key,
  point_key text not null,
  label text not null default '',
  current_f double precision,
  stations jsonb not null default '[]'::jsonb,
  fetched_at timestamptz not null default now()
);
