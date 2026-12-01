alter table settings alter column labor_season_start set default '01-01';
update settings set labor_season_start = '01-01' where labor_season_start = '03-01';
