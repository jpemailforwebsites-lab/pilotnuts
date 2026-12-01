import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { activityLine, activeToday, nextRequest, peopleMenuLine, requestWhen, sentLine } from "./people.ts";

function read(path: string): string {
  return readFileSync(new URL(path, import.meta.url), "utf8");
}

function fn(src: string, name: string): string {
  const start = src.indexOf(`async function ${name}(`);
  const alt = start >= 0 ? start : src.indexOf(`function ${name}(`);
  assert.ok(alt >= 0, name);
  const next = src.indexOf("\nasync function ", alt + 1);
  const nextFn = src.indexOf("\nfunction ", alt + 1);
  const cut = [next, nextFn].filter((n) => n > alt).sort((a, b) => a - b)[0];
  return src.slice(alt, cut ?? src.length);
}

const server = read("./server.ts");
const ensure = fn(server, "ensureMember");
const remove = server.slice(server.indexOf("export const removeAccess"), server.indexOf("export const requestEditor"));
const ask = server.slice(server.indexOf("export const requestEditor"), server.indexOf("export const decideRequest"));
const decide = server.slice(server.indexOf("export const decideRequest"), server.indexOf("export const personRecent"));
const recent = server.slice(server.indexOf("export const personRecent"), server.indexOf("export const syncBatch"));
const role = server.slice(server.indexOf("export const myRole"), server.indexOf("export const saveSettings"));
const list = server.slice(server.indexOf("export const listBook"), server.indexOf("export const myRole"));
const invite = server.slice(server.indexOf("export const inviteMember"), server.indexOf("export const removeAccess"));
const people = read("../../components/field/people-page.tsx");
const focus = read("../../components/field/focus.tsx");
const book = read("../../components/field/use-book.ts");
const app = read("../../components/field/field-app.tsx");

test("removed stays out, sync is refused, and the name stays on the row", () => {
  assert.match(read("../../../migrations/0018_access.sql"), /removed_at timestamptz/);
  assert.match(read("../../../migrations/0018_access.sql"), /access_requests/);
  assert.match(ensure, /activeFarmOf\(/);
  assert.doesNotMatch(ensure, /values \(\$\{userId\}, 'viewer'/);
  assert.match(remove, /update members set role = 'viewer', removed_at = now\(\)/);
  assert.match(remove, /The book needs one admin/);
  assert.doesNotMatch(remove, /delete from members/);
  assert.match(remove, /delete from invites/);
  assert.match(list, /activeFarmOf\(/);
  assert.match(list, /fields: \[\] as FieldDoc\[\]/);
  assert.match(server, /if \(role === "viewer"\) return \{ ok: false, reason: "View only" \}/);
  assert.match(role, /removed,/);
  assert.match(app, /You no longer have access to this farm\./);
  assert.match(book, /result\.removed \? "viewer"/);
  assert.doesNotMatch(book, /setOps\(\[\]\);\s*setRemoved/);
  assert.match(invite, /removed_at = null/);
});

test("editor requests go none, pending, approved or declined", () => {
  assert.equal(nextRequest("none", "ask", "viewer"), "pending");
  assert.equal(nextRequest("declined", "ask", "viewer"), "pending");
  assert.equal(nextRequest("pending", "approve", "admin"), "approved");
  assert.equal(nextRequest("pending", "decline", "admin"), "declined");
  assert.equal(nextRequest("pending", "approve", "editor"), null);
  assert.equal(nextRequest("pending", "decline", "viewer"), null);
  assert.match(ask, /if \(role !== "viewer"\)/);
  assert.match(ask, /status = 'pending'/);
  assert.match(decide, /memberCanManage\(/);
  assert.match(decide, /set role = 'editor'/);
  assert.match(decide, /status = 'approved'/);
  assert.match(decide, /status = 'declined'/);
  assert.match(decide, /decided_by/);
  assert.match(decide, /decided_at/);
});

test("last active and recent read applied_ops, and People shows the rows", () => {
  assert.match(role, /from applied_ops/);
  assert.match(role, /created_at::text as at/);
  assert.match(recent, /from applied_ops/);
  assert.match(recent, /actor_id = \$\{data\.userId\}/);
  assert.match(recent, /limit 3/);
  assert.match(role, /where removed_at is null/);
  assert.match(role, /created_at::text as created_at from invites/);
  const now = new Date(2026, 10, 15, 12, 0, 0);
  assert.equal(activityLine({ at: new Date(2026, 10, 15, 11, 55).toISOString(), summary: "Plan" }, now), "Active now");
  assert.equal(activityLine({ at: new Date(2026, 10, 15, 8, 0).toISOString(), summary: "Pruning 3.5 h" }, now), "Today · Pruning 3.5 h");
  assert.equal(activityLine({ at: new Date(2026, 10, 11, 9, 0).toISOString(), summary: "Marked vines" }, now), "Nov 11");
  assert.equal(activityLine(undefined, now), "");
  assert.equal(activeToday({ at: new Date(2026, 10, 15, 8).toISOString(), summary: "" }, now), true);
  assert.equal(requestWhen(new Date(2026, 10, 15, 9).toISOString(), now), "today");
  assert.equal(sentLine(new Date(2026, 10, 12, 15).toISOString(), now), "Sent Nov 12");
  assert.equal(peopleMenuLine(5, 0), "5 people");
  assert.equal(peopleMenuLine(5, 1), "5 people · 1 request");
  assert.equal(peopleMenuLine(5, 2), "5 people · 2 requests");
  assert.match(people, /Wants editor/);
  assert.match(people, /Decline/);
  assert.match(people, /Approve/);
  assert.match(people, /Invite/);
  assert.doesNotMatch(people, /Invite link/);
  assert.doesNotMatch(people, />Link</);
  assert.doesNotMatch(people, />Email</);
  assert.doesNotMatch(people, /Waiting to sign in/);
  assert.match(people, /Invited/);
  assert.match(people, /memberChip\(owner, member\.role\)/);
  assert.match(people, /Remove access/);
  assert.match(people, /They lose this farm\. Their past work keeps their name\./);
  const lines = read("./people.ts");
  assert.match(lines, /Sees the farm\. Changes nothing\./);
  assert.match(lines, /Logs work and changes records\./);
  assert.doesNotMatch(lines, /Everything, plus who gets in\./);
  assert.match(people, /className="pp-invite"/);
  assert.match(focus, /function PeoplePage/);
  assert.match(focus, /jsx\(PeopleScreen, props\)/);
  assert.match(focus, /name: "person"/);
  assert.match(focus, /Your access/);
  assert.match(focus, /Request editor access/);
  assert.match(focus, /Sent · waiting/);
  assert.match(focus, /Declined/);
  assert.match(focus, /props\.settings\.farmName/);
  assert.match(focus, /peopleLine\(/);
  assert.match(focus, /request/);
  assert.match(read("./write-gate.ts"), /View only\. Ask for editor access in Settings\./);
  assert.match(book, /VIEW_ONLY/);
});
