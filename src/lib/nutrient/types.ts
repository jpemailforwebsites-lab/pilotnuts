export type ElementCode = "N" | "P" | "K" | "Ca" | "Mg" | "S" | "Fe" | "Mn" | "Zn" | "Cu" | "B" | "Mo";
export interface ProductAnalysis {
  productId: string;
  element: ElementCode;
  fraction: number;
}
export interface BudgetTarget {
  blockId: string;
  element: ElementCode;
  targetG: number;
  source: "soil" | "tissue" | "user";
}
export interface AppliedLine {
  sendId: string;
  blockId: string;
  productId: string;
  amountG: number;
  date: string;
}
export interface HarvestEntry {
  id: string;
  blockId: string;
  crop: string;
  yieldAmount: number;
  yieldUnit: string;
  date: string;
}
export interface RemovalRate {
  crop: string;
  element: ElementCode;
  gPerUnit: number | null;
  unit: string;
}
export interface LabMapping {
  labName: string;
  columns: { header: string; element: ElementCode; unit: string }[];
}
export interface LabResult {
  id: string;
  blockId: string;
  labName: string;
  fileName: string;
  fileDate: string;
  kind: "soil" | "tissue";
  values: { element: ElementCode; amount: number; unit: string }[];
}
export interface LotCost {
  productId: string;
  costPerUnit: number | null;
  unit: string;
}
