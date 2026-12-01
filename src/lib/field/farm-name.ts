import { DEFAULT_SETTINGS, type BookSettings } from "./types.ts";

/** Trimmed, at most 60 characters. Missing or non-text reads as "". */
export function cleanFarmName(value: unknown): string {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  return trimmed.length > 60 ? trimmed.slice(0, 60) : trimmed;
}

export type SettingsRow = {
  timezone?: string | null;
  area_unit?: string | null;
  volume_unit?: string | null;
  temp_unit?: string | null;
  length_unit?: string | null;
  water_season_start?: string | null;
  labor_season_start?: string | null;
  headland_ft?: number | null;
  farm_name?: string | null;
};

/** One settings row, including books saved before farm_name existed. */
export function settingsFromRow(row: SettingsRow | null | undefined): BookSettings {
  if (!row) return { ...DEFAULT_SETTINGS };
  return {
    timezone: row.timezone || DEFAULT_SETTINGS.timezone,
    areaUnit: row.area_unit === "ha" ? "ha" : "acres",
    volumeUnit: row.volume_unit === "L" ? "L" : "gal",
    tempUnit: row.temp_unit === "C" ? "C" : "F",
    lengthUnit: row.length_unit === "m" ? "m" : "ft",
    waterSeasonStart: row.water_season_start || "01-01",
    laborSeasonStart: row.labor_season_start || "01-01",
    headlandFt: Number(row.headland_ft),
    farmName: cleanFarmName(row.farm_name),
  };
}
