import type { LabSheet } from "./types.ts";

/** Marquette petiole used by the results mock. Numbers are the printed lab values. */
const agroone1: LabSheet = {
  id: "agroone-1",
  name: "Marquette",
  lab: "Agro-One",
  type: "petiole",
  date: "08/14/2019",
  stage: "Petiole",
  variety: "Marquette",
  sampleNum: "1",
  file: "",
  pH: null,
  values: {
    N: { value: 0.75, unit: "%", rangeText: "0.8–1.2" },
    K: { value: 1.45, unit: "%" },
    P: { value: 0.122, unit: "%" },
    Ca: { value: 1.58, unit: "%" },
    Mg: { value: 0.392, unit: "%" },
    Mn: { value: 65, unit: "ppm" },
    Fe: { value: 34.8, unit: "ppm" },
    Cu: { value: 66.75, unit: "ppm" },
    B: { value: 39, unit: "ppm" },
    Zn: { value: 51.6, unit: "ppm" },
    S: { value: 0.18, unit: "%" },
  },
};

/** Second Agro-One sheet: sulfur below the printed tissue range. */
const agroone2: LabSheet = {
  id: "agroone-2",
  name: "Sample 2",
  lab: "Agro-One",
  type: "petiole",
  date: "08/14/2019",
  stage: "Petiole",
  variety: "Sample 2",
  sampleNum: "2",
  file: "",
  pH: null,
  values: {
    S: { value: 0.05, unit: "%" },
  },
};

export const builtInSheets: LabSheet[] = [agroone1, agroone2];
