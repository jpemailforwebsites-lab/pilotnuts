export type BudgetAmount = number | string | null;

export type LabValue = { value: number; unit: string; rangeText?: string; method?: string };

export type LabSheet = {
  id: string;
  name: string;
  lab: string;
  type: "petiole" | "soil" | string;
  date: string;
  stage: string;
  variety: string;
  sampleNum?: string;
  file?: string;
  values: Record<string, LabValue>;
  pH: number | null;
};

export type NutrientResult = {
  key: string;
  value: number;
  unit: string;
  plainRead: string;
  needsAction: boolean;
  rate: string;
  stageAdvice: string;
  caution: string;
  rangeText: string;
};

export type SheetAnalysis = {
  allNutrients: NutrientResult[];
  budget: { soil: Record<string, BudgetAmount> };
};
