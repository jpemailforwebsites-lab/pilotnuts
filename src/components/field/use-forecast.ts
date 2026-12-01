import { useEffect, useState } from "react";
import { fetchForecast, needLocation, type WxForecast } from "@/lib/field/wx-forecast";

export function useGridForecast(lat: number | null, lon: number | null, timezone: string): WxForecast | null {
  const [forecast, setForecast] = useState<WxForecast | null>(null);
  useEffect(() => {
    if (lat == null || lon == null || !Number.isFinite(lat) || !Number.isFinite(lon)) {
      setForecast(null);
      return;
    }
    let dead = false;
    setForecast((prev) => prev ?? { ...needLocation(timezone), status: "loading", lat, lon });
    void fetchForecast(lat, lon, timezone).then((next) => {
      if (!dead) setForecast(next);
    });
    return () => {
      dead = true;
    };
  }, [lat, lon, timezone]);
  return forecast;
}
