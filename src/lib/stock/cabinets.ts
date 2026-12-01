/** Stock cabinets as shown on the live Stock tab. Stored only in this browser. */

import { noteDeviceWrite } from "../field/device-queue.ts";

export const CABINETS_KEY = "fieldview.stock.cabinets.v1";
export const CABINET_PLACE_KEY = "fieldview.stock.cabinet-place.v1";
export const CABINET_ORDER_KEY = "fieldview.stock.cabinet-order.v1";

export const CABINET_COLORS = ["#e0b84c", "#6e8f62", "#6e7f99", "#8d6d78", "#9a8560", "#c45c4a"] as const;

export type Cabinet = { id: string; name: string; place: string; color: string | null };

export const EXAMPLE_CABINETS: { id: string; name: string; place: string; color: string; test: RegExp }[] = [
  { id: "ex-foliar", name: "Foliar", place: "Shed A", color: "#e0b84c", test: /kelp|solubor|fish|calcium chloride|zinc sulfate|potassium nitrate/i },
  { id: "ex-bio", name: "Biologicals", place: "Fridge", color: "#8d6d78", test: /bacillus|humic|trichoderma|myco/i },
  { id: "ex-soil", name: "Soil amend.", place: "Barn", color: "#9a8560", test: /gypsum|lime|compost|manure|calcium nitrate/i },
  { id: "ex-irr", name: "Irrigation", place: "Pump house", color: "#6e7f99", test: /drip|emit|hose|valve/i },
];

export function exampleCabinetId(name: string): string | null {
  return EXAMPLE_CABINETS.find((cabinet) => cabinet.test.test(name))?.id ?? null;
}

export function readJson<T>(key: string, fallback: T): T {
  if (typeof localStorage === "undefined") return fallback;
  try {
    return (JSON.parse(localStorage.getItem(key) || "null") as T | null) ?? fallback;
  } catch {
    return fallback;
  }
}

export function writeJson(key: string, value: unknown) {
  if (typeof localStorage === "undefined") return;
  localStorage.setItem(key, JSON.stringify(value));
  noteDeviceWrite();
}

export function readCabinets(): Cabinet[] {
  return readJson<unknown[]>(CABINETS_KEY, []).filter((row): row is Cabinet => {
    return !!row && typeof row === "object" && typeof (row as Cabinet).name === "string" && (row as Cabinet).name.trim().length > 0;
  });
}

export function readPlacement(): Record<string, string> {
  const raw = readJson<unknown>(CABINET_PLACE_KEY, {});
  return raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, string>) : {};
}

export function readOrder(): string[] {
  return readJson<unknown[]>(CABINET_ORDER_KEY, []).filter((id): id is string => typeof id === "string");
}

/** Where a product sits. Example cabinets apply only when the book is sample data and the user has saved none. */
export function placedCabinetId(productId: string, name: string, placement: Record<string, string>, example: boolean): string {
  if (placement[productId]) return placement[productId];
  if (example) return exampleCabinetId(name) ?? "unsorted";
  return "unsorted";
}
