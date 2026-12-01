import { serializeSignedCookie } from "better-call";
import { auth, SESSION_TOKEN_COOKIE } from "@/lib/auth/server";
import { getSql } from "@/lib/db";
import { env } from "@/lib/env.server";
import { allowTestSignIn } from "./preview-sign-in.ts";
import { TEST_EDITOR_EMAIL, TEST_EDITOR_FIELD_ID, TEST_EDITOR_NAME, testEditorField } from "./test-editor-field.ts";

const noStore = { "cache-control": "no-store" };

function notFound(): Response {
  return new Response(JSON.stringify({ error: "Not found" }), {
    status: 404,
    headers: { "content-type": "application/json; charset=utf-8", ...noStore },
  });
}

function todayInPhoenix(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Phoenix",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

async function ensureTestEditor(userId: string): Promise<void> {
  const sql = await getSql();
  await sql`insert into members (farm_id, user_id, role, display_name, email)
    values (${"farm-legacy"}, ${userId}, 'editor', ${TEST_EDITOR_NAME}, ${TEST_EDITOR_EMAIL})
    on conflict (farm_id, user_id) do update set
      role = case when members.role = 'admin' then members.role else 'editor' end,
      display_name = ${TEST_EDITOR_NAME},
      email = ${TEST_EDITOR_EMAIL}`;
  const doc = testEditorField(todayInPhoenix());
  await sql`insert into fields (farm_id, id, name, is_sample, version, user_id, doc)
    values (${"farm-legacy"}, ${doc.id}, ${doc.name}, false, 1, ${userId}, ${JSON.stringify(doc)}::jsonb)
    on conflict (id) do nothing`;
  await sql`update fields set user_id = ${userId} where id = ${TEST_EDITOR_FIELD_ID} and user_id = ''`;
  const rows = await sql<{ id: string }>`select id from fields where id = ${TEST_EDITOR_FIELD_ID} and deleted_at is null`;
  if (!rows[0]) throw new Error("Field N was not saved");
}

const THROW_FIELDS = new Set(["R4 Test", "R5 Test", "R6 Test"]);

function json(body: unknown, status = 200, extra?: Headers): Response {
  const headers = extra ?? new Headers();
  if (!headers.has("content-type")) headers.set("content-type", "application/json; charset=utf-8");
  headers.set("cache-control", "no-store");
  return new Response(JSON.stringify(body), { status, headers });
}

async function readBody(request: Request): Promise<Record<string, unknown> | null> {
  if (request.method !== "POST") return null;
  const text = await request.clone().text().catch(() => "");
  if (!text.trim()) return null;
  try {
    const body = JSON.parse(text) as unknown;
    return body && typeof body === "object" ? body as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

async function throwawayName(fieldId: string): Promise<string | null> {
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(fieldId)) return null;
  const sql = await getSql();
  const rows = await sql<{ name: string }>`select name from fields where id = ${fieldId}`;
  const name = rows[0]?.name ?? "";
  if (name && !THROW_FIELDS.has(name)) return null;
  return name;
}

export async function testSignInResponse(request: Request): Promise<Response> {
  const allowed = allowTestSignIn({
    host: request.headers.get("host"),
    forwardedHost: request.headers.get("x-forwarded-host"),
    deployed: Boolean(env("GROK_PROJECT_ID")),
  });
  if (!allowed) return notFound();
  if (request.method !== "POST" && request.method !== "GET") return notFound();
  const body = await readBody(request);
  if (body?.action === "counts" && typeof body.fieldId === "string") return fieldCounts(body.fieldId);
  if (body?.action === "mark-applied-missing" && typeof body.fieldId === "string") return markAppliedMissing(body.fieldId);
  const asViewer = body?.role === "viewer";

  const context = await auth.$context;
  const email = asViewer ? "viewer@fieldview.test" : TEST_EDITOR_EMAIL;
  const name = asViewer ? "Test Viewer" : TEST_EDITOR_NAME;
  const found = await context.internalAdapter.findUserByEmail(email);
  const user = found?.user ?? await context.internalAdapter.createUser({
    name,
    email,
    emailVerified: true,
  });
  if (!user?.id) return notFound();
  if (asViewer) {
    const sql = await getSql();
    await sql`insert into members (farm_id, user_id, role, display_name, email)
      values (${"farm-legacy"}, ${user.id}, 'viewer', ${name}, ${email})
      on conflict (farm_id, user_id) do update set role = 'viewer', display_name = ${name}, email = ${email}`;
  } else {
    await ensureTestEditor(user.id);
  }
  const session = await context.internalAdapter.createSession(user.id);
  if (!session?.token) return notFound();

  const signed = await serializeSignedCookie(SESSION_TOKEN_COOKIE, session.token, context.secret);
  const rawValue = signed.slice(SESSION_TOKEN_COOKIE.length + 1).split(";")[0] ?? "";
  const token = decodeURIComponent(rawValue);
  const cookie = `${SESSION_TOKEN_COOKIE}=${rawValue}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=604800`;
  const expire = (cookieName: string) => `${cookieName}=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0`;
  const headers = new Headers();
  headers.set("content-type", "application/json; charset=utf-8");
  headers.set("cache-control", "no-store");
  headers.set("set-auth-token", token);
  headers.append("set-cookie", cookie);
  // Drop a previous person's cached session so this token is the one that counts.
  headers.append("set-cookie", expire("__Host-grok-auth.session_data"));
  for (let i = 0; i < 4; i += 1) headers.append("set-cookie", expire(`__Host-grok-auth.session_data.${i}`));
  return new Response(JSON.stringify({ ok: true, token, name, fieldId: asViewer ? "" : TEST_EDITOR_FIELD_ID, role: asViewer ? "viewer" : "editor" }), {
    status: 200,
    headers,
  });
}

async function fieldCounts(fieldId: string): Promise<Response> {
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(fieldId)) return notFound();
  const sql = await getSql();
  const fields = await sql<{ id: string; name: string; version: number }>`select id, name, version from fields where id = ${fieldId}`;
  const field = fields[0] ?? null;
  if (field && !THROW_FIELDS.has(field.name)) return notFound();
  const labor = await sql<{ n: number }>`select count(*)::int as n from labor_revs where field_id = ${fieldId} and deleted_at is null`;
  const marks = await sql<{ n: number }>`select count(*)::int as n from vine_marks where field_id = ${fieldId} and deleted_at is null`;
  return json({ ok: true, field, labor: Number(labor[0]?.n ?? 0), marks: Number(marks[0]?.n ?? 0) });
}


async function markAppliedMissing(fieldId: string): Promise<Response> {
  const name = await throwawayName(fieldId);
  if (name === null) return notFound();
  const sql = await getSql();
  await sql`delete from fields where id = ${fieldId}`;
  const opId = `upload-${fieldId}`;
  await sql`insert into applied_ops (farm_id, op_id, field_id, actor_id, actor_name, op_type, base_version, touched, structural, status, summary)
    values (${"farm-legacy"}, ${opId}, ${fieldId}, 'test', 'Test', 'field.replace', 0, '[]'::jsonb, true, 'applied', 'upload')
    on conflict (op_id) do update set status = 'applied'`;
  return json({ ok: true, opId });
}
