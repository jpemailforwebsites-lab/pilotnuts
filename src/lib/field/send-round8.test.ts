import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { blankField } from "./doc.ts";
import {
  commitSendPair,
  orphanUsedMovements,
  readSendLog,
  recoverSendsFromMovements,
  recoverSendId,
  saveFieldKeepingSends,
  SEND_LOG_KEY,
  sendFromEntry,
  stampRecoveredClocks,
  tombstoneSends,
} from "./send-log.ts";
import { readStoredLedger, recordUsed, LEDGER_STORAGE_KEY } from "../stock/ledger.ts";
import { timelineRows } from "./timeline.ts";
import { appliedElemental } from "./season-plan.ts";
import type { FertilizerEntry, FieldDoc } from "./types.ts";

function memory() {
  const store = new Map<string, string>();
  const localStorage = {
    getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
    setItem: (key: string, value: string) => { store.set(key, String(value)); },
    removeItem: (key: string) => { store.delete(key); },
    clear: () => { store.clear(); },
    key: (index: number) => [...store.keys()][index] ?? null,
    get length() { return store.size; },
  };
  Object.defineProperty(globalThis, "localStorage", { value: localStorage, configurable: true });
  Object.defineProperty(globalThis, "window", {
    value: { localStorage, dispatchEvent: () => true, addEventListener: () => undefined, removeEventListener: () => undefined },
    configurable: true,
  });
}

function field(): FieldDoc {
  return blankField({
    id: "r6",
    name: "R6 Test",
    rows: 2,
    vinesPerRow: 2,
    vineFt: 6,
    rowFt: 10,
    headlandFt: 0,
    lat: 33.4,
    lon: -112,
    elevationFt: 1000,
    weatherZip: "85001",
    now: "2026-11-13T12:00:00.000Z",
  });
}

function fert(id: string, lb: number): FertilizerEntry {
  return {
    id,
    date: "2026-11-13",
    product: "R6 Urea",
    lbNPerAcre: 1,
    varietalId: "",
    note: `Broadcast · ${lb} lb total`,
    containers: lb,
    eventId: id,
  };
}

function sendLb(doc: FieldDoc): number {
  return doc.fertilizers.reduce((sum, row) => sum + (row.containers ?? 0), 0);
}

function moveLb(): number {
  return readStoredLedger()
    .filter((row) => row.type === "Used" && !row.deletedAt)
    .reduce((sum, row) => sum + Math.abs(row.quantity), 0);
}

test("two tabs each send once and a field save cannot drop either", () => {
  const orders = [
    ["A", "B"],
    ["B", "A"],
    ["A", "save", "B"],
    ["B", "save", "A"],
    ["A", "B", "save"],
    ["B", "A", "save"],
    ["save", "A", "B"],
    ["A", "save", "B", "save"],
    ["B", "save", "A", "save"],
    ["A", "B", "save", "save"],
  ];
  for (const steps of orders) {
    memory();
    let doc = field();
    const tab = { fertilizers: [] as FertilizerEntry[] };
    for (const step of steps) {
      if (step === "save") {
        doc = saveFieldKeepingSends({ ...doc, fertilizers: tab.fertilizers, name: "R6 Test" });
        continue;
      }
      const lb = step === "A" ? 1 : 2;
      const entry = fert(step, lb);
      tab.fertilizers = [entry];
      commitSendPair([sendFromEntry(doc.id, "soil", entry, entry.id)], [recordUsed("r6", lb, "lb", entry.id)]);
      doc = saveFieldKeepingSends({ ...doc, fertilizers: tab.fertilizers });
    }
    const reloaded = saveFieldKeepingSends({ ...field(), fertilizers: [] });
    const ids = reloaded.fertilizers.map((row) => row.id).sort();
    assert.deepEqual(ids, ["A", "B"], steps.join(" "));
    assert.equal(reloaded.fertilizers.find((row) => row.id === "A")?.containers, 1);
    assert.equal(reloaded.fertilizers.find((row) => row.id === "B")?.containers, 2);
    assert.equal(sendLb(reloaded), 3);
    assert.equal(moveLb(), 3);
    assert.equal(new Set(readSendLog().map((row) => row.id)).size, readSendLog().length);
  }
});

test("a field save after the other tab sent does not drop that send", () => {
  memory();
  const doc = field();
  const entry = fert("noon", 2);
  commitSendPair([sendFromEntry(doc.id, "soil", entry, entry.id)], [recordUsed("r6", 2, "lb", entry.id)]);
  const saved = saveFieldKeepingSends({ ...doc, fertilizers: [], rows: 4 });
  assert.equal(saved.rows, 4);
  assert.equal(saved.fertilizers.length, 1);
  assert.equal(saved.fertilizers[0]?.id, "noon");
  assert.equal(readStoredLedger().filter((row) => row.sourceId === "noon").length, 1);
});

test("orphan movements are listed, not recovered, and deleting a recovered send leaves the movement", () => {
  memory();
  localStorage.setItem(LEDGER_STORAGE_KEY, JSON.stringify([
    recordUsed("r6", 2, "lb", "lost-1258"),
    recordUsed("r6", 1, "lb", "lost-tab-a"),
  ]));
  const names = new Map([["r6", "R6 Urea"]]);
  const added = recoverSendsFromMovements(readStoredLedger(), [field()], names);
  assert.equal(added, 0);
  const again = recoverSendsFromMovements(readStoredLedger(), [field()], names);
  assert.equal(again, 0);
  assert.equal(readSendLog().some((row) => row.id.startsWith("recover-") && !row.deletedAt), false);
  const orphans = orphanUsedMovements(readStoredLedger(), readSendLog(), [field()]);
  assert.equal(orphans.length, 2);
  assert.ok(orphans.some((row) => row.sourceId === "lost-1258"));
  assert.ok(orphans.some((row) => row.sourceId === "lost-tab-a"));
  assert.equal(readStoredLedger().length, 2);
  const move = readStoredLedger().find((row) => row.sourceId === "lost-1258")!;
  const recoveredId = recoverSendId(move.id);
  localStorage.setItem(SEND_LOG_KEY, JSON.stringify([{
    id: recoveredId,
    fieldId: "r6",
    kind: "soil" as const,
    updatedAt: "2026-11-13T21:00:00.000Z",
    deletedAt: null,
    recovered: true,
    stockId: move.id,
    entry: {
      id: recoveredId,
      date: move.date,
      product: "R6 Urea",
      lbNPerAcre: 0,
      varietalId: "",
      note: `Recovered · ${Math.abs(move.quantity)} lb total`,
      containers: Math.abs(move.quantity),
      bottleId: "r6",
      eventId: recoveredId,
    },
  }]));
  const shown = saveFieldKeepingSends({ ...field(), fertilizers: [] });
  assert.equal(shown.fertilizers.some((row) => row.id === recoveredId), true);
  tombstoneSends([recoveredId]);
  const afterDelete = saveFieldKeepingSends({ ...shown, fertilizers: shown.fertilizers });
  assert.equal(afterDelete.fertilizers.some((row) => row.id === recoveredId), false);
  assert.equal(readStoredLedger().some((row) => row.sourceId === "lost-1258"), true);
});

test("round 8 titles and empty actions are shared", () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
  const title = read("../../components/field/page-title.tsx");
  assert.match(title, /page-title/);
  for (const file of [
    "../../components/apply/ApplyComposer.tsx",
    "../../components/field/plan-screen.tsx",
    "../../components/field/data-landing.tsx",
    "../../components/stock/StockCabinets.tsx",
  ]) {
    assert.match(read(file), /PageTitle/);
  }
  const plan = read("../../components/field/plan-screen.tsx");
  const planEmpty = plan.slice(plan.indexOf("if (!doc || !summary)"), plan.indexOf("const scopeName"));
  assert.match(planEmpty, /SetupFieldCard/);
  assert.doesNotMatch(planEmpty, /TipsButton/);
  const setup = read("../../components/field/setup-field-card.tsx");
  assert.match(setup, /Set up field/);
  assert.match(setup, /No field yet/);
  const apply = read("../../components/apply/ApplyComposer.tsx");
  assert.match(apply.slice(apply.lastIndexOf("if (!doc)")), /SetupFieldCard/);
  const css = read("../../season-ui.css");
  assert.match(css, /\.nf-empty \{ padding:12px 14px/);
  assert.match(read("../../../migrations/0015_send_records.sql"), /send_records/);
  assert.equal(SEND_LOG_KEY, "fieldview.sends.v1");
});

function clockOf(iso: string): string {
  const date = new Date(iso);
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

test("a recovered send keeps the movement clock, name, and method without a duplicate", () => {
  memory();
  const early = recordUsed("r6", 2, "lb", "lost-1258");
  early.updatedAt = "2026-11-13T19:58:00.000Z";
  early.date = "2026-11-13";
  const late = recordUsed("r6", 1, "lb", "lost-tab-a");
  late.updatedAt = "2026-11-13T20:56:00.000Z";
  late.date = "2026-11-13";
  late.sourceLabel = "Apply send lost-t · Broadcast";
  localStorage.setItem(LEDGER_STORAGE_KEY, JSON.stringify([early, late]));
  const stored = [early, late].map((move) => ({
    id: move.sourceId!,
    fieldId: "r6",
    kind: "soil" as const,
    updatedAt: "2026-11-13T21:00:00.000Z",
    deletedAt: null,
    recovered: true,
    stockId: move.sourceId!,
    entry: {
      id: move.sourceId!,
      date: "2026-11-13",
      product: move.sourceId === "lost-1258" ? "Recovered product" : "R6 Urea",
      lbNPerAcre: 0,
      varietalId: "",
      note: `Recovered · ${Math.abs(move.quantity)} lb total`,
      containers: Math.abs(move.quantity),
      bottleId: "r6",
      eventId: move.sourceId!,
    },
  }));
  localStorage.setItem(SEND_LOG_KEY, JSON.stringify(stored));
  const names = new Map([["r6", "R6 Urea"]]);
  assert.equal(stampRecoveredClocks(readStoredLedger(), names), 2);
  assert.equal(stampRecoveredClocks(readStoredLedger(), names), 0);
  assert.equal(recoverSendsFromMovements(readStoredLedger(), [field()], names), 0);
  assert.equal(readSendLog().length, 2);
  const two = readSendLog().find((row) => row.id === "lost-1258");
  const one = readSendLog().find((row) => row.id === "lost-tab-a");
  assert.equal(two?.entry.product, "R6 Urea");
  assert.equal(two?.entry.time, clockOf(early.updatedAt!));
  assert.equal(two?.entry.method, undefined);
  assert.equal(one?.entry.product, "R6 Urea");
  assert.equal(one?.entry.time, clockOf(late.updatedAt!));
  assert.equal(one?.entry.method, "broadcast");
  const shown = saveFieldKeepingSends({ ...field(), fertilizers: [] });
  const feed = timelineRows(shown, "field", 2026).filter((row) => row.type === "send");
  assert.deepEqual(feed.map((row) => row.id), ["send:soil:lost-tab-a", "send:soil:lost-1258"]);
  assert.equal(feed[0]?.recovered, true);
  assert.equal(feed[1]?.recovered, true);
  assert.match(feed[0]?.sub ?? "", /Broadcast/);
  assert.match(feed[1]?.sub ?? "", /Soil/);
  assert.match(feed[0]?.title ?? "", /R6 Urea/);
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
  assert.match(read("../../components/field/data-landing.tsx"), /tl-recovered">Recovered/);
  assert.match(read("../../components/field/send-sheet.tsx"), /sd-recovered">Recovered/);
  const css = read("../../season-ui.css");
  assert.match(css, /\.page\.stock-page \{ padding-left:8px; padding-right:8px; \}/);
  assert.match(css, /\.dt-page > \.dt-top, \.dt-page > \.fx-body \{ padding-left:8px; padding-right:8px; \}/);
});

test("orphan movements next to real sends are not merged and the pounds match", () => {
  memory();
  const doc = field();
  const product = "urea";
  const names = new Map([[product, "R6 Urea"]]);
  const products = new Map([[product, { form: "dry" as const, unit: "lb", density: null, analysis: { N: 100 }, pkBasis: "elemental" as const }]]);
  const realSend = (id: string, lb: number, time: string, iso: string) => {
    const entry: FertilizerEntry = {
      ...fert(id, lb),
      time,
      method: "broadcast",
      bottleId: product,
      nutrients: { N: lb },
      note: `Broadcast · ${lb} lb total`,
    };
    const move = {
      ...recordUsed(product, lb, "lb", id),
      id: `mov-${id}`,
      updatedAt: iso,
      date: "2026-11-13",
      sourceLabel: `Apply send ${id} · Broadcast`,
    };
    return { entry, move };
  };
  const noon = realSend("evt-a", 2, "13:56", "2026-11-13T20:56:00.000Z");
  const one = realSend("evt-b", 2, "13:01", "2026-11-13T20:01:00.000Z");
  const earlier = realSend("evt-c", 2, "12:55", "2026-11-13T19:55:00.000Z");
  earlier.entry = { ...earlier.entry, note: `Recovered · ${earlier.entry.note}` };
  const timed = {
    ...recordUsed(product, 2, "lb", "lost-timed"),
    id: "mov-timed",
    updatedAt: "2026-11-13T18:30:00.000Z",
    date: "2026-11-13",
  };
  const bare = {
    ...recordUsed(product, 2, "lb", "lost-bare"),
    id: "mov-bare",
    date: "2026-11-13",
    lotId: "lot-urea",
    sourceLabel: "Apply send lost-bare",
  };
  delete bare.updatedAt;
  const received = {
    id: "mov-recv",
    productId: product,
    type: "Received" as const,
    quantity: 50,
    unit: "lb",
    date: "2026-11-13",
    lotId: "lot-urea",
    updatedAt: "2026-11-13T16:05:00.000Z",
    sourceLabel: "Receive",
  };
  const merged = {
    id: "bad-merge",
    fieldId: "r6",
    kind: "soil" as const,
    updatedAt: "2026-11-13T21:00:00.000Z",
    deletedAt: null,
    recovered: true,
    stockId: "mov-timed",
    entry: {
      id: "bad-merge",
      date: "2026-11-13",
      time: "",
      product: "R6 Urea",
      lbNPerAcre: 0,
      varietalId: "",
      note: "Recovered · 2 lb total",
      containers: 2,
      bottleId: product,
      eventId: "evt-a",
      nutrients: { N: 2 },
    },
  };
  const sends = [noon, one, earlier].map(({ entry }) => sendFromEntry(doc.id, "soil", entry, entry.id));
  sends[2] = { ...sends[2], recovered: true };
  localStorage.setItem(SEND_LOG_KEY, JSON.stringify([...sends, merged]));
  localStorage.setItem(LEDGER_STORAGE_KEY, JSON.stringify([noon.move, one.move, earlier.move, timed, bare, received]));
  const lots = [{ id: "lot-urea", updatedAt: "2026-11-13T16:05:00.000Z", receivedDate: "2026-11-13T16:05:00.000Z" }];
  assert.ok(recoverSendsFromMovements(readStoredLedger(), [doc], names, products, lots) > 0);
  assert.equal(recoverSendsFromMovements(readStoredLedger(), [doc], names, products, lots), 0);
  stampRecoveredClocks(readStoredLedger(), names, lots);
  assert.equal(stampRecoveredClocks(readStoredLedger(), names, lots), 0);
  const live = readSendLog().filter((row) => !row.deletedAt);
  assert.equal(new Set(live.map((row) => row.id)).size, live.length);
  for (const id of ["evt-a", "evt-b", "evt-c"]) {
    const row = live.find((item) => item.id === id);
    assert.ok(row, id);
    assert.equal(row.recovered, false);
    assert.doesNotMatch(row.entry.note ?? "", /^Recovered/);
    assert.equal(row.entry.eventId, id);
  }
  assert.match(live.find((row) => row.id === "evt-c")?.entry.note ?? "", /^Broadcast/);
  assert.equal(live.some((row) => row.id === "recover-mov-timed" && !row.deletedAt), false);
  assert.equal(live.some((row) => row.id === "recover-mov-bare" && !row.deletedAt), false);
  const orphans = orphanUsedMovements(readStoredLedger(), live, [doc]);
  assert.ok(orphans.some((row) => row.id === "mov-timed"));
  assert.ok(orphans.some((row) => row.id === "mov-bare"));
  assert.equal(live.filter((row) => row.entry.eventId === "evt-a").length, 1);
  const shown = saveFieldKeepingSends({ ...doc, fertilizers: [] });
  const feed = timelineRows(shown, "field", 2026).filter((row) => row.type === "send");
  assert.equal(feed.length, 3);
  for (const row of feed) assert.equal(row.right, "1 item");
  for (const time of ["1:56 pm", "1:01 pm", "12:55 pm"]) {
    const row = feed.find((item) => item.sub.includes(time));
    assert.ok(row, time);
    assert.equal(row.recovered, undefined);
  }
  assert.equal(feed.filter((row) => row.recovered && /Broadcast/.test(row.sub)).length, 0);
  const pounds = shown.fertilizers.reduce((sum, row) => sum + (row.containers ?? 0), 0);
  assert.equal(pounds, 6);
  assert.equal(moveLb(), 10);
  assert.equal(Math.round(appliedElemental(shown, "field", "N", 2026).lb * 1000) / 1000, 6);
});
