/**
 * Server-only TerraVine writer. Bands stay in the client engine.
 * The model may only write prose and must not invent a range.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const TEXT_MODEL = "grok-4-1-fast-non-reasoning";
const MISSING_KEY = "TerraVine analysis is not available. GROK_API_KEY is not set on the server.";

const FALLBACK_PROMPT = [
  "Write one or two sentences of advisory prose for the approved sample.",
  "Never invent a range, a band, an ideal, a rate, or a cutoff.",
  "If no published range is in the request, say that none is published for that value.",
  "Total nitrogen percent is not nitrate-N. Copper has no California bloom class in this pack.",
  "Do not turn a diagnostic into a fertilizer rate. Do not add numbers that were not provided.",
].join("\n");

function serverKey(): string | undefined {
  const named = process.env.GROK_API_KEY?.trim();
  if (named) return named;
  const injected = process.env.XAI_API_KEY?.trim();
  return injected || undefined;
}

function promptText(): string {
  try {
    const dir = dirname(fileURLToPath(import.meta.url));
    const method = readFileSync(join(dir, "terravine-method.md"), "utf8");
    const ranges = readFileSync(join(dir, "delve-ranges.md"), "utf8");
    return `${method}\n\n${ranges}\n\nNever invent a range or a band. Where no published range exists, say so.`;
  } catch {
    return FALLBACK_PROMPT;
  }
}

type Ask = {
  kind?: string;
  varietal?: string;
  stage?: string;
  field?: string;
  values?: { nutrient?: string; value?: string; unit?: string }[];
};

export async function terravineAnalysisResponse(request: Request): Promise<Response> {
  const key = serverKey();
  if (!key) return Response.json({ error: MISSING_KEY }, { status: 503 });
  let body: Ask;
  try {
    body = await request.json() as Ask;
  } catch {
    return Response.json({ error: "The analysis request was empty." }, { status: 400 });
  }
  const values = (body.values ?? [])
    .filter((row) => row && row.nutrient && row.value)
    .slice(0, 16)
    .map((row) => `${row.nutrient} ${row.value} ${row.unit ?? ""}`.trim());
  if (values.length === 0) return Response.json({ error: "No approved values." }, { status: 400 });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const response = await fetch("https://api.x.ai/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      signal: controller.signal,
      body: JSON.stringify({
        model: TEXT_MODEL,
        temperature: 0,
        max_tokens: 180,
        messages: [
          { role: "system", content: promptText() },
          {
            role: "user",
            content: [
              `Kind: ${body.kind === "soil" ? "soil" : "tissue"}`,
              `Varietal: ${String(body.varietal ?? "").slice(0, 80)}`,
              `Stage: ${String(body.stage ?? "").slice(0, 40)}`,
              `Field: ${String(body.field ?? "").slice(0, 80)}`,
              `Approved values: ${values.join("; ")}`,
              "Write the advisory. Do not invent a range.",
            ].join("\n"),
          },
        ],
      }),
    });
    if (!response.ok) return Response.json({ error: "The analysis writer did not finish." }, { status: 502 });
    const payload = await response.json() as { choices?: { message?: { content?: string } }[] };
    const prose = (payload.choices?.[0]?.message?.content ?? "").trim().slice(0, 400);
    if (!prose) return Response.json({ error: "The analysis writer returned nothing." }, { status: 502 });
    return Response.json({ prose });
  } catch {
    return Response.json({ error: "The analysis writer did not finish." }, { status: 502 });
  } finally {
    clearTimeout(timer);
  }
}
