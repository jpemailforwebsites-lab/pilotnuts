import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { activeValves, activeVarietals } from "@/lib/field/doc";
import { formatWindowTime, sprayLimits, sprayWindow } from "@/lib/field/spray-window";
import type { BookSettings, FieldDoc } from "@/lib/field/types";
import { vigorDue } from "@/lib/field/vigor";
import { addDays, nextRun } from "@/lib/field/water";
import { ValveMarker } from "@/components/field/valve-marker";
import { sprayHours, sunPair } from "@/components/field/weather-panel";
import { useGridForecast } from "@/components/field/use-forecast";

export type TodayAlert = { id: string; label: string };

function sprayRange(start: string, end: string): string {
  const left = formatWindowTime(start);
  const right = formatWindowTime(end);
  const a = left.split(" ");
  const b = right.split(" ");
  if (a.length === 2 && b.length === 2 && a[1] === b[1]) return `Spray ${a[0]}–${b[0]} ${a[1]}`;
  return `Spray ${left}–${right}`;
}

export function TodayLine(props: {
  doc: FieldDoc;
  today: string;
  nowTime: string;
  zone: string;
  settings: BookSettings;
  alerts: TodayAlert[];
  onWeather: () => void;
  onHealth: () => void;
  onPlan?: (scopeId: string) => void;
  onWater?: () => void;
}) {
  const forecast = useGridForecast(props.doc.lat, props.doc.lon, props.zone);
  const items = useMemo(() => {
    const out: { id: string; node: ReactNode; onClick: () => void }[] = [];
    const rei = props.alerts.find((alert) => alert.id === "rei");
    if (rei) out.push({ id: "rei", node: rei.label, onClick: props.onHealth });
    const hours = sprayHours(forecast);
    const suns: Record<string, { sunriseMin: number; sunsetMin: number }> = {};
    for (let i = 0; i <= 4; i += 1) {
      const date = addDays(props.today, i);
      const pair = sunPair(forecast, date, props.doc.lat, props.doc.lon, props.zone);
      if (pair) suns[date] = pair;
    }
    const todaySun = suns[props.today];
    const view = sprayWindow({
      hours,
      now: `${props.today}T${props.nowTime}`,
      sunriseMin: todaySun?.sunriseMin ?? null,
      sunsetMin: todaySun?.sunsetMin ?? null,
      limits: sprayLimits(props.doc.weatherBook),
      suns,
    });
    if (view.start && view.end) {
      out.push({ id: "spray", node: sprayRange(view.start, view.end), onClick: props.onWeather });
    }
    if (props.onWater) {
      const runs = activeValves(props.doc).flatMap((valve, index) => {
        const run = nextRun(props.doc.schedules, valve.id, props.today, props.nowTime);
        return run ? [{ n: index + 1, time: formatWindowTime(run.time), date: run.date, clock: run.time }] : [];
      });
      runs.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.clock < b.clock ? -1 : 1));
      const hit = runs[0];
      if (hit) {
        out.push({
          id: "valve",
          node: <><ValveMarker n={hit.n} /> runs {hit.time}</>,
          onClick: props.onWater,
        });
      }
    }
    if (props.onPlan) {
      const season = Number(props.today.slice(0, 4));
      const due = activeVarietals(props.doc).filter((item) => vigorDue(props.doc, item.id, season, props.settings, props.today));
      const first = due[0];
      if (first) {
        const extra = due.length - 1;
        out.push({
          id: "vigor",
          node: (
            <>
              Vigor
              <em className="hb-vpill" style={{ color: first.color, borderColor: first.color }}>
                <i style={{ background: first.color }} />
                {first.name}
              </em>
              {extra > 0 ? <span className="hb-more-count">+{extra} more</span> : null}
            </>
          ),
          onClick: () => props.onPlan?.(first.id),
        });
      }
    }
    const scout = props.alerts.find((alert) => alert.id === "scout");
    if (scout) out.push({ id: "scout", node: scout.label, onClick: props.onHealth });
    return out;
  }, [forecast, props]);
  const sig = items.map((item) => item.id).join("|");
  const [fit, setFit] = useState(3);
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => { setFit(3); }, [sig]);
  const shown = items.slice(0, Math.min(3, fit));
  useLayoutEffect(() => {
    const el = row.current;
    if (!el) return;
    if (el.scrollWidth > el.clientWidth + 1 && fit > 1) setFit(fit - 1);
  }, [fit, sig, shown.length]);
  if (shown.length === 0) return null;
  return (
    <div className="hb-today" ref={row}>
      <b>TODAY</b>
      {shown.map((item, index) => (
        <span key={item.id} className="hb-today-bit">
          {index > 0 ? <span className="hb-today-dot">·</span> : null}
          <button type="button" onClick={item.onClick}>{item.node}</button>
        </span>
      ))}
    </div>
  );
}
