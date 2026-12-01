import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { isMasterOwner } from "../master/gate.ts";
import { memberAccess, memberCanRead, memberCanWrite, type MemberAccess } from "./member-gate.ts";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

/** Text from `start` up to the next top-level export (or end of file). */
function block(src: string, start: string): string {
  const at = src.indexOf(start);
  assert.ok(at >= 0, `missing ${start}`);
  const next = src.indexOf("\nexport ", at + start.length);
  return src.slice(at, next < 0 ? src.length : next);
}

function before(src: string, first: string, second: string): void {
  const a = src.indexOf(first);
  const b = src.indexOf(second);
  assert.ok(a >= 0, `missing ${first}`);
  assert.ok(b >= 0, `missing ${second}`);
  assert.ok(a < b, `${first} must come before ${second}`);
}

const READ_GATE = "memberCanRead(await memberAccessOf(";
const WRITE_GATE = "memberCanWrite(await memberAccessOf(";

test("G-0 1 no members row or a removed row is no access", () => {
  assert.equal(memberAccess(undefined), "none");
  assert.equal(memberAccess(null), "none");
  assert.equal(memberAccess({ role: "admin", removed_at: "2026-11-19 15:00:00+00" }), "none");
  assert.equal(memberAccess({ role: "viewer", removed_at: "2026-11-19 15:00:00+00" }), "none");
  assert.equal(memberAccess({ role: "viewer", removed_at: null }), "viewer");
  assert.equal(memberAccess({ role: "editor", removed_at: null }), "editor");
  assert.equal(memberAccess({ role: "admin", removed_at: null }), "editor");
  assert.equal(memberAccess({ role: "owner", removed_at: null }), "owner");
  assert.equal(memberAccess({ role: "admin", removed_at: null }, { userId: "jordin-owner", ownerUserId: "jordin-owner" }), "owner");
  assert.equal(memberAccess({ role: "something-else", removed_at: null }), "viewer");
  assert.equal(memberAccess({ role: "editor" }), "editor");
});

test("G-0 2 any active member reads; only editor or higher writes", () => {
  const table: [MemberAccess, boolean, boolean][] = [
    ["none", false, false],
    ["viewer", true, false],
    ["editor", true, true],
    ["owner", true, true],
  ];
  for (const [access, canRead, canWrite] of table) {
    assert.equal(memberCanRead(access), canRead, `read ${access}`);
    assert.equal(memberCanWrite(access), canWrite, `write ${access}`);
  }
  const gate = read("./member-access.ts");
  assert.match(gate, /activeFarmOf\(userId/);
  assert.match(gate, /where m\.user_id = \$\{userId\} and m\.farm_id = \$\{farmId\}/);
  assert.doesNotMatch(gate, /\binsert\b|\bupdate\b|\bdelete\b/i);
  assert.match(gate, /if \(!userId\) return "none";/);
});

test("G-0 3 /api/proof is master-owner only, checked before any DB work", () => {
  assert.equal(isMasterOwner(null), false);
  assert.equal(isMasterOwner("jake@example.com"), false);
  assert.equal(isMasterOwner(undefined), false);
  assert.equal(isMasterOwner(""), false);
  assert.equal(isMasterOwner("JPemailforwebsites@gmail.com"), true);
  assert.equal(isMasterOwner("jpemailforwebsites@gmail.com"), true);
  const proof = read("./proof.server.ts");
  const handler = block(proof, "export async function proofResponse");
  const gate = "if (!(await proofOwner(request))) return proofNotFound();";
  before(handler, gate, "getSql()");
  before(handler, gate, "repairBlankLabor(");
  before(handler, gate, "from write_events");
  const owner = proof.slice(proof.indexOf("async function proofOwner"), proof.indexOf("function proofNotFound"));
  assert.match(owner, /if \(!request\) return false;/);
  assert.match(owner, /getSessionUser\(\)\.catch\(\(\) => null\)/);
  assert.match(owner, /isMasterOwner\(user\?\.email/);
  assert.match(owner, /return false;/);
  const notFound = proof.slice(proof.indexOf("function proofNotFound"), proof.indexOf("export async function proofResponse"));
  assert.match(notFound, /status: 404/);
  assert.doesNotMatch(notFound, /field|write/i);
  assert.match(read("../../routes/api/proof.ts"), /GET: \(\{ request \}\) => proofResponse\(request\),/);
  assert.match(read("./transfer.server.ts"), /export async function signedIn\(request: Request\)/);
});

test("G-0 4 field history needs sign-in and an active membership", () => {
  const history = block(read("./server.ts"), "export const fieldHistory");
  before(history, ".middleware([authMiddleware])", ".validator(");
  before(history, READ_GATE, "from applied_ops");
  assert.match(history, /async \(\{ context, data \}\)/);
  assert.match(history, /if \(!memberCanRead\(await memberAccessOf\(context\.userId, undefined, data\.farmId\)\)\) return \[\];/);
  assert.match(history, /farm_id = \$\{farm\.farmId\}/);
});

test("G-0 5 export needs an active membership; import needs editor or higher", () => {
  const transfer = read("./transfer.server.ts");
  const exporter = transfer.slice(transfer.indexOf("export async function exportFieldResponse"), transfer.indexOf("export async function importFieldResponse"));
  const importer = block(transfer, "export async function importFieldResponse");
  before(exporter, "if (!userId) return signInToSaveResponse();", READ_GATE);
  before(exporter, READ_GATE, "select doc from fields");
  before(exporter, READ_GATE, "noteHttp(");
  assert.match(exporter, /return json\(\{ error: "That field is not on this phone\." \}, 404\);\n/);
  before(importer, "if (!userId) return signInToSaveResponse();", WRITE_GATE);
  before(importer, WRITE_GATE, "request.json()");
  before(importer, WRITE_GATE, "insert into fields");
  assert.match(importer, /return json\(\{ error: "View only" \}, 403\);/);
});

test("G-0 6 every sync writer refuses a non-member; lab files need membership", () => {
  const device = read("./device-sync.ts");
  const viewer = device.slice(device.indexOf("async function viewer"), device.indexOf("export const syncDeviceRecords"));
  assert.match(viewer, /return !memberCanWrite\(await memberAccessOf\(userId, undefined, preferredFarmId\)\);/);
  assert.doesNotMatch(viewer, /=== "viewer"/);
  for (const name of ["syncDeviceRecords", "saveDeviceSnapshot", "putLabFile"]) {
    const fn = block(device, `export const ${name}`);
    assert.match(fn, /if \(await viewer\(context\.userId, data\.farmId\)\) return \{ ok: false, reason: "View only"/, name);
  }
  const lab = block(device, "export const getLabFile");
  assert.match(lab, /async \(\{ context, data \}\)/);
  before(lab, READ_GATE, "from lab_files");
  for (const path of ["./send-sync.ts", "../stock/stock-sync.ts", "./stage-sync.ts"]) {
    const src = read(path);
    assert.ok(src.includes(WRITE_GATE + "context.userId, undefined, data.farmId))"), path);
    assert.doesNotMatch(src, /member\[0\]\?\.role === "viewer"/, path);
  }
  assert.match(read("./send-sync.ts"), /return \{ ok: false, reason: "View only", records: \[\] \}/);
  assert.match(read("../stock/stock-sync.ts"), /return \{ ok: false, reason: "View only", records: \[\] \}/);
});

test("G-0 7 listBook no longer deletes by name; auto-join and data are untouched", () => {
  const server = read("./server.ts");
  assert.doesNotMatch(server, /220x320/);
  const list = server.slice(server.indexOf("export const listBook"), server.indexOf("export const myRole"));
  assert.doesNotMatch(list, /update fields/);
  assert.match(list, /readFields\(/);
  assert.doesNotMatch(server, /values \(\$\{userId\}, 'viewer', \$\{name\}, \$\{email\}\)/);
  assert.match(server, /activeFarmOf\(/);
  assert.match(read("../../components/field/use-book.ts"), /const QA_FIELD = "QA Test 220x320";/);
  const migrations = readdirSync(new URL("../../../migrations/", import.meta.url));
  assert.equal(migrations.some((file) => /^002[4-9]|^00[3-9]\d/.test(file)), false);
});
