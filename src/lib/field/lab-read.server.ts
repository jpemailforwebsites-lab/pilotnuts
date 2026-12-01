/**
 * Server-only lab reader. The key is read here and never returned.
 * Digital reports send reconstructed text to the fast model.
 * Thin or scanned pages send one small image each, in parallel, to grok-4.3.
 * GROK_API_KEY or XAI_API_KEY is enough. Neither is sent to the browser.
 */
import { combineLabReads, labFieldNames, normalizeLabRead, pageImages, provenLocalRead, readIsSparse, type LabKind, type LabRead } from "./lab-read.ts";

const TEXT_MODEL = "grok-4-1-fast-non-reasoning";
const READER_VERSION = "2026-12-01-vision6";
const VISION_MODEL = "grok-4.3";
const MAX_OUT = 16000;
const MISSING_KEY = "The lab reader is not available. GROK_API_KEY is not set on the server.";
const FAILED = "The lab reader could not finish. Enter the values by hand.";
const RESULT_CACHE = new Map<string, { model: string; samples: unknown }>();
const LAB_SCHEMA = {
  name: "lab_read",
  strict: true,
  schema: {
    type: "object",
    additionalProperties: false,
    required: ["samples"],
    properties: {
      labName: { type: "string" },
      reportDate: { type: "string" },
      stage: { type: "string" },
      samples: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["label", "nutrients"],
          properties: {
            label: { type: "string" },
            date: { type: "string" },
            nutrients: {
              type: "array",
              items: {
                type: "object",
                additionalProperties: false,
                required: ["field", "value", "unit", "method"],
                properties: {
                  field: { type: "string" },
                  value: { type: "string" },
                  unit: { type: "string" },
                  method: { type: "string" },
                },
              },
            },
          },
        },
      },
    },
  },
};

function serverKey(): string | undefined {
  const named = process.env.GROK_API_KEY?.trim();
  if (named) return named;
  return process.env.XAI_API_KEY?.trim() || undefined;
}

function kindOf(value: unknown): LabKind | null {
  return value === "soil" || value === "tissue" ? value : null;
}

function rules(kind: LabKind): string {
  const fields = labFieldNames(kind).join(", ");
  return [
    `This report is a ${kind} test. Soil and petiole (tissue) reports are both valid.`,
    `Allowed field names, exact spelling: ${fields}.`,
    "CRITICAL RULE: Extract ONLY values that are literally printed on the report next to or directly under their exact heading. Never guess, calculate, infer, invent, or move a number from a different column, row, or page.",
    "If you are not 100% certain which nutrient a number belongs to, or if the heading is ambiguous, OMIT that nutrient entirely. Leave it out so the user can check it in the review.",
    "Match each number strictly to its own heading/column. Do not swap or misassign (e.g. never put a Cl value under S, never show acidity as Base sat H, never show a deeper-depth pH as Buffer pH, never invent a Buffer pH or Na that is not printed, never put CEC under P, never put a % saturation under K).",
    "For the main nutrient value (P, K, Ca, Mg, Na, S, Zn, etc.), prefer the column whose unit is ppm, mg/kg, lb/ac, or lbs/acre. Do not use a Base Saturation %, meq/100g, or mmolc column as the main nutrient value. Those go to Base sat K, Base sat Ca, Base sat Mg, Base sat Na, or Base sat H.",
    "OM stays in %. Soluble salts stay in mmho/cm or dS/m. Never force them to ppm.",
    "A comma decimal such as 5,2 or 94,6 is 5.2 or 94.6. Keep it as a decimal.",
    "Only include a rangeText if the report itself prints a sufficiency, normal, or optimum range for that exact nutrient, next to or under that nutrient. Never pull a range from comment text, recommendation text, or nearby prose (for example, do not use '400-500 lbs gypsum' as a range for K). If no range is printed for a nutrient, leave rangeText empty.",
    "Preserve the exact depth and test method printed with the value. Put the depth and method into the method field (example: method '0-6 inch Olsen' or 'DTPA').",
    "For phosphorus, if the report prints Olsen, Bray, or Mehlich, use that exact field (Olsen P, Bray P, Mehlich P). Never mix test methods. Use field P only for generic phosphorus. Phosphorus-P2O5 or P2O5 maps to P.",
    "Extract EVERY sample printed on the report, no matter how many (including 36 or more). One object per printed sample. Use the exact sample name or id printed. Use an empty label when the page does not name the sample. Do not use the laboratory name as a sample label. Count only real sample rows or columns. Do not count header rows, total rows, recommendation rows, or comment rows as samples.",
    "A column is the vertical stack under one heading. Do not move a number into the next column.",
    "Return only values and units that are printed. Never guess, calculate, or invent a number, a unit, or a method.",
    "A number printed without a leading zero, such as .74, .097, .636, .75, .122, or .392, is a real value. Return it as 0.74, 0.097, 0.636, 0.75, 0.122, or 0.392. Never leave that nutrient out.",
    "The heading is the nutrient when it is a chemical symbol (N, P, K, Ca, Mg, S, Zn, Fe, Mn, Cu, B, Cl, Na) or that name plus an extraction method, such as Nitrate-N, Potassium-K2O, SO4-S, Zn DTPA, or Phosphorus-P2O5.",
    "Copy the unit printed in the same column. Do not take the unit from the next column.",
    "A unit is a measurement such as ppm, %, mg/kg, me/100g, or Lbs/1000ft. Never use an email address, a date, a project or location name, or another test's name as a unit.",
    "If a nutrient is not printed, leave it out. The screen shows NOT FOUND for anything left out.",
    "One object per printed sample. Use the sample name or id printed on the page. Use an empty label when the page does not name the sample.",
    "If the next page continues a sample and prints the same name, return that sample once.",
    "Do not return a row, a vine, a spot, or a map location.",
    "When the page prints a full name, use the allowed symbol: Nitrogen is N, Phosphorus is P, Potassium is K, Calcium is Ca, Magnesium is Mg, Sulfur is S, Zinc is Zn, Boron is B, Manganese is Mn, Iron is Fe, Copper is Cu.",
    "Phosphorus may be printed as Phosphorus, Phosphorus-P2O5, P2O5, P, Olsen P, Bray P, or Mehlich P. Use field P, unless the printed name is Olsen P, Bray P, or Mehlich P. Copy the unit exactly as printed, including Lbs/1000ft, ppm, and lb/ac. Do not convert the unit.",
    "nutrients.field must be one of the allowed field names.",
    "nutrients.value is the printed number only, without the unit.",
    "nutrients.unit is the printed unit. Use an empty string when the page prints no unit.",
    "nutrients.method is the printed method name beside that value. Use an empty string when the page prints no method.",
    "If the same field is printed more than once in a sample, include only the first.",
    "Extract the laboratory company name if it is printed (often at the top of the page). Put it in labName. Leave labName empty if not printed.",
    "Extract the sample collection date or report date if printed. Prefer the sample date. Put the printed date in reportDate (as printed or in ISO form). Never use today's date or the import day.",
    "MULTI-SAMPLE: A report may print many samples side by side or in a table. Each printed sample is its own object. A number belongs only to the sample column or row it is printed in. Never copy a number from one sample into another.",
    "MULTI-DEPTH: Each depth is its own sample. Put the printed depth in the sample label, for example 'Field A 0-6 in' and 'Field A 6-12 in'. A value printed for one depth stays with that depth. Never use a 0-6 value for a 6-12 sample, or the reverse.",
    "BLANK STAYS BLANK: If a cell is empty, dash, or not printed, leave that nutrient out of that sample. Never fill a blank from a neighboring sample, a neighboring depth, a typical range, or a guess. Cl, buffer pH, Na, and every other field follow this rule.",
    "Do not invent Cl, buffer pH, or any other field that the page does not print for that sample and depth.",
    "Each value must stay tied to its own sample, its own depth, and its own column heading. If you cannot point to the printed cell, omit the nutrient.",
    "Preserve the full sample ID exactly as printed, including depths, dates, or long codes. Do not truncate labels.",
    "Nitrate-N is a distinct soil field. Use field name exactly 'Nitrate-N'. Do not map soil Nitrate-N to total Nitrogen. Depth nitrate is a separate field.",
    "Always include OM (organic matter), CEC (cation exchange capacity), Excess lime rating, and Depth nitrate if they are printed on the report. Use the exact allowed field names.",
    "Do not invent a growth stage, timing, bloom, veraison, or phenology if it is not printed on the report. Leave timing empty when not printed. Never assume Bloom or Petiole stage.",
    "Return EVERY sample row that has nutrient values, including Average, Check, Blank, Total, or summary rows if they appear as rows with values. Do not drop or merge samples. If the report prints 36 samples, return 36 sample objects.",
    "For soil nitrate-nitrogen (printed as NO3-N, Nitrate-N, nitrate-N, NO3, etc.), the field name must be exactly 'Nitrate-N'. Never use 'N' or 'Nitrogen' for soil nitrate. Copy the unit exactly as printed with that nitrate value (mg/kg, ppm, lbs/ac-6\", etc.). Do not convert units and do not take the unit from a different column.",
    "Copy the full sample ID exactly as printed, including lab number, location, depth, and any other text in the sample header. Do not shorten, truncate, or summarize sample labels.",
    "labName must be the laboratory's printed company name (e.g. 'Brookside Laboratories Inc.'). Do not use slogans, taglines, website URLs, email addresses, or phone numbers as the lab name.",
    "If a sample has its own date printed next to it, put that date in the sample's date field. Use reportDate only for a single report-wide date when no per-sample dates exist.",
    "If a growth stage or timing is printed on the report (Bloom, Veraison, EB, Summer, etc.), put it in the stage field. If no stage is printed, leave stage empty. Never invent or assume a stage such as Bloom.",
    "Never invent a value. A blank cell means omit that nutrient. Do not copy a number from a different heading, a % saturation column, or an ESP column.",
    "Copy the exact digits printed. Do not round 209 to 200 or 886 to 880. Copy the unit printed in the same column as the number.",
  ].join("\n");
}

function jsonFromModel(content: string): unknown {
  const trimmed = content.trim().replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
  return JSON.parse(trimmed);
}

function samplesOf(read: LabRead): unknown {
  return read.samples.map((sample) => ({
    label: sample.label,
    ...(sample.date ? { date: sample.date } : {}),
    nutrients: sample.fields.map((row) => ({
      field: row.field,
      value: row.value,
      unit: row.unit,
      method: row.method,
    })),
  }));
}

function remember(hash: string, kind: LabKind, model: string, read: LabRead): void {
  if (!/^[a-f0-9]{64}$/i.test(hash) || readIsSparse(read)) return;
  const key = `${READER_VERSION}:${kind}:${hash}`;
  RESULT_CACHE.set(key, { model, samples: samplesOf(read) });
  if (RESULT_CACHE.size > 40) {
    const first = RESULT_CACHE.keys().next().value;
    if (first) RESULT_CACHE.delete(first);
  }
}

async function complete(apiKey: string, body: Record<string, unknown>): Promise<{ json: unknown | null; status: number }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 85000);
  try {
    const response = await fetch("https://api.x.ai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!response.ok) return { json: null, status: response.status };
    const payload = await response.json() as { choices?: { message?: { content?: string } }[] };
    return { json: jsonFromModel(payload.choices?.[0]?.message?.content ?? ""), status: 200 };
  } catch {
    return { json: null, status: 0 };
  } finally {
    clearTimeout(timer);
  }
}

function dropUnprinted(read: LabRead, text: string): LabRead {
  const body = text.replace(/\s+/g, " ");
  return {
    ...read,
    samples: read.samples.map((sample) => ({
      ...sample,
      fields: sample.fields.filter((field) => body.includes(field.value.replace(/^</, ""))),
    })).filter((sample) => sample.fields.length),
  };
}

async function askText(apiKey: string, kind: LabKind, text: string): Promise<LabRead | null> {
  const messages = [
    { role: "system", content: `You read a laboratory report reconstructed as Markdown tables. Return JSON only.\n${rules(kind)}` },
    { role: "user", content: `Read every printed nutrient. Leave out anything that is not in this text. Copy each unit from the same column as its number. An empty cell stays empty.\n\n${text}` },
  ];
  const base = { model: TEXT_MODEL, temperature: 0, max_tokens: MAX_OUT, messages };
  try {
    const first = await complete(apiKey, { ...base, response_format: { type: "json_schema", json_schema: LAB_SCHEMA } });
    const json = first.json ?? (first.status === 400
      ? (await complete(apiKey, { ...base, response_format: { type: "json_object" } })).json
      : null);
    return json ? dropUnprinted(normalizeLabRead(json, kind), text) : null;
  } catch {
    return null;
  }
}

async function askVisionPage(apiKey: string, kind: LabKind, image: string): Promise<LabRead | null> {
  try {
    const result = await complete(apiKey, {
      model: VISION_MODEL,
      temperature: 0,
      max_tokens: MAX_OUT,
      response_format: { type: "json_schema", json_schema: LAB_SCHEMA },
      messages: [
        { role: "system", content: `You read a photograph of one laboratory report page and return JSON only.\n${rules(kind)}` },
        {
          role: "user",
          content: [
            { type: "text", text: "Read EVERY printed sample on this page. A multi-column or multi-zone report has one sample per column or zone — count the columns and return all of them, not just the first. For each sample, match each number to the column header directly above it. Do not shift a number into the next column. Keep the unit exactly as printed in that same column (ppm, lb/A, lbs/acre, %, meq/100g, mmolc, mmho/cm, dS/m, meq/L). Do not convert units and do not round. Copy the exact digits printed. If the cell under a nutrient is blank, omit that nutrient — never invent a value and never take a number from a % saturation, ESP, or neighboring column. Method is the printed name (Olsen, Bray, Mehlich-3, DTPA) or empty. Return JSON only." },
            { type: "image_url", image_url: { url: image, detail: "high" } },
          ],
        },
      ],
    });
    return result.json ? normalizeLabRead(result.json, kind) : null;
  } catch {
    return null;
  }
}

async function askVisionPages(apiKey: string, kind: LabKind, images: string[]): Promise<LabRead | null> {
  const content: unknown[] = [
    {
      type: "text",
      text: "These are all the pages of one laboratory report. Read EVERY printed sample on every page. A multi-column or multi-zone report has one sample per column or zone — count them and return all of them. Match each number to the column header directly above it. Do not shift a number into the next column. Keep the unit exactly as printed in that same column (ppm, lb/A, lbs/acre, %, meq/100g, mmolc, mmho/cm, dS/m, meq/L). Do not convert units and do not round. Copy the exact digits printed. If the cell under a nutrient is blank, omit that nutrient — never invent a value and never take a number from a % saturation, ESP, or neighboring column. Method is the printed name (Olsen, Bray, Mehlich-3, DTPA) or empty. Return JSON only.",
    },
    ...images.map((image) => ({ type: "image_url", image_url: { url: image, detail: "high" } })),
  ];
  try {
    const result = await complete(apiKey, {
      model: VISION_MODEL,
      temperature: 0,
      max_tokens: MAX_OUT,
      response_format: { type: "json_schema", json_schema: LAB_SCHEMA },
      messages: [
        { role: "system", content: `You read photographs of a laboratory report and return JSON only.\n${rules(kind)}` },
        { role: "user", content },
      ],
    });
    return result.json ? normalizeLabRead(result.json, kind) : null;
  } catch {
    return null;
  }
}

export async function labReadResponse(request: Request): Promise<Response> {
  if (request.method !== "POST") {
    return Response.json({ ok: false, error: "Method not allowed" }, { status: 405 });
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ ok: false, error: "The report could not be sent." }, { status: 400 });
  }
  const record = body && typeof body === "object" ? body as { kind?: unknown; text?: unknown; images?: unknown; hash?: unknown; items?: unknown } : null;
  const kind = kindOf(record?.kind);
  if (!kind) return Response.json({ ok: false, error: "Say whether this report is soil or tissue." }, { status: 400 });
  const hash = typeof record?.hash === "string" && /^[a-f0-9]{64}$/i.test(record.hash) ? record.hash.toLowerCase() : "";
  const cached = hash ? RESULT_CACHE.get(`${READER_VERSION}:${kind}:${hash}`) : undefined;
  if (cached) return Response.json({ ok: true, model: cached.model, cached: true, samples: cached.samples });
  const items = Array.isArray(record?.items) ? record.items as { str: string; x: number; y: number; height?: number }[] : [];
  if (items.length) {
    const proven = provenLocalRead(items, kind);
    if (proven) {
      remember(hash, kind, "positioned", proven);
      return Response.json({ ok: true, model: "positioned", labName: proven.labName, reportDate: proven.reportDate, stage: proven.stage, samples: samplesOf(proven) });
    }
  }
  const apiKey = serverKey();
  if (!apiKey) return Response.json({ ok: false, error: MISSING_KEY }, { status: 503 });

  const text = typeof record?.text === "string" ? record.text.slice(0, 100_000) : "";
  const images = pageImages(record?.images);
  if (images.length) {
    const read = await askVisionPages(apiKey, kind, images);
    if (!read || readIsSparse(read)) return Response.json({ ok: false, error: FAILED, model: VISION_MODEL });
    remember(hash, kind, VISION_MODEL, read);
    return Response.json({
      ok: true,
      model: VISION_MODEL,
      labName: read.labName,
      reportDate: read.reportDate,
      stage: read.stage,
      samples: samplesOf(read),
    });
  }
  if (text.trim()) {
    const read = await askText(apiKey, kind, text);
    if (!read) return Response.json({ ok: false, error: FAILED, model: TEXT_MODEL });
    remember(hash, kind, TEXT_MODEL, read);
    return Response.json({
      ok: true,
      model: TEXT_MODEL,
      labName: read.labName,
      reportDate: read.reportDate,
      stage: read.stage,
      samples: samplesOf(read),
    });
  }
  return Response.json({ ok: false, error: FAILED }, { status: 400 });
}
