import { useEffect, useRef, useState } from "react";
import { azmetByCode, stationFace } from "@/lib/field/azmet";
import type { WeatherPoint } from "@/lib/field/types";
import { findStationCode, listNearbyStations, type NearbyStation } from "@/lib/field/weather-server";

export function StationEditor({
  point,
  zip,
  lat,
  lon,
  noneLabel,
  onChange,
}: {
  point: WeatherPoint;
  zip: string;
  lat: number | null;
  lon: number | null;
  noneLabel: "None" | "Area";
  onChange: (point: WeatherPoint) => void;
}) {
  const [code, setCode] = useState("");
  const [err, setErr] = useState("");
  const [rows, setRows] = useState<NearbyStation[] | null>(null);
  const looked = useRef("");
  const zipOk = /^\d{5}$/.test(zip.trim());
  const hasLoc = lat != null && lon != null && Number.isFinite(lat) && Number.isFinite(lon);
  const canList = zipOk || hasLoc;
  const face = point.kind === "grid" ? noneLabel : stationFace(point);

  useEffect(() => {
    if (!canList) {
      setRows(null);
      return;
    }
    let live = true;
    setRows(null);
    // A typed ZIP drives the list. Lat/lon only fill in when there is no ZIP.
    void listNearbyStations({
      data: {
        lat: zipOk ? null : (hasLoc ? lat : null),
        lon: zipOk ? null : (hasLoc ? lon : null),
        zip: zipOk ? zip.trim() : null,
      },
    }).then((list) => {
      if (live) setRows(list);
    }).catch(() => {
      if (live) setRows([]);
    });
    return () => { live = false; };
  }, [canList, hasLoc, zipOk, zip, lat, lon]);

  const lookup = () => {
    const raw = code.trim();
    if (!raw || raw === looked.current) return;
    looked.current = raw;
    setErr("");
    const local = azmetByCode(raw);
    if (local) {
      onChange({ kind: "azmet", id: local.id });
      setCode("");
      looked.current = "";
      return;
    }
    void findStationCode({ data: { code: raw } }).then((hit) => {
      if (looked.current !== raw) return;
      if (!hit.ok) {
        looked.current = "";
        setErr(hit.reason || "That station code was not found.");
        return;
      }
      onChange(hit.point);
      setCode("");
      looked.current = "";
    }).catch(() => {
      if (looked.current !== raw) return;
      looked.current = "";
      setErr("That station code was not found.");
    });
  };

  const take = (next: WeatherPoint) => {
    looked.current = "";
    setErr("");
    setCode("");
    onChange(next);
  };

  return (
    <div className="st-edit">
      <label className="st-code">
        <span>Station</span>
        <input
          aria-label="Station code"
          placeholder="az47 or KTUS"
          value={code}
          onChange={(event) => { setCode(event.target.value); setErr(""); looked.current = ""; }}
          onKeyDown={(event) => {
            if (event.key !== "Enter") return;
            event.preventDefault();
            lookup();
          }}
          onBlur={(event) => {
            const next = event.relatedTarget;
            if (next instanceof Node && event.currentTarget.closest(".st-edit")?.contains(next)) return;
            lookup();
          }}
        />
      </label>
      <p className="st-now">{face}</p>
      {err ? <p className="st-err">{err}</p> : null}
      {rows && rows.length === 0 && canList ? (
        <p className="st-err">No station found. Using ZIP weather.</p>
      ) : null}
      {rows && rows.length ? (
        <div className="st-near">
          {rows.map((row) => {
            const on = point.kind === row.kind && point.id === row.id;
            return (
              <button
                key={`${row.kind}:${row.id}`}
                type="button"
                className={on ? "st-row is-on" : "st-row"}
                onClick={() => {
                  if (row.kind === "azmet") take({ kind: "azmet", id: row.id });
                  else take({ kind: "asos", id: row.id, name: row.name, lat: row.lat, lon: row.lon });
                }}
              >
                {row.line}
              </button>
            );
          })}
        </div>
      ) : null}
      <button type="button" className={point.kind === "grid" ? "st-none is-on" : "st-none"} onClick={() => take({ kind: "grid" })}>
        {noneLabel}
      </button>
    </div>
  );
}
