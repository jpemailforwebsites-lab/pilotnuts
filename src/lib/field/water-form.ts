/** The water-run form. One save writes one run. A cleared form writes nothing. */
export type WaterDraft = {
  dirty: boolean;
  minutes: string;
  note: string;
  editId: string | null;
};

/** True only when this form has not already been saved. */
export function acceptWaterSave(dirty: boolean): boolean {
  return dirty;
}

/** After a successful save the next run keeps the valve and the date, and minutes is empty. */
export function keptRunDraft(valveId: string, date: string): { valveId: string; date: string; minutes: string; focus: "minutes" } {
  return { valveId, date, minutes: "", focus: "minutes" };
}

/** After Save run: empty minutes, no note, not editing, and not dirty. */
export function formAfterRunSaved(): WaterDraft {
  return { dirty: false, minutes: "", note: "", editId: null };
}

/**
 * After delete: the stale new-run form is cleared so footer Save cannot put the run back.
 * A form that is editing a different run is left alone.
 */
export function formAfterRunDeleted(form: WaterDraft, deletedId: string): WaterDraft {
  if (form.editId && form.editId !== deletedId) return form;
  return formAfterRunSaved();
}
