import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Beaker, Bug, Camera, Check, ChevronDown, ChevronRight, CircleDot, Clock, Droplets, FileText, FlaskConical, Leaf, Lock, Pipette, Plus, Scissors, Sprout, TestTube, TriangleAlert, UserRound, Weight, X } from "lucide-react";
import { activeVarietals } from "@/lib/field/doc";
import { formatFixed, planAcres } from "@/lib/field/math";
import { mapBudgetGroups } from "@/lib/field/budget";
import type { Nutrient } from "@/lib/field/budget";
import { stageOf, stagesText, varietalLogs } from "@/lib/field/budget-stage";
import { railForDoc, windowOpen, type RailPack } from "@/lib/field/rail";
import {
  HOME_TESTS,
  PLANT_TESTS,
  SOIL_CONFIG,
  SOIL_ELEMENTS,
  acceptSuggestion,
  addNote,
  addReading,
  addTestLog,
  attachLabPdf,
  dismissPath,
  elementView,
  labRecord,
  listenSoil,
  patchLab,
  readBook,
  seedSample,
  setLabStatus,
  shortCat,
  skipSuggestion,
  suggestions,
  type SoilBook,
  type SoilMethod,
  type SoilTestId,
} from "@/lib/field/soil-status";
import { overviewRow } from "@/lib/field/soil-overview";
import { addFix, condItems, fitDismissKey, fitRows, fitTag, removeFix } from "@/lib/field/soil-fit";
import { fitRank } from "@/lib/field/cond-notes";
import { sourceFor } from "@/lib/field/soil-sources";
import type { BookSettings, FieldDoc } from "@/lib/field/types";
import type { StockBottle } from "@/lib/field/stock";
import { broadcastTips } from "@/lib/field/broadcast-rows";
import { jarRowStatus, labRowStatus, latestMeasuredTexture } from "@/lib/field/soil-texture";
import { conditioningPlan, jarFlags, SOIL_PROCEDURES, soilFacts, type SoilFacts } from "@/lib/field/soil-unit";
import { Sheet } from "./panels";
import { ZonePick } from "./soil-procedure";
import { ElementMark } from "./element-mark";
import { ScopeChip, ScopeRow } from "./scope-chip";
import { SoilTextureCard, SoilTextureModule, TextureEmpty } from "@/ui/soil/SoilTextureModule";
import { acresToArea, areaSuffix, formatDay } from "@/lib/field/units";

type Section = "overview" | "tests" | "condition";

function setupLine(facts: SoilFacts, sample: boolean) {
  const name = facts.texture?.name || (sample ? SOIL_CONFIG.texture : "");
  const extraction = facts.extraction || (sample ? SOIL_CONFIG.extraction : "");
  const source = facts.texture ? (facts.texture.source === "jar" ? "Jar" : "Lab") : name && sample ? "Lab" : "";
  return { name, extraction, source };
}

const STAGED_ON_HOME = new Set(["jar", "slake", "infiltration", "fizz", "ec"]);

const STAGED: Record<string, SoilTestId> = {
  jar: "jar",
  slake: "slake",
  infiltration: "infiltration",
  fizz: "fizz",
  ec: "ecph",
};

const GOOD: Record<string, string> = {
  jar: "Sand, silt, clay",
  ec: "Salinity and acidity",
  infiltration: "Soak-in speed",
  slake: "Aggregate stability",
  fizz: "Free lime",
  kit: "Rough N-P-K",
  worms: "Soil life",
  color: "Organic matter hint",
  "bloom-petiole": "Tissue at bloom",
  petiole: "Leaf tissue",
  nitrate: "NO3 and sap K",
  prune: "Cane pounds",
  vigor: "Canopy class",
  yield: "Pounds picked",
  "ai-photo": "Texture + color",
  "lab-texture": "Clay loam class",
  "lab-report": "Locked bar source",
};

const TILE_ICON: Record<string, (props: { size?: number }) => ReactNode> = {
  jar: TestTube,
  ec: GaugeStandIn,
  infiltration: Droplets,
  slake: CircleDot,
  fizz: Beaker,
  kit: LayoutStandIn,
  worms: Bug,
  color: Camera,
  "lab-texture": FlaskConical,
  "lab-report": FileText,
  "ai-photo": Camera,
  "bloom-petiole": Sprout,
  petiole: Leaf,
  nitrate: Pipette,
  prune: Scissors,
  vigor: Sprout,
  yield: Weight,
};

function GaugeStandIn(props: { size?: number }) {
  return <Clock size={props.size ?? 18} />;
}
function LayoutStandIn(props: { size?: number }) {
  return <FileText size={props.size ?? 18} />;
}

function lastLog(book: SoilBook, fieldId: string, zoneId: string, testId: string) {
  return book.tests.find((item) => item.fieldId === fieldId && item.test === testId && (item.zoneId === zoneId || item.zoneId === "") && item.status === "logged");
}

function tileDue(pack: RailPack, id: string, stages: readonly { name: string; logs: { kind: string; date: string }[] }[], recent: { date: string } | undefined, today: string): boolean {
  if (recent && ageDaysSafe(recent.date, today) < 45) return false;
  if (id === "jar") return true;
  if (id !== "bloom-petiole") return false;
  const win = (pack.windows ?? []).find((item) => item.nutrient == null);
  if (!win) return false;
  return stages.some((item) => windowOpen(pack, win, item.name, item.logs, today));
}

function tileStale(book: SoilBook, fieldId: string, zoneId: string, testId: string, today: string): boolean {
  const log = lastLog(book, fieldId, zoneId, testId);
  return !!log && ageDaysSafe(log.date, today) > 60;
}

function ageDaysSafe(date: string, today: string): number {
  const a = Date.parse(`${date.slice(0, 10)}T12:00:00`);
  const b = Date.parse(`${today.slice(0, 10)}T12:00:00`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.max(0, Math.round((b - a) / 86400000));
}

function formMeta(id: string): { element: Nutrient | null; method: SoilMethod } {
  const home = HOME_TESTS.find((test) => test.id === id);
  if (home) return { element: home.element, method: home.method };
  const plant = PLANT_TESTS.find((test) => test.id === id);
  if (plant) return { element: plant.element, method: plant.method };
  return { element: null, method: "Kit" };
}

function TestTile(props: { id: string; name: string; good: string; due?: boolean; stale?: boolean; onOpen: () => void }) {
  const Icon = TILE_ICON[props.id] ?? Beaker;
  return (
    <button type="button" className={props.stale ? "sl-tile is-stale" : "sl-tile"} onClick={props.onOpen}>
      {props.due ? <i className="sl-due" aria-label="Due" /> : null}
      <span className="sl-tile-icon" aria-hidden="true"><Icon size={18} /></span>
      <b>{props.name}</b>
      <small>{props.good}</small>
    </button>
  );
}

function StartSheet(props: { id: string; zone: string; color: string; onClose: () => void; onBegin: () => void }) {
  const spec = SOIL_PROCEDURES.find((item) => item.id === (props.id === "ec" ? "ecph" : props.id));
  const labels = spec ? [...spec.steps.map((step) => step.label.replace(/^Read the layers$/, "Read")), "Save"] : ["Collect", "Read", "Save"];
  const name = props.id === "jar" ? "Jar texture" : props.id === "lab-texture" ? "Lab texture" : props.id === "lab-report" ? "Lab report" : props.id === "ai-photo" ? "Soil photo" : props.id === "vigor" ? "Vigor" : (HOME_TESTS.find((test) => test.id === props.id)?.name ?? PLANT_TESTS.find((test) => test.id === props.id)?.name ?? "Test");
  const good = GOOD[props.id] ?? "";
  const Icon = TILE_ICON[props.id] ?? Beaker;
  return (
    <Sheet
      title="Start test"
      gold
      hug
      onClose={props.onClose}
      footer={
        <>
          <button type="button" className="btn btn-ghost btn-lg" onClick={props.onClose}>Back</button>
          <button type="button" className="btn btn-primary btn-lg" onClick={props.onBegin}>Begin · {props.zone}</button>
        </>
      }
    >
      <div className="sl-start">
        <span className="sl-tile-icon lg" aria-hidden="true"><Icon size={22} /></span>
        <span>
          <b>{name}</b>
          <small>{good}{props.id === "jar" ? " · unlocks conditioning" : ""}</small>
        </span>
      </div>
      <p className="sl-zone"><i style={{ background: props.color }} /> {props.zone} · selected zone</p>
      <ol className="sl-start-steps">
        {labels.map((label, index) => (
          <li key={label} className={index === 0 ? "is-now" : ""}>
            <b>{index + 1}</b>
            {label}
          </li>
        ))}
      </ol>
      <p className="sk-note">Posts one card on Home for this zone. Sample steps only — no cutoffs.</p>
    </Sheet>
  );
}

export function SoilScreen(props: {
  doc: FieldDoc | null;
  fields: FieldDoc[];
  settings: BookSettings;
  today: string;
  bottles?: readonly StockBottle[];
  onActive: (id: string) => void;
  onPostLabor: (varietalId?: string) => void;
  onAddVarietal?: () => void;
  onStartJar?: (zoneId: string) => void;
  onStartTest?: (zoneId: string, test: SoilTestId) => void;
  focus?: { zoneId: string; nonce: number } | null;
  onGap?: (nutrient: Nutrient) => void;
}) {
  const { doc, today } = props;
  const [section, setSection] = useState<Section>(props.focus ? "tests" : "overview");
  const [open, setOpen] = useState(false);
  const [scope, setScope] = useState(props.focus?.zoneId || "field");
  const [rev, setRev] = useState(0);
  const [values, setValues] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const [stageAsk, setStageAsk] = useState<SoilTestId | null>(null);
  const [startId, setStartId] = useState<string | null>(null);
  const [textureOpen, setTextureOpen] = useState(false);

  useEffect(() => {
    const stop = listenSoil(() => setRev((n) => n + 1));
    if (doc?.property === "Sample data") seedSample(doc.id, today);
    return stop;
  }, [doc?.id, doc?.property, today]);

  const seenFocus = useRef<number | null>(null);
  const seenDoc = useRef<string | null>(null);
  useEffect(() => {
    const nonce = props.focus?.nonce ?? null;
    if (props.focus && nonce !== seenFocus.current) {
      seenFocus.current = nonce;
      seenDoc.current = doc?.id ?? null;
      setSection("tests");
      setScope(props.focus.zoneId || "field");
      setDraft(null);
      setStageAsk(null);
      setTextureOpen(false);
      return;
    }
    if ((doc?.id ?? null) !== seenDoc.current) {
      seenDoc.current = doc?.id ?? null;
      setSection("overview");
      setScope("field");
      setDraft(null);
      setStageAsk(null);
      setTextureOpen(false);
    }
  }, [doc?.id, props.focus]);

  const book = useMemo(() => readBook(), [rev, doc?.id]);

  if (!doc) {
    return (
      <section className="fx-page sl-page" aria-label="Soil">
        <header className="sl-top"><h1>Soil</h1></header>
        <div className="fx-body"><p className="sl-quiet">No field yet</p></div>
      </section>
    );
  }

  const varietals = activeVarietals(doc);
  const groups = mapBudgetGroups(doc);
  const varietal = scope === "field" ? null : varietals.find((item) => item.id === scope) ?? null;
  const zoneId = varietal?.id ?? "";
  const ids = zoneId ? [zoneId] : varietals.map((item) => item.id);
  const acres = varietal
    ? groups.find((group) => group.id === `varietal:${varietal.id}`)?.acres ?? 0
    : planAcres(doc);
  const shownAcres = acresToArea(acres, props.settings.areaUnit);
  const acreText = `${formatFixed(shownAcres, shownAcres >= 10 ? 1 : 2)} ${areaSuffix(props.settings.areaUnit)}`;
  const views = SOIL_ELEMENTS.map((element) => elementView(book, doc.id, zoneId, "soil", element, today, "soil", ids));
  const moves = suggestions(book, doc.id, zoneId, today);
  const lab = labRecord(book, doc.id, zoneId);
  const zoneLab = book.labs.find((item) => item.fieldId === doc.id && item.zoneId === zoneId);
  const year = today.slice(0, 4);
  const visible = props.fields.filter((field) => !field.deletedAt && (!field.archivedAt || field.id === doc.id));
  const stage = stagesText(doc, ids);
  const stageRows = ids.map((id) => ({ name: stageOf(doc, id), logs: varietalLogs(doc, id, today) }));
  const pack = railForDoc(doc);
  const notes = book.notes.filter((note) => note.fieldId === doc.id && (note.zoneId === zoneId || note.zoneId === "" || zoneId === ""));
  const sample = doc.property === "Sample data";
  const facts = soilFacts(doc, book, zoneId, today, props.bottles ?? []);
  const setup = setupLine(facts, sample);
  const rows = views.map((view) => ({ view, row: overviewRow(view) }));
  const hasDef = rows.some((item) => item.row.flag === "Deficient");
  const fitOn = sample && !book.dismissed.includes(fitDismissKey(doc.id, zoneId));
  const plan = conditioningPlan(facts);
  const cond = broadcastTips(plan.locked ? [] : plan.broadcast, book.dismissed, zoneId).map((item) => ({ id: item.id, title: item.name }));
  const flagMsgs = jarFlags(book, doc.id, zoneId).messages;
  const zoneName = facts.zoneName || doc.name;
  const measured = latestMeasuredTexture(book.results ?? [], doc.id, zoneId);
  const textureName = measured?.className || setup.name;
  const textureCard = textureName ? { className: textureName, sand: measured?.sand, silt: measured?.silt, clay: measured?.clay, testedAt: measured?.testedAt } : null;
  const planFlags: Record<string, boolean> = {};
  for (const row of fitRows(notes)) {
    const id = ["", "om", "cover", "berms", "drain", "rootstock"][row.rank];
    if (id) planFlags[id] = row.added;
  }
  const jarStatus = jarRowStatus(book.runs ?? [], book.results ?? [], doc.id, zoneId);
  const labStatus = labRowStatus(lab, today);
  const openTextureTest = () => {
    if (props.onStartTest) props.onStartTest(zoneId, "jar");
    else setStartId("jar");
  };

  if (textureOpen) {
    return (
      <section className="fx-page sl-page" aria-label="Soil texture">
        <SoilTextureModule
          texture={textureCard}
          varietal={varietal?.name || facts.crop || "Cabernet"}
          sourceNote={measured ? "jar / feel" : "lab"}
          sample={sample}
          planned={planFlags}
          onAdd={(tip) => {
            const row = fitRows(notes).find((item) => item.rank === tip.rank);
            if (row?.added) return;
            addFix({ fieldId: doc.id, zoneId, today, zoneName, rank: tip.rank, name: tip.name });
          }}
          onBack={() => setTextureOpen(false)}
          onTestAgain={() => {
            setTextureOpen(false);
            openTextureTest();
          }}
          onOpenPlan={() => {
            setTextureOpen(false);
            setSection("condition");
          }}
        />
      </section>
    );
  }

  return (
    <section className="fx-page sl-page" aria-label="Soil">
      <header className="sl-top sl-head">
        <h1>Soil</h1>
        {section === "tests" ? <span>Tests{sample ? " · sample" : ""}</span> : null}
        <div className="sl-head-r">
          {section === "overview" && sample ? <span className="sl-badge">Sample field</span> : null}
          <div className="sl-yr" aria-label={`Year ${year}`}>{year}</div>
        </div>
      </header>
      <div className="fx-body">
        {section === "tests" ? <p className="sl-tap">Tap a tile · starts for the selected zone</p> : null}
        {visible.length > 1 ? (
          <>
            <div className="dt-switch">
              <button type="button" className="dt-field" aria-expanded={open} aria-haspopup="listbox" onClick={() => setOpen((value) => !value)}>
                <b>{doc.name}</b>
                <ChevronDown size={22} />
              </button>
            </div>
            {open ? (
              <div className="dt-menu" role="listbox" aria-label="Fields">
                {visible.map((field) => (
                  <button key={field.id} type="button" role="option" aria-selected={field.id === doc.id} onClick={() => { props.onActive(field.id); setOpen(false); }}>
                    {field.name}
                  </button>
                ))}
              </div>
            ) : null}
          </>
        ) : null}

        <ScopeRow label="Scope">
          <ScopeChip label="Whole field" pressed={!varietal} onClick={() => setScope("field")} />
          {varietals.map((item) => (
            <ScopeChip key={item.id} label={item.name} color={item.color} dot pressed={varietal?.id === item.id} onClick={() => setScope(item.id)} />
          ))}
          <button type="button" className="dt-add-pill" onClick={props.onAddVarietal}>Add varietal</button>
        </ScopeRow>

        <div className="sl-tabs" role="group" aria-label="Soil sections">
          {(["overview", "tests", "condition"] as const).map((id) => (
            <button key={id} type="button" aria-pressed={section === id} onClick={() => setSection(id)}>
              {id === "overview" ? "Overview" : id === "tests" ? "Tests" : "Condition"}
            </button>
          ))}
        </div>

        {section === "overview" ? (
          <>
            <article className="sl-card sl-ov">
              <h2>{varietal ? varietal.name : doc.name} soil</h2>
              <p className="sl-sub">{acreText}</p>
              {stage ? (
                <div className="scope-chip" aria-label={`Stage ${stage}. Set on Plan.`} style={{ pointerEvents: "none", width: "fit-content" }}>
                  <em style={{ font: "500 12px/16px var(--font-ui)", color: "#9aa696", fontStyle: "normal" }}>Stage</em>
                  <i style={{ background: "#e0b84c" }} />
                  {stage}
                </div>
              ) : null}
              <div aria-label={measured && typeof measured.sand === "number" ? `${textureName}. Sand ${Math.round(measured.sand)}, silt ${Math.round(measured.silt ?? 0)}, clay ${Math.round(measured.clay ?? 0)}.` : (textureName || "Texture")}>
                {textureCard ? <SoilTextureCard texture={textureCard} onOpen={() => setTextureOpen(true)} /> : <TextureEmpty onStart={openTextureTest} />}
              </div>
              <p style={{ margin: "14px 2px 0", color: "#9aa496", font: "600 11px/1 var(--font-ui)", letterSpacing: "0.14em" }}>OTHER TESTS</p>
              <button type="button" className="sl-link" onClick={() => setStartId("jar")}>
                <i><Clock size={18} /></i>
                <span style={{ flex: 1 }}><b>Jar test</b></span>
                <small style={{ display: "block" }}>{jarStatus}</small>
                <ChevronRight size={18} />
              </button>
              <button type="button" className="sl-link" onClick={() => setStartId("lab-report")}>
                <i><CircleDot size={18} /></i>
                <span style={{ flex: 1 }}><b>Lab package</b></span>
                <small style={{ display: "block" }}>{labStatus}</small>
                <ChevronRight size={18} />
              </button>
              {fitOn ? <SiteFit notes={notes} fieldId={doc.id} zoneId={zoneId} today={today} zoneName={zoneName} onSection={setSection} /> : null}
              <p className="sl-legend"><i className="is-target" /> Target <i className="is-now" /> Now <i className="is-gap" /> Gap <i className="is-excess" /> Excess</p>
              <div className={hasDef ? "sl-rows has-def" : "sl-rows"}>
                {rows.map(({ view, row }) => (
                  <button
                    key={view.element}
                    type="button"
                    className="sl-row"
                    data-el={row.element}
                    aria-label={`${row.name} ${row.number}, ${row.tag}${row.flag ? `, ${row.flag}` : ""}. Open in Apply`}
                    onClick={() => props.onGap?.(view.element)}
                  >
                    <ElementMark nutrient={view.element} />
                    <b className={row.below ? "is-low" : undefined}>{row.name}</b>
                    <span className={row.theory ? "sl-bar is-theory" : "sl-bar"} aria-hidden="true">
                      <s className="is-band" style={{ left: `${row.target.from}%`, width: `${Math.max(0, row.target.to - row.target.from)}%` }} />
                      {row.gap ? <s className="is-gap" style={{ left: `${row.gap.left}%`, width: `${row.gap.width}%` }} /> : null}
                      {row.nowPct != null ? <s className="is-now" style={{ width: `${row.nowPct}%` }} /> : null}
                      {row.excess ? <s className="is-excess" style={{ left: `${row.excess.left}%`, width: `${row.excess.width}%` }} /> : null}
                      <s className="is-target" style={{ left: `${row.target.from}%`, width: `${Math.max(0, row.target.to - row.target.from)}%` }} />
                      {row.nowPct != null ? <s className="is-mark" style={{ left: `${row.nowPct}%` }} /> : null}
                    </span>
                    <span className="sl-num">{row.number}</span>
                    <em className={`sl-tag is-${row.method}`}>{row.tag}{row.flag ? <span className={row.flag === "High" ? "is-high" : "is-low"}> · {row.flag}</span> : null}</em>
                  </button>
                ))}
              </div>
            </article>
            {fitOn || cond.length || flagMsgs.length ? <CondOverview cond={cond} textured={facts.texture != null} flags={flagMsgs} onSection={setSection} /> : null}
            <div className="sl-build">
              <h3>Build</h3>
              <span>tests · conditioning</span>
            </div>
            <button type="button" className="sl-link" onClick={() => setSection("tests")}>
              <i><FileText size={18} /></i>
              <span><b>Tests</b><small>Home, lab, and photo</small></span>
            </button>
            <button type="button" className="sl-link" onClick={() => setSection("condition")}>
              <i><Droplets size={18} /></i>
              <span><b>Conditioning</b><small>{notes.length} notes · {notes.filter((note) => note.laborHours).length} with labor</small></span>
            </button>
          </>
        ) : null}

        {section === "tests" ? (
          <>
            <div className="sl-sec"><h3>Home</h3><span>{HOME_TESTS.length}</span></div>
            <div className="sl-grid">
              {HOME_TESTS.map((test) => (
                <TestTile
                  key={test.id}
                  id={test.id}
                  name={test.name}
                  good={GOOD[test.id] ?? test.hint}
                  due={tileDue(pack, test.id, stageRows, lastLog(book, doc.id, zoneId, test.id), today)}
                  stale={tileStale(book, doc.id, zoneId, test.id, today)}
                  onOpen={() => setStartId(test.id)}
                />
              ))}
            </div>

            <div className="sl-sec"><h3>Lab</h3><span>{book.labs.some((item) => item.fieldId === doc.id) ? "1 sample" : "0"}</span></div>
            <article className="sl-lab">
              <div className="sl-rail" aria-label="Lab sample">
                {(["bagged", "sent", "back"] as const).map((step, index) => {
                  const order = ["bagged", "sent", "back"];
                  const at = order.indexOf(lab.status);
                  const done = index < at || (lab.status === "back" && index < 2);
                  const current = index === at;
                  return (
                    <div key={step} className="sl-rail-step">
                      {index > 0 ? <i className={done || current ? "is-on" : ""} /> : null}
                      <button type="button" data-state={done ? "done" : current ? "now" : "wait"} disabled={index !== at + 1 && !(current && step === "back")} onClick={() => { if (index === at + 1) setLabStatus(doc.id, zoneId, step); }}>
                        <b>{done ? "✓" : index + 1}</b>
                        {step}
                      </button>
                    </div>
                  );
                })}
              </div>
              <p>{lab.status === "back" ? `A&L · ${lab.backDate ? formatDay(lab.backDate) : "Oct 22"} · locks Overview bars${sample ? " · sample" : ""}` : "Bag a sample, mark it sent, then lock values when it is back."}</p>
            </article>
            <div className="sl-grid">
              <TestTile id="lab-texture" name="Lab texture" good={setup.name ? `${setup.name} class` : "Clay loam class"} onOpen={() => setStartId("lab-texture")} />
              <TestTile id="lab-report" name="Lab report" good="Locked bar source" onOpen={() => setStartId("lab-report")} />
            </div>
            {values ? (
              <>
                <ul className="sl-values">
                  {book.readings.filter((reading) => reading.fieldId === doc.id && reading.method === "Lab" && reading.side === "soil").map((reading) => (
                    <li key={reading.id}><span>{reading.element}</span><b>{reading.value}</b></li>
                  ))}
                </ul>
                <LabFacts fieldId={doc.id} zoneId={zoneId} texture={zoneLab?.texture ?? ""} cec={zoneLab?.cec ?? null} extraction={zoneLab?.extraction ?? ""} sodic={zoneLab?.sodic === true} />
              </>
            ) : null}

            <div className="sl-sec"><h3>AI</h3><span>1</span></div>
            <div className="sl-grid">
              <TestTile id="ai-photo" name="Soil photo" good="Texture + color" onOpen={() => setStartId("ai-photo")} />
            </div>

            <div className="sl-sec">
              <h3>Plant</h3>
              {stage ? (
                <div className="scope-chip" aria-label={`Stage ${stage}. Set on Plan.`} style={{ height: 28, minHeight: 28, padding: "0 8px", fontSize: 12, pointerEvents: "none" }}>
                  <em style={{ font: "500 12px/16px var(--font-ui)", color: "#9aa696", fontStyle: "normal" }}>Stage</em>
                  <i style={{ background: "#e0b84c" }} />
                  {stage}
                </div>
              ) : null}
              <span>{PLANT_TESTS.length}</span>
            </div>
            <p className="sl-tap">Keyed to stage · feeds foliar</p>
            <div className="sl-grid">
              {PLANT_TESTS.map((test) => (
                <TestTile
                  key={test.id}
                  id={test.id}
                  name={test.id === "vigor" ? "Vigor" : test.name}
                  good={GOOD[test.id] ?? test.hint}
                  due={tileDue(pack, test.id, stageRows, lastLog(book, doc.id, zoneId, test.id), today)}
                  stale={tileStale(book, doc.id, zoneId, test.id, today)}
                  onOpen={() => setStartId(test.id)}
                />
              ))}
            </div>
            {draft ? (
              <TestForm
                test={draft}
                element={formMeta(draft).element}
                method={formMeta(draft).method}
                today={today}
                locked={lab.status === "back" && !!formMeta(draft).element}
                nitrate={draft === "nitrate"}
                side={PLANT_TESTS.some((test) => test.id === draft) ? "plant" : "soil"}
                onDone={() => setDraft(null)}
                fieldId={doc.id}
                zoneId={zoneId}
              />
            ) : null}
            {sample ? <p className="sk-pill">Sample data</p> : null}
            {startId ? (
              <StartSheet
                id={startId}
                zone={varietal?.name || "Whole field"}
                color={varietal?.color || "#E0B84C"}
                onClose={() => setStartId(null)}
                onBegin={() => {
                  const staged = STAGED[startId];
                  setStartId(null);
                  if (staged) {
                    props.onStartTest?.(zoneId, staged);
                    return;
                  }
                  if (startId === "ai-photo") {
                    addReading({ fieldId: doc.id, zoneId, side: "soil", element: "Fe", value: 62, method: "AI", date: today, test: "ai-photo", lockedLab: false });
                    return;
                  }
                  if (startId === "lab-report") {
                    setValues(true);
                    return;
                  }
                  if (startId === "lab-texture") return;
                  setDraft(startId);
                }}
              />
            ) : null}
          </>
        ) : null}

        {section === "condition" ? (
          <div className="sl-cond">
          <ConditionBlock
            doc={doc}
            book={book}
            zoneId={zoneId}
            today={today}
            sample={sample}
            facts={facts}
            notes={[]}
            onStartJar={(id) => props.onStartJar?.(id)}
            onPostLabor={props.onPostLabor}
          />
          <CondNotes notes={notes} facts={facts} zoneId={zoneId} onPostLabor={props.onPostLabor} />
          </div>
        ) : null}
      </div>
    </section>
  );
}

function SiteFit(props: {
  notes: ReturnType<typeof condItems>;
  fieldId: string;
  zoneId: string;
  today: string;
  zoneName: string;
  onSection: (section: Section) => void;
}) {
  const [failed, setFailed] = useState<{ rank: number; name: string } | null>(null);
  const rows = fitRows(props.notes);

  function commit(rank: number, name: string) {
    try {
      addFix({ fieldId: props.fieldId, zoneId: props.zoneId, today: props.today, zoneName: props.zoneName, rank, name });
      setFailed(null);
    } catch {
      setFailed({ rank, name });
    }
  }

  return (
    <section className="sl-fit" aria-label="Site fit">
      <header>
        <i className="sl-fit-ic"><TriangleAlert size={16} /></i>
        <h3>{SOIL_CONFIG.path.title}</h3>
        <button type="button" className="sl-fit-x" aria-label="Dismiss site fit" onClick={() => dismissPath(fitDismissKey(props.fieldId, props.zoneId))}><X size={16} /></button>
      </header>
      <ol>
        {rows.map((row) => {
          const body = (
            <>
              <i className="sl-fix-n">{row.rank}</i>
              <b>{row.name}</b>
              <span className="sl-fix-st">{row.spread ? (row.added ? <Check size={13} /> : <Plus size={13} />) : null}</span>
              <em>{row.cost}</em>
            </>
          );
          return row.spread ? (
            <button
              key={row.rank}
              type="button"
              className={row.added ? "sl-fix is-in" : "sl-fix"}
              aria-pressed={row.added}
              aria-label={`${row.rank}. ${row.name}, ${row.cost}. ${row.added ? "In Conditioning" : "Add to Conditioning"}`}
              onClick={() => (row.added && row.noteId ? removeFix(row.noteId) : commit(row.rank, row.name))}
            >
              {body}
            </button>
          ) : (
            <div key={row.rank} className="sl-fix">{body}</div>
          );
        })}
      </ol>
      {failed ? <p className="sl-fit-err">Couldn't add · <button type="button" onClick={() => commit(failed.rank, failed.name)}>Retry</button></p> : null}
      <button type="button" className="sl-fit-more" onClick={() => props.onSection("condition")}>Details ▸</button>
    </section>
  );
}

function CondOverview(props: {
  cond: { id: string; title: string }[];
  textured: boolean;
  flags: string[];
  onSection: (section: Section) => void;
}) {
  const [src, setSrc] = useState<ReturnType<typeof sourceFor>>(null);
  const [openErr, setOpenErr] = useState(false);
  const open = () => {
    setOpenErr(false);
    try {
      if (!src) return;
      window.open(src.url, "_blank", "noopener,noreferrer");
    } catch {
      setOpenErr(true);
    }
  };
  return (
    <section className="sl-cov" aria-label="Conditioning">
      <header>
        <h2>Conditioning</h2>
        <span>{props.cond.length} broadcast</span>
      </header>
      {props.flags.map((msg) => (
        <p key={msg} className="sl-cov-good"><b>!</b> {msg}</p>
      ))}
      {props.cond.length === 0 && props.flags.length === 0 ? (props.textured ? <p className="sl-cov-good"><b>✓</b> Structure looks good</p> : <p className="sl-cov-good">No texture yet</p>) : props.cond.map((note) => {
        const link = sourceFor(note.title);
        if (!link) {
          return (
            <button
              key={note.id}
              type="button"
              className="sl-cov-item"
              aria-label={`${note.title}. Open in Condition`}
              onClick={() => props.onSection("condition")}
            >
              <i>{/gypsum/i.test(note.title) ? <Droplets size={16} /> : <Sprout size={16} />}</i>
              <b>{note.title}</b>
              <ChevronRight size={16} aria-hidden="true" />
            </button>
          );
        }
        return (
          <div key={note.id} className="sl-cov-row">
            <button
              type="button"
              className="sl-cov-item has-src"
              aria-label={`${note.title}. Open in Condition`}
              onClick={() => props.onSection("condition")}
            >
              <i>{/gypsum/i.test(note.title) ? <Droplets size={16} /> : <Sprout size={16} />}</i>
              <b>{note.title}</b>
              <ChevronRight size={16} aria-hidden="true" />
            </button>
            <button type="button" className="sl-src" aria-label={`Source: ${link.name}`} onClick={() => { setOpenErr(false); setSrc(link); }}>Source ▸</button>
          </div>
        );
      })}
      {src ? (
        <Sheet
          title={src.name}
          hug
          onClose={() => setSrc(null)}
          footer={<>
            <button type="button" className="btn btn-ghost btn-lg" onClick={() => setSrc(null)}>Close</button>
            <button type="button" className="btn btn-primary btn-lg" onClick={open}>Open source</button>
          </>}
        >
          <p className="sl-src-host">{src.host}</p>
          <p className="sl-src-why">{src.why}</p>
          {openErr ? <p className="sl-src-err">Couldn't open · <button type="button" onClick={open}>Retry</button></p> : null}
        </Sheet>
      ) : null}
    </section>
  );
}

const CLASS_LAYERS: Record<string, [number, number, number]> = {
  "clay loam": [33, 34, 33],
  clay: [20, 30, 50],
  "silty clay": [8, 47, 45],
  "silty clay loam": [10, 55, 35],
  "sandy clay": [50, 8, 42],
  "sandy clay loam": [55, 15, 30],
  "silt loam": [20, 60, 20],
  silt: [8, 84, 8],
  "sandy loam": [65, 20, 15],
  "loamy sand": [80, 12, 8],
  sand: [88, 6, 6],
  loam: [40, 40, 20],
};

function textureLayers(book: SoilBook, fieldId: string, zoneId: string, name: string): { sand: number; silt: number; clay: number; sum: number } | null {
  const rows = (book.results ?? []).filter((item) => item.fieldId === fieldId && item.test === "jar" && typeof item.sand === "number" && typeof item.silt === "number" && typeof item.clay === "number" && (zoneId === "" || item.zoneId === zoneId || item.zoneId === ""));
  rows.sort((a, b) => (a.date < b.date ? 1 : -1));
  const hit = rows[0];
  const known = CLASS_LAYERS[name.trim().toLowerCase()];
  const sand = hit?.sand ?? known?.[0];
  const silt = hit?.silt ?? known?.[1];
  const clay = hit?.clay ?? known?.[2];
  if (sand == null || silt == null || clay == null) return null;
  const sum = sand + silt + clay;
  if (sum <= 0) return null;
  return { sand, silt, clay, sum };
}

function dayBit(date: string, today: string): string {
  if (!date) return "";
  if (date.slice(0, 10) === today.slice(0, 10)) return "today";
  return formatDay(date);
}

function UnitRow(props: { facts: SoilFacts; sample: boolean; today: string }) {
  const setup = setupLine(props.facts, props.sample);
  const missing: string[] = [];
  if (!props.facts.crop.trim()) missing.push("CROP");
  if (!setup.name) missing.push("TEXTURE");
  const ready = missing.length === 0;
  const when = props.facts.texture ? dayBit(props.facts.texture.date, props.today) : "";
  const sourceLine = !setup.name
    ? "Source —"
    : setup.source === "Jar"
      ? `Jar test${when ? ` · ${when}` : ""}`
      : `Lab${when ? ` · ${when}` : ""}`;
  const cec = props.facts.cec != null ? String(props.facts.cec) : "—";
  return (
    <article className="sl-unit">
      <header>
        <h3>Unit setup</h3>
        <em className={ready ? "is-ready" : ""}>{ready ? "READY" : `NEEDS ${missing.join(" · ")}`}</em>
      </header>
      <div>
        <p><span>Crop</span><b className={props.facts.crop ? "" : "is-empty"}> {props.facts.crop || "Not set"}</b></p>
        <p><span>Texture</span><b className={setup.name ? "" : "is-empty"}> {setup.name || "Not set"}</b><small> {sourceLine}</small></p>
        <p><span>CEC</span><b className={cec === "—" ? "is-empty" : ""}> {cec}</b></p>
        <p><span>Extraction</span><b className={setup.extraction ? "" : "is-empty"}> {setup.extraction || "—"}</b></p>
      </div>
    </article>
  );
}

function CondNotes(props: {
  notes: SoilBook["notes"];
  facts: SoilFacts;
  zoneId: string;
  onPostLabor: (varietalId?: string) => void;
}) {
  const locked = conditioningPlan(props.facts).locked;
  return (
    <section className="sl-notes" aria-label="Notes">
      <div className="sl-notes-head"><h3>Notes</h3><span>{props.notes.length} notes · {props.notes.filter((note) => note.laborHours).length} with labor</span></div>
      {props.notes.length === 0 ? <p className="sl-notes-empty">No notes yet.</p> : props.notes.map((note) => {
        const Icon = note.title === "Cover crop" ? Droplets : note.title === "Gypsum" ? FileText : UserRound;
        const rank = fitRank(note);
        return (
          <article key={note.id}>
            <header>
              <i><Icon size={16} /></i>
              <b>{note.title}</b>
              <time>{formatDay(note.date)}</time>
            </header>
            <p>{note.where}</p>
            {rank > 0 ? <em className="sl-fit-tag">{fitTag(rank)}</em> : null}
            {note.laborHours ? (locked
              ? <span className="sl-labor is-text"><Clock size={14} /> Labor · {note.laborHours} h</span>
              : <button type="button" className="sl-labor" onClick={() => props.onPostLabor(props.zoneId || undefined)}><Clock size={14} /> Labor · {note.laborHours} h</button>) : null}
          </article>
        );
      })}
    </section>
  );
}

function BroadcastList(props: {
  doc: FieldDoc;
  book: SoilBook;
  zoneId: string;
  today: string;
  zoneName: string;
  plan: Extract<ReturnType<typeof conditioningPlan>, { locked: false }>;
}) {
  const engine = broadcastTips(props.plan.broadcast, props.book.dismissed, props.zoneId);
  const take = (id: string, title: string, from: string) => {
    addNote({
      fieldId: props.doc.id,
      zoneId: props.zoneId,
      date: props.today,
      title,
      where: props.zoneName,
      note: from,
      laborHours: null,
      nudge: 0,
    });
    dismissPath(`amend:${props.zoneId}:${id}`);
  };
  return (
    <>
      {engine.length === 0 ? (
        <p className="sl-good"><b>✓</b> Structure looks good</p>
      ) : (
        <>
          <div className="sl-sec sl-broadcast-head"><h3>Broadcast</h3><span>{engine.length}</span></div>
          {engine.map((item) => (
            <article key={item.id} className="sl-rec">
              <header>
                <i>{item.id === "gypsum" ? <Droplets size={16} /> : <Sprout size={16} />}</i>
                <span><b>{item.name}</b><small>{item.because}</small></span>
              </header>
              <div>
                <button type="button" onClick={() => take(item.id, item.name, item.because)}>Add to Conditioning</button>
                <button type="button" className="is-skip" onClick={() => dismissPath(`amend:${props.zoneId}:${item.id}`)}>Skip</button>
              </div>
            </article>
          ))}
        </>
      )}
    </>
  );
}
function ConditionBlock(props: {
  doc: FieldDoc;
  book: SoilBook;
  zoneId: string;
  today: string;
  sample: boolean;
  facts: SoilFacts;
  notes: SoilBook["notes"];
  onStartJar: (zoneId: string) => void;
  onPostLabor: (varietalId?: string) => void;
}) {
  const plan = conditioningPlan(props.facts);
  const [askZone, setAskZone] = useState(false);
  const zoneName = props.facts.zoneName || props.doc.name;
  return (
    <>
      <UnitRow facts={props.facts} sample={props.sample} today={props.today} />
      {plan.locked ? (
        <div className="sl-gate">
          <i><Lock size={18} /></i>
          <h3>{plan.missing.includes("crop") && plan.missing.includes("texture") ? "Crop + texture unlock Conditioning" : plan.missing.includes("crop") ? "Crop unlocks Conditioning" : "Texture unlocks Conditioning"}</h3>
          <p>{plan.missing.includes("texture") ? "Run a Jar test to read sand, silt, and clay. Conditioning stays closed until texture is known." : "Set the crop on this block. Conditioning stays closed until the crop is known."}</p>
          {plan.missing.includes("texture") ? <button type="button" onClick={() => setAskZone(true)}>Start Jar test</button> : null}
          {askZone ? <ZonePick doc={props.doc} onPick={props.onStartJar} /> : null}
        </div>
      ) : (
        <BroadcastList
          doc={props.doc}
          book={props.book}
          zoneId={props.zoneId}
          today={props.today}
          zoneName={zoneName}
          plan={plan}
        />
      )}
      {!plan.locked && props.notes.some((note) => !note.id.startsWith("sample-")) ? (
        <div className="sl-notes">
          {props.notes.filter((note) => !note.id.startsWith("sample-")).map((note) => {
            const Icon = note.title === "Cover crop" ? Droplets : note.title === "Gypsum" ? FileText : UserRound;
            return (
              <article key={note.id}>
                <header>
                  <i><Icon size={16} /></i>
                  <b>{note.title}</b>
                  <time>{formatDay(note.date)}</time>
                </header>
                <p>{note.where}</p>
                {note.laborHours ? <button type="button" className="sl-labor" onClick={() => props.onPostLabor(props.zoneId || undefined)}><Clock size={14} /> Labor · {note.laborHours} h</button> : null}
              </article>
            );
          })}
        </div>
      ) : null}
      {plan.locked ? <p className="sl-foot">Crop + texture unlock Conditioning.</p> : null}
    </>
  );
}

function LabFacts(props: { fieldId: string; zoneId: string; texture: string; cec: number | null; extraction: string; sodic: boolean }) {
  const [texture, setTexture] = useState(props.texture);
  const [cec, setCec] = useState(props.cec == null ? "" : String(props.cec));
  const [extraction, setExtraction] = useState(props.extraction);
  const [sodic, setSodic] = useState(props.sodic);
  useEffect(() => {
    setTexture(props.texture);
    setCec(props.cec == null ? "" : String(props.cec));
    setExtraction(props.extraction);
    setSodic(props.sodic);
  }, [props.fieldId, props.zoneId, props.texture, props.cec, props.extraction, props.sodic]);
  return (
    <form className="sl-form" onSubmit={(event) => {
      event.preventDefault();
      const cecValue = cec.trim() === "" ? null : Number(cec);
      if (cecValue != null && !Number.isFinite(cecValue)) return;
      patchLab(props.fieldId, props.zoneId, {
        texture: texture.trim().slice(0, 40),
        cec: cecValue,
        extraction: extraction.trim().slice(0, 40),
        sodic,
      });
    }}>
      <label>Lab texture<input value={texture} onChange={(event) => setTexture(event.target.value)} /></label>
      <label>CEC<input inputMode="decimal" value={cec} onChange={(event) => setCec(event.target.value)} /></label>
      <label>Extraction<input value={extraction} onChange={(event) => setExtraction(event.target.value)} /></label>
      <label className="sl-check"><input type="checkbox" checked={sodic} onChange={(event) => setSodic(event.target.checked)} /> Sodic · lab confirmed</label>
      <button type="submit">Save lab report</button>
    </form>
  );
}

function TestForm(props: {
  test: string;
  element: Nutrient | null;
  method: SoilMethod;
  today: string;
  locked: boolean;
  nitrate?: boolean;
  side?: "soil" | "plant";
  fieldId: string;
  zoneId: string;
  onDone: () => void;
}) {
  const [value, setValue] = useState("50");
  const [dilution, setDilution] = useState("1");
  const [no3, setNo3] = useState("");
  const [sap, setSap] = useState("");
  const [note, setNote] = useState("");
  const save = () => {
    if (props.nitrate) {
      const ppm = Number(no3);
      if (!Number.isFinite(ppm)) return;
      addReading({
        fieldId: props.fieldId,
        zoneId: props.zoneId,
        side: "plant",
        element: "N",
        value: Math.max(0, Math.min(100, ppm * SOIL_CONFIG.nitratePpmToIndex)),
        method: "Meter",
        date: props.today,
        test: props.test,
        lockedLab: false,
        note: `Dilution ${dilution} · NO3-N ${no3} · Sap K ${sap}`,
      });
      props.onDone();
      return;
    }
    if (!props.element) {
      addTestLog({ fieldId: props.fieldId, zoneId: props.zoneId, test: props.test, date: props.today, status: "logged", note: note.slice(0, 160) });
      props.onDone();
      return;
    }
    const n = Number(value);
    if (!Number.isFinite(n)) return;
    addReading({
      fieldId: props.fieldId,
      zoneId: props.zoneId,
      side: props.side ?? "soil",
      element: props.element,
      value: Math.max(0, Math.min(100, n)),
      method: props.method,
      date: props.today,
      test: props.test,
      lockedLab: props.locked,
    });
    props.onDone();
  };
  return (
    <form className="sl-form" onSubmit={(event) => { event.preventDefault(); save(); }}>
      {props.nitrate ? (
        <>
          <label>Dilution x<input value={dilution} onChange={(event) => setDilution(event.target.value)} inputMode="decimal" /></label>
          <label>NO3-N ppm<input value={no3} onChange={(event) => setNo3(event.target.value)} inputMode="decimal" /></label>
          <label>Sap K ppm<input value={sap} onChange={(event) => setSap(event.target.value)} inputMode="decimal" /></label>
        </>
      ) : props.element ? (
        <label>Sample index 0–100<input value={value} onChange={(event) => setValue(event.target.value)} inputMode="decimal" /></label>
      ) : (
        <label>Note<input value={note} onChange={(event) => setNote(event.target.value)} /></label>
      )}
      <button type="submit">{props.locked ? "Suggest" : "Save"}</button>
    </form>
  );
}
