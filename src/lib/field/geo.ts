/** ZIP is the fallback when a lookup cannot fill latitude and longitude. */
export async function lookupZip(zip: string): Promise<{ lat: number; lon: number } | null> {
  if (!/^\d{5}$/.test(zip)) return null;
  try {
    const response = await fetch(`https://api.zippopotam.us/us/${zip}`);
    if (!response.ok) return null;
    const body = (await response.json()) as {
      places?: { latitude?: string; longitude?: string }[];
    };
    const place = body.places?.[0];
    const lat = Number(place?.latitude);
    const lon = Number(place?.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    return { lat, lon };
  } catch {
    return null;
  }
}

/**
 * Offline stand-in when the weather service cannot answer.
 * Arizona (except the Navajo Nation) stays on America/Phoenix, which does not observe daylight saving.
 */
export function guessTimezone(lat: number, lon: number): string {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return "UTC";
  const inArizona = lat >= 31.3 && lat <= 37 && lon >= -114.82 && lon <= -109.04;
  const navajo = lat >= 34.9 && lat <= 37 && lon >= -110.5 && lon <= -109.04;
  if (inArizona && navajo) return "America/Denver";
  if (inArizona) return "America/Phoenix";
  if (lat >= 18 && lat <= 72 && lon >= -180 && lon <= -66) {
    if (lat < 23 && lon < -154) return "Pacific/Honolulu";
    if (lon < -140) return "America/Anchorage";
    if (lon < -114.05) return "America/Los_Angeles";
    if (lon < -101) return "America/Denver";
    if (lon < -87) return "America/Chicago";
    return "America/New_York";
  }
  return "UTC";
}
