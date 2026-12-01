import { getSql, dbSource } from "@/lib/db";
import { SOURCE_COMMIT, SOURCE_REPO } from "@/build-stamp";
import { FV_BUILT_AT } from "@/lib/build-stamp";
import { databaseLive, healthPayload } from "@/lib/field/health";

const noStore = {
  "cache-control": "no-store",
};

export function buildTextResponse(): Response {
  return new Response(`${SOURCE_COMMIT}\n`, {
    status: 200,
    headers: { "content-type": "text/plain; charset=utf-8", ...noStore },
  });
}

export async function healthResponse(): Promise<Response> {
  try {
    const sql = await getSql();
    const rows = await sql<{ name: string }>`select name from _migrations order by name asc`;
    const body = healthPayload({
      db: "up",
      database: databaseLive(dbSource),
      sha: SOURCE_COMMIT,
      source: SOURCE_REPO,
      builtAt: FV_BUILT_AT,
      migrations: rows.map((row) => row.name),
    });
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { "content-type": "application/json; charset=utf-8", ...noStore },
    });
  } catch {
    const body = healthPayload({
      db: "down",
      database: databaseLive(dbSource),
      sha: SOURCE_COMMIT,
      source: SOURCE_REPO,
      builtAt: FV_BUILT_AT,
      migrations: [],
    });
    return new Response(JSON.stringify(body), {
      status: 503,
      headers: { "content-type": "application/json; charset=utf-8", ...noStore },
    });
  }
}
