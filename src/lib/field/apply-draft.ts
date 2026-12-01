/**
 * Apply mix kept in memory while the Apply tab is unmounted.
 * Apply this adds a product here. Send still goes through ApplyComposer.
 */
export type ApplyMethod = "fertigation" | "broadcast" | "foliar";
export type ApplyLoaded = { id: string; qty: string };

export type ApplyDraft = {
  token: number;
  fieldId: string;
  loaded: ApplyLoaded[];
  method: ApplyMethod;
  whole: boolean;
  picked: string[];
  /** The next Apply open should select Whole field. Cleared after that open. */
  wholeForced: boolean;
};

let draft: ApplyDraft = emptyApplyDraft();

function emptyApplyDraft(): ApplyDraft {
  return { token: 0, fieldId: "", loaded: [], method: "fertigation", whole: true, picked: [], wholeForced: false };
}

export function readApplyDraft(): ApplyDraft {
  return {
    ...draft,
    loaded: draft.loaded.map((row) => ({ ...row })),
    picked: [...draft.picked],
  };
}

export function writeApplyDraft(next: ApplyDraft) {
  draft = {
    ...next,
    loaded: next.loaded.map((row) => ({ ...row })),
    picked: [...next.picked],
  };
}

export function resetApplyDraft() {
  draft = emptyApplyDraft();
}

/** Add this product to the current mix. Does not clear other products or write a send. */
export function queueApplyProduct(input: { id: string; route: "soil" | "foliar" | null; form?: "dry" | "liquid" | null }) {
  const current = readApplyDraft();
  const loaded = current.loaded.some((row) => row.id === input.id)
    ? current.loaded
    : [...current.loaded, { id: input.id, qty: "" }];
  let method = current.method;
  if (input.route === "foliar") method = "foliar";
  else if (input.route === "soil" && input.form === "dry") method = "broadcast";
  else if (input.route === "soil" && input.form === "liquid") method = "fertigation";
  else if (input.route === "soil" && method === "foliar") method = "fertigation";
  writeApplyDraft({
    ...current,
    token: current.token + 1,
    loaded,
    method,
    whole: true,
    picked: [],
    wholeForced: true,
  });
}
