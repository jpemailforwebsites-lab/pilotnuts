import { lookupZip } from "./geo.ts";
import type { FieldDoc, Op, WeatherPoint } from "./types.ts";

/** Field setup Done. Same place ops as the screen, and never a lat/lon patch. */
export function fieldSetupDoneOps(
  before: FieldDoc,
  draft: { name: string; zip: string | null; weatherPoint: WeatherPoint | null },
): Op[] {
  const ops: Op[] = [];
  const name = draft.name.trim();
  const zip = (draft.zip ?? "").trim() || null;
  const patch: { name?: string; weatherZip?: string | null } = {};
  if (name && name !== before.name) patch.name = name;
  if (zip !== (before.weatherZip ?? null)) patch.weatherZip = zip;
  if (Object.keys(patch).length > 0) {
    ops.push({
      id: `meta-${before.id}`,
      fieldId: before.id,
      type: "field.meta",
      baseVersion: before.version,
      patch,
    });
  }
  const point = draft.weatherPoint;
  if (point && JSON.stringify(point) !== JSON.stringify(before.weatherPoint)) {
    ops.push({
      id: `wx-${before.id}`,
      fieldId: before.id,
      type: "weather.point",
      baseVersion: before.version,
      point,
    });
  }
  return ops;
}

/** New field place. Lat/lon come only from the ZIP lookup. The station pick is weather only. */
export async function newFieldCreateOps(
  template: FieldDoc | null,
  input: { name: string; zip: string | null; weatherPoint: WeatherPoint | null },
): Promise<{ ops: Op[]; lat: number | null; lon: number | null }> {
  const zip = (input.zip ?? "").trim();
  let lat: number | null = null;
  let lon: number | null = null;
  if (/^\d{5}$/.test(zip)) {
    const looked = await lookupZip(zip);
    if (looked && Number.isFinite(looked.lat) && Number.isFinite(looked.lon)) {
      lat = looked.lat;
      lon = looked.lon;
    }
  }
  const point = input.weatherPoint ?? { kind: "grid" as const };
  const fieldId = template?.id ?? "new-field";
  const ops: Op[] = [{
    id: `wx-${fieldId}`,
    fieldId,
    type: "weather.point",
    baseVersion: template?.version ?? 0,
    point,
  }];
  return { ops, lat, lon };
}
