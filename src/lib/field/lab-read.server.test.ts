import assert from "node:assert/strict";
import test from "node:test";
import { labReadResponse } from "./lab-read.server.ts";

test("server calls the text model when local reader returns null", async () => {
  const originalFetch = globalThis.fetch;
  let called = false;
  let model = "";
  globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    called = true;
    const body = JSON.parse(String(init?.body ?? "{}"));
    model = body.model ?? "";
    return new Response(JSON.stringify({
      choices: [{ message: { content: JSON.stringify({ samples: [{ label: "S1", nutrients: [{ field: "pH", value: "7.1", unit: "", method: "" }] }] }) } }],
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  };
  const prev = process.env.GROK_API_KEY;
  process.env.GROK_API_KEY = "test-key";
  try {
    const request = new Request("http://local/api/lab-read", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind: "soil",
        items: [{ str: "nope", x: 10, y: 10 }], // forces local null
        text: "| pH | 7.1 |\n| K | 200 |",
      }),
    });
    const response = await labReadResponse(request);
    const json = await response.json() as { ok: boolean; model?: string };
    assert.equal(json.ok, true);
    assert.ok(called, "fetch to the LLM was not called");
    assert.match(model, /grok-4-1-fast/);
    assert.equal(json.model, "grok-4-1-fast-non-reasoning");
  } finally {
    globalThis.fetch = originalFetch;
    if (prev === undefined) delete process.env.GROK_API_KEY;
    else process.env.GROK_API_KEY = prev;
  }
});
