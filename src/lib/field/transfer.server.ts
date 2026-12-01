import { auth } from "@/lib/auth/server";
import { getSql } from "@/lib/db";
import { checkFieldShape, normalizeDoc } from "./doc.ts";
import { signInToSaveResponse } from "./health.ts";
import { memberAccessOf } from "./member-access.ts";
import { memberCanRead, memberCanWrite } from "./member-gate.ts";
import { activeFarmOf, fieldInFarm } from "./farm-access.ts";
import { noteHttp } from "./proof.server.ts";
import { fromTransfer, toTransfer, type FieldTransfer } from "./transfer.ts";
import type { FieldDoc } from "./types.ts";

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

async function sessionUserId(headers: Headers): Promise<string | null> {
  const session = await auth.api.getSession({ headers }).catch(() => null);
  return session?.user?.id ?? null;
}

/** Same cookie session the write server functions use. A stale Authorization must not hide that cookie. */
export async function signedIn(request: Request): Promise<string | null> {
  const id = await sessionUserId(request.headers);
  if (id) return id;
  if (!request.headers.get("cookie") || !request.headers.get("authorization")) return null;
  const headers = new Headers(request.headers);
  headers.delete("authorization");
  return sessionUserId(headers);
}

function deviceFrom(request: Request): { device: string; deviceId: string } {
  const clip = (value: string | null) => (value ?? "").replace(/[\u0000-\u001f]/g, "").trim().slice(0, 80);
  return {
    device: clip(request.headers.get("x-fv-device-label")),
    deviceId: clip(request.headers.get("x-fv-device")),
  };
}

function asDoc(value: unknown): FieldDoc {
  const parsed = typeof value === "string" ? (JSON.parse(value) as FieldDoc) : (value as FieldDoc);
  return normalizeDoc(parsed);
}

export async function exportFieldResponse(request: Request): Promise<Response> {
  const userId = await signedIn(request);
  if (!userId) return signInToSaveResponse();
  if (request.method !== "GET") return json({ error: "Method not allowed" }, 405);
  // G-0: only an active member exports. A non-member gets the same answer as a missing field.
  const pref = request.headers.get("x-fv-farm") || "";
  if (!memberCanRead(await memberAccessOf(userId, undefined, pref))) return json({ error: "That field is not on this phone." }, 404);
  const fieldId = new URL(request.url).searchParams.get("field")?.slice(0, 80) ?? "";
  if (!fieldId) return json({ error: "That field is not on this phone." }, 404);
  const farm = await activeFarmOf(userId, undefined, pref || undefined);
  if (!farm || !(await fieldInFarm(fieldId, farm.farmId))) return json({ error: "That field is not on this phone." }, 404);
  const sql = await getSql();
  const rows = await sql<{ doc: FieldDoc | string }>`
    select doc from fields
    where id = ${fieldId} and farm_id = ${farm.farmId} and deleted_at is null and coalesce(is_sample, false) = false`;
  const row = rows[0];
  if (!row) return json({ error: "That field is not on this phone." }, 404);
  const doc = asDoc(row.doc);
  doc.id = fieldId;
  const device = deviceFrom(request);
  await noteHttp(sql, { kind: "export", fieldId, userId, device: device.device, deviceId: device.deviceId });
  return json(toTransfer(doc), 200);
}

export async function importFieldResponse(request: Request): Promise<Response> {
  const userId = await signedIn(request);
  if (!userId) return signInToSaveResponse();
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
  // G-0: import writes a new field, so editor or higher. Viewers, removed people and non-members are refused.
  const pref = request.headers.get("x-fv-farm") || "";
  if (!memberCanWrite(await memberAccessOf(userId, undefined, pref))) return json({ error: "View only" }, 403);
  const farm = await activeFarmOf(userId, undefined, pref || undefined);
  if (!farm || !memberCanWrite(farm.access)) return json({ error: "View only" }, 403);
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: "That field could not be read." }, 400);
  }
  const now = new Date().toISOString();
  let doc: FieldDoc;
  try {
    doc = fromTransfer(body, { id: crypto.randomUUID(), now });
  } catch {
    return json({ error: "That field could not be read." }, 400);
  }
  doc.labor = doc.labor.map((entry) => ({
    ...entry,
    id: crypto.randomUUID(),
    userId: entry.userId || userId,
    updatedAt: entry.updatedAt || now,
  }));
  const check = checkFieldShape(doc);
  if (!check.ok) return json({ error: check.reason }, 400);
  doc.version = 1;
  doc.updatedAt = now;
  const sql = await getSql();
  const device = deviceFrom(request);
  await sql`insert into fields (farm_id, id, name, version, deleted_at, user_id, device_id, doc)
    values (${farm.farmId}, ${doc.id}, ${doc.name}, ${1}, ${null}, ${userId}, ${device.deviceId}, ${JSON.stringify(doc)}::jsonb)`;
  const marks = (body as FieldTransfer).marks ?? [];
  if (marks.length > 0) {
    await sql`insert into vine_marks (field_id, row_n, vine_n, state, updated_at, user_id, device_id, deleted_at)
      select ${doc.id}, x.r, x.v, x.state, ${now}::timestamptz, ${userId}, ${device.deviceId}, null
      from jsonb_to_recordset(${JSON.stringify(marks)}::jsonb) as x(r int, v int, state text)
      on conflict (field_id, row_n, vine_n) where deleted_at is null do nothing`;
  }
  const labor = doc.labor.filter((entry) => entry.date && entry.task);
  if (labor.length > 0) {
    const rows = labor.map((entry) => ({
      id: entry.id,
      hours: entry.hours,
      category: entry.category ?? "misc",
      date: entry.date,
      varietalId: entry.varietalId ?? "",
      valveId: entry.category === "irrigation" ? (entry.valveId ?? "") : "",
      userId: entry.userId || userId,
      deletedAt: entry.deletedAt ?? null,
    }));
    await sql`insert into labor_revs (entry_id, field_id, hours, updated_at, user_id, device_id, category, work_date, varietal_id, valve_id, deleted_at)
      select x.id, ${doc.id}, x.hours, ${now}::timestamptz, x."userId", ${device.deviceId}, x.category, x.date::date, x."varietalId", x."valveId", x."deletedAt"::timestamptz
      from jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) as x(
        id text, hours double precision, category text, date text, "varietalId" text, "valveId" text, "userId" text, "deletedAt" text
      )
      on conflict (entry_id) do nothing`;
  }
  await noteHttp(sql, { kind: "import", fieldId: doc.id, userId, device: device.device, deviceId: device.deviceId });
  return json({ ...toTransfer(doc), id: doc.id, fieldId: doc.id }, 200);
}
