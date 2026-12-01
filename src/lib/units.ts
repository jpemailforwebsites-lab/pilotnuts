export type MassUnit = "lb" | "oz" | "kg" | "g";
export type VolumeUnit = "gal" | "L" | "ml" | "fl oz";

const MASS: Record<MassUnit, number> = {
  lb: 453.59237,
  oz: 28.349523125,
  kg: 1000,
  g: 1,
};

const VOLUME: Record<VolumeUnit, number> = {
  gal: 3785.411784,
  L: 1000,
  ml: 1,
  "fl oz": 29.5735295625,
};

export function toGrams(amount: number, unit: MassUnit): number {
  return amount * (MASS[unit] ?? 1);
}

export function fromGrams(grams: number, unit: MassUnit): number {
  return grams / (MASS[unit] ?? 1);
}

export function convertMass(amount: number, from: MassUnit, to: MassUnit): number {
  if (from === to) return amount;
  return fromGrams(toGrams(amount, from), to);
}

export function toMl(amount: number, unit: VolumeUnit): number {
  return amount * (VOLUME[unit] ?? 1);
}

export function fromMl(ml: number, unit: VolumeUnit): number {
  return ml / (VOLUME[unit] ?? 1);
}

export function convertVolume(amount: number, from: VolumeUnit, to: VolumeUnit): number {
  if (from === to) return amount;
  return fromMl(toMl(amount, from), to);
}

export function formatAmount(amount: number, unit: string): string {
  const n = Number.isFinite(amount) ? amount : 0;
  const abs = Math.abs(n);
  const digits = abs >= 100 ? 0 : abs >= 10 ? 1 : 2;
  return `${n.toFixed(digits)} ${unit}`;
}

export function formatAmountFixed(amount: number, unit: string): string {
  const n = Number.isFinite(amount) ? amount : 0;
  return `${n.toFixed(2)} ${unit}`;
}

export function canConvert(from: string, to: string, kind: "mass" | "volume"): boolean {
  if (kind === "mass") return from in MASS && to in MASS;
  return from in VOLUME && to in VOLUME;
}
