import { activeValves, propertyLabel } from "./doc.ts";
import { displayAcres, formatFixed, formatPercent, percentLive, tallyField, vineCount } from "./math.ts";
import { brixOf, fieldBrixAverage, harvestRates, hasBrix, plantedSnapshot } from "./season.ts";
import type { BookSettings, FieldDoc } from "./types.ts";
import { acresToArea, areaSuffix, displayValveName, formatDay, formatVolume } from "./units.ts";
import { runGallons, seasonStart } from "./water.ts";
import { wholeGdd } from "./weather.ts";

export type ReportScope = "season" | "all";

export type ReportLine = { label: string; value: string; swatch?: string };
export type ReportSection = { title: string; lines: ReportLine[] };

export type FieldReport = {
  title: string;
  subtitle: string;
  sections: ReportSection[];
  /** Suggested save name. The printed page title stays `title`. */
  fileName?: string;
};

function inRange(date: string, start: string | null, today: string): boolean {
  if (!date || date > today) return false;
  if (!start) return true;
  return date >= start;
}

export function buildFieldReport(input: {
  doc: FieldDoc;
  settings: BookSettings;
  today: string;
  scope: ReportScope;
  gdd: number | null;
}): FieldReport {
  const { doc, settings, today, scope, gdd } = input;
  const waterStart = scope === "season" ? seasonStart(today, settings.waterSeasonStart) : null;
  const laborStart = scope === "season" ? seasonStart(today, settings.laborSeasonStart) : null;
  const tally = tallyField(doc);
  const shown = displayAcres(doc);
  const unit = areaSuffix(settings.areaUnit);
  const acres = acresToArea(shown.acres, settings.areaUnit);
  const valves = activeValves(doc);
  let gallons = 0;
  for (const run of doc.runs) {
    if (!inRange(run.date, waterStart, today) || run.status !== "ran") continue;
    const valve = doc.valves.find((item) => item.id === run.valveId);
    if (valve) gallons += runGallons(doc, valve, run);
  }
  const perAcre = shown.acres > 0 ? gallons / shown.acres : null;
  const laborRows = doc.labor.filter((entry) => !entry.deletedAt && inRange(entry.date, laborStart, today));
  const hours = laborRows.reduce((sum, entry) => sum + entry.hours, 0);
  const hoursPer = shown.acres > 0 ? hours / shown.acres : null;
  const average = fieldBrixAverage(doc, today);
  const subtitle = scope === "season" && waterStart
    ? `${propertyLabel(doc)} · ${formatDay(waterStart)} to ${formatDay(today)}`
    : `${propertyLabel(doc)} · All years through ${formatDay(today)}`;

  const sections: ReportSection[] = [
    {
      title: "Counts",
      lines: [
        { label: "Live", value: String(tally.live), swatch: "swatch-live" },
        { label: "Weak", value: String(tally.stunted), swatch: "swatch-stunted" },
        { label: "Dead", value: String(tally.dead), swatch: "swatch-dead" },
        { label: "Young", value: String(tally.baby), swatch: "swatch-baby" },
        { label: "Empty", value: String(tally.vacant), swatch: "swatch-vacant" },
        { label: "Not counted", value: String(tally.black), swatch: "swatch-black" },
        { label: "Percent live", value: formatPercent(percentLive(tally.live, vineCount(tally))) },
      ],
    },
    {
      title: "Acres",
      lines: [
        { label: "Area", value: `${formatFixed(acres, 2)} ${unit}${shown.override ? " · typed override" : ""}` },
        { label: "Vines", value: String(vineCount(tally)) },
        { label: "Spaces", value: String(tally.spots) },
      ],
    },
    {
      title: "Water",
      lines: [
        { label: "Applied", value: formatVolume(gallons, settings.volumeUnit) },
        { label: "Per acre", value: perAcre == null ? "–" : `${formatVolume(perAcre, settings.volumeUnit)}/${unit}` },
        ...valves.map((valve) => {
          const valveGal = doc.runs.reduce((sum, run) => {
            if (run.valveId !== valve.id || !inRange(run.date, waterStart, today) || run.status !== "ran") return sum;
            return sum + runGallons(doc, valve, run);
          }, 0);
          return { label: displayValveName(valve.name), value: formatVolume(valveGal, settings.volumeUnit) };
        }),
      ],
    },
    {
      title: "Labor",
      lines: [
        { label: "Hours", value: `${formatFixed(hours, 2)} h` },
        { label: "Hours per acre", value: hoursPer == null ? "–" : `${formatFixed(hoursPer, 2)} h/${unit}` },
        { label: "Cost", value: "Not tracked" },
      ],
    },
    {
      title: "Growing degree days",
      lines: [{ label: "Season total", value: gdd == null ? "Not in yet" : wholeGdd(gdd) }],
    },
    {
      title: "Ripeness",
      lines: [
        {
          label: "Weighted Brix",
          value: average ? `${average.brix.toFixed(1)} Bx · ${average.vines} vines` : "No weighted Brix yet",
        },
        ...doc.varietals.filter((item) => !item.deletedAt).map((varietal) => {
          const latest = doc.ripeness
            .filter((sample) => sample.varietalId === varietal.id && inRange(sample.date, waterStart, today))
            .filter(hasBrix)
            .sort((a, b) => (a.date < b.date ? 1 : -1))[0];
          return {
            label: varietal.name,
            value: latest ? `${brixOf(latest.brixTenths).toFixed(1)} Bx · ${formatDay(latest.date)}` : "No sample",
          };
        }),
      ],
    },
    {
      title: "Harvest",
      lines: doc.harvests.filter((record) => inRange(record.date, waterStart, today)).length
        ? doc.harvests.filter((record) => inRange(record.date, waterStart, today)).map((record) => {
            const snap = plantedSnapshot(doc, record.varietalId);
            const rates = harvestRates({ ...record, plantedAcres: snap.acres, plantedVines: snap.vines || record.plantedVines });
            const name = record.varietalId
              ? doc.varietals.find((item) => item.id === record.varietalId)?.name ?? "Varietal"
              : "Block";
            const basis = shown.override ? "typed acreage" : "mapped acreage";
            const per = rates.tonsPerAcre == null ? "–" : `${rates.tonsPerAcre.toFixed(2)} t/ac · ${basis}`;
            const heavy = rates.lbPerVine != null && rates.lbPerVine > 15 ? " · check entry" : "";
            const lb = rates.lbPerVine == null ? "–" : `${rates.lbPerVine.toFixed(1)} lb/vine${heavy}`;
            return { label: `${name} · ${formatDay(record.date)}`, value: `${record.tons} t · ${per} · ${lb}` };
          })
        : [{ label: "Picks", value: "None in this range" }],
    },
    {
      title: "Sprays",
      lines: doc.sprays.filter((spray) => inRange(spray.date, waterStart, today)).length
        ? doc.sprays.filter((spray) => inRange(spray.date, waterStart, today)).map((spray) => ({
            label: `${spray.product || "Spray"} · ${formatDay(spray.date)}`,
            value: `Pre-harvest wait ${spray.phiDays} d · Restricted entry ${spray.reiHours} h`,
          }))
        : [{ label: "Sprays", value: "None in this range" }],
    },
  ];

  return { title: doc.name, subtitle, sections };
}

function esc(value: string): string {
  const amp = "&" + "amp;";
  const lt = "&" + "lt;";
  const gt = "&" + "gt;";
  const quot = "&" + "quot;";
  return value.replaceAll("&", amp).replaceAll("<", lt).replaceAll(">", gt).replaceAll('"', quot);
}

/** A paper page. Black on white so a phone can print it or save a PDF. */
export function reportHtml(report: FieldReport): string {
  const body = report.sections
    .map(
      (section) => `<section><h2>${esc(section.title)}</h2><table>${section.lines
        .map((line) => `<tr><th>${esc(line.label)}</th><td>${esc(line.value)}</td></tr>`)
        .join("")}</table></section>`,
    )
    .join("");
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${esc(report.fileName || `${report.title} report`)}</title>
<style>
  body { font: 16px/1.4 Outfit, sans-serif; color: #111; margin: 24px; }
  h1 { font: 600 28px/1.2 "Source Serif 4", Georgia, serif; margin: 0; }
  p { color: #333; }
  h2 { font: 600 18px/1.2 "Source Serif 4", Georgia, serif; margin: 24px 0 8px; }
  table { width: 100%; border-collapse: collapse; }
  th, td { text-align: left; padding: 8px 0; border-bottom: 1px solid #ccc; vertical-align: top; }
  th { font-weight: 500; width: 46%; }
  td { font-variant-numeric: tabular-nums; }
</style></head><body><h1>${esc(report.title)}</h1><p>${esc(report.subtitle)}</p>${body}</body></html>`;
}

export function printReport(report: FieldReport): void {
  if (typeof document === "undefined") return;
  const frame = document.createElement("iframe");
  frame.setAttribute("title", "Print report");
  frame.style.position = "fixed";
  frame.style.left = "-10000px";
  frame.style.width = "0";
  frame.style.height = "0";
  document.body.appendChild(frame);
  const page = frame.contentDocument;
  if (!page) {
    frame.remove();
    return;
  }
  page.open();
  page.write(reportHtml(report));
  page.close();
  frame.contentWindow?.focus();
  frame.contentWindow?.print();
  window.setTimeout(() => frame.remove(), 1500);
}
