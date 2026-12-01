import { getAll } from "../offline/fieldCache";

const FLAG = "fv.preGateSwept";
export async function ensureFieldsVisible(): Promise<boolean> {
  const flag = localStorage.getItem(FLAG);
  let hasIdb = false;
  try {
    hasIdb = (await getAll("fields")).length > 0;
  } catch {
    hasIdb = false;
  }
  if (!flag) localStorage.setItem(FLAG, "1");
  return hasIdb;
}