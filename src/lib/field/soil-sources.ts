// View only. Display allowlist of source links Gauge marked VERIFIED (COND_SOURCES_CHECK, Nov 1 2026).
// Gypsum is held back. No rule data, no rates.
import { CONDITIONING_RULES } from "./conditioning.ts";

export const SOURCE_SHOWN: Readonly<Record<string, string>> = {
  "COND-SALINE-COVER": "Oregon State Extension",
  "COND-ALKALINE-SKIP-LIME": "UF/IFAS Extension",
  "COND-ACID-LIME": "University of Minnesota Extension",
  "COND-CLAY-OM": "Iowa State Extension",
  "COND-SILT-OM": "Virginia Tech Extension",
  "COND-MULCH-INROW": "Virginia Tech Extension",
  "COND-LOAM-MAINTAIN": "Virginia Tech Extension",
  "FERT-MACRO-NEED": "UF/IFAS Extension",
  "COND-BIOCHAR-OPT": "Colorado State Extension",
};

export function itemRule(title: string): string | null {
  if (/gypsum/i.test(title)) return "COND-SODIC-GYPSUM";
  if (/^organic matter/i.test(title)) return "COND-CLAY-OM";
  return null;
}

export function linkFor(ruleId: string): { ruleId: string; name: string; url: string; host: string | null; why: string } | null {
  if (!Object.hasOwn(SOURCE_SHOWN, ruleId)) return null;
  const rule = CONDITIONING_RULES.find((item) => item.id === ruleId);
  if (!rule?.source) return null;
  const url = rule.source;
  let host: string | null = null;
  try {
    host = new URL(url).hostname;
  } catch {
    host = null;
  }
  return { ruleId, name: SOURCE_SHOWN[ruleId], url, host, why: rule.why ?? "" };
}

export const sourceFor = (title: string) => {
  const id = itemRule(title);
  return id ? linkFor(id) : null;
};
