import { DEFAULT_THRESHOLDS, DEFAULT_WATER, type AlertThresholds, type FieldDoc, type KcKey, type WaterPrefs } from "./types.ts";

export type ClimateDefaults = {
  thresholds: AlertThresholds;
  kc: Record<KcKey, number>;
  winklerContext: string;
};

function copyThresholds(patch: Partial<AlertThresholds>): AlertThresholds {
  return { ...DEFAULT_THRESHOLDS, ...patch };
}

function copyKc(patch: Partial<Record<KcKey, number>>): Record<KcKey, number> {
  return { ...DEFAULT_WATER.kc, ...patch };
}

/** Starting frost lines, crop coefficients, and a Winkler note. All stay editable. */
export function climateFromPlace(lat: number | null, elevationFt: number | null): ClimateDefaults {
  const elev = elevationFt != null && Number.isFinite(elevationFt) ? elevationFt : null;
  const latitude = lat != null && Number.isFinite(lat) ? lat : null;
  if (elev == null && latitude == null) {
    return {
      thresholds: copyThresholds({}),
      kc: copyKc({}),
      winklerContext: "Add elevation and a ZIP or station to suggest frost, Kc, and Winkler.",
    };
  }
  const high = elev != null ? elev >= 4500 : latitude != null && latitude >= 42;
  const low = elev != null ? elev < 2000 && (latitude == null || latitude < 36) : latitude != null && latitude < 34;
  if (high) {
    return {
      thresholds: copyThresholds({
        frostWarnF: 36,
        frostShootF: 32,
        frostBudF: 32,
        fallEndF: 32,
        hardFreezeF: 24,
        heatSunburnF: 95,
        heatShutdownF: 102,
      }),
      kc: copyKc({ dormant: 0.2, bud: 0.3, shoot: 0.45, bloom: 0.55, veraison: 0.7, ripening: 0.6, post: 0.35 }),
      winklerContext: "High site. Winkler is often I or II. Frost starts at 36 °F because nights run colder.",
    };
  }
  if (low) {
    return {
      thresholds: copyThresholds({}),
      kc: copyKc({}),
      winklerContext: "Low desert site. Winkler is often IV or V. Frost lines start at 34, 30, and 28 °F.",
    };
  }
  return {
    thresholds: copyThresholds({
      frostWarnF: 35,
      frostShootF: 31,
      frostBudF: 30,
      heatSunburnF: 98,
      heatShutdownF: 108,
    }),
    kc: copyKc({ shoot: 0.45, bloom: 0.65, veraison: 0.8, ripening: 0.7 }),
    winklerContext: "Mid-elevation site. Winkler is often II or III. These frost and Kc numbers are a starting point.",
  };
}

export function withClimate(doc: FieldDoc): FieldDoc {
  const climate = climateFromPlace(doc.lat, doc.elevationFt);
  return {
    ...doc,
    water: { ...doc.water, kc: { ...climate.kc } },
    weatherBook: {
      ...doc.weatherBook,
      thresholds: { ...climate.thresholds },
      winklerContext: climate.winklerContext,
    },
  };
}

export function kcMatches(prefs: WaterPrefs, kc: Record<KcKey, number>): boolean {
  return (Object.keys(kc) as KcKey[]).every((key) => prefs.kc[key] === kc[key]);
}
