import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createHash } from "node:crypto";
import { inviteRole, notEmailedLine, ROLE_LINES } from "./people.ts";
test("G-5a 1", () => {
  assert.deepEqual(ROLE_LINES.map((row) => row.id), ["editor", "viewer"]);
  assert.ok(!ROLE_LINES.some((row) => row.label === "Admin"));
});
test("G-5a 2", () => {
  assert.equal(notEmailedLine("maria@example.com", "goldnuts.grok.me"), "Saved, not emailed. Tell them to sign in at goldnuts.grok.me with maria@example.com.");
  assert.equal(notEmailedLine("maria@example.com", ""), "Saved, not emailed. Tell them to sign in at goldnuts.grok.me with maria@example.com.");
  assert.equal(inviteRole("admin"), "editor");
  assert.equal(inviteRole("viewer"), "viewer");
  assert.equal(inviteRole(undefined), "editor");
});
test("G-5a 3", () => {
  const people = readFileSync(new URL("../../components/field/people-page.tsx", import.meta.url), "utf8");
  assert.match(people, /Invites open once your farm is upgraded\./);
  assert.match(people, /Invited/);
  assert.match(people, /Resend/);
  assert.match(people, /Cancel/);
  assert.match(people, /notEmailedLine\(/);
  assert.match(people, /farmPaid/);
  assert.match(people, /Done/);
  assert.doesNotMatch(people, />Add</);
  assert.doesNotMatch(people, /Waiting to sign in/);
  assert.equal(people.indexOf(String.fromCharCode(96)), -1);
});
test("G-5a 4", () => {
  const server = readFileSync(new URL("./server.ts", import.meta.url), "utf8");
  assert.equal(server.indexOf("Only an admin can manage people."), -1);
  assert.ok(server.split("Invites open once your farm is upgraded.").length - 1 >= 5);
  assert.match(server, /Only the owner can manage people\./);
  assert.match(server, /Unknown role\./);
  assert.match(server, /The book needs one admin\./);
  assert.doesNotMatch(server, /Only an admin can share the book\./);
});
test("G-5a 5", () => {
  const privacy = readFileSync(new URL("../../routes/privacy.tsx", import.meta.url), "utf8");
  const focus = readFileSync(new URL("../../components/field/focus.tsx", import.meta.url), "utf8");
  assert.match(privacy, /Roles are Owner, Editor, and Viewer\./);
  assert.match(focus, /Roles are Owner, Editor, and Viewer\./);
  assert.doesNotMatch(privacy, /Roles are Viewer, Editor, and Admin/);
  assert.doesNotMatch(focus, /Roles are Viewer, Editor, and Admin/);
});
test("G-5a 6", () => {
  const app = readFileSync(new URL("../../components/field/field-app.tsx", import.meta.url), "utf8");
  assert.match(app, /farmPaid=\{book\.farm \? book\.farm\.paid : null\}/);
});
test("G-5a 7", () => {
  const styles = readFileSync(new URL("../../styles.css", import.meta.url), "utf8");
  const hash = createHash("sha256").update(styles).digest("hex");
  assert.equal(hash, "b407f1fc525e5a5fdb6848778707acd2fa6c99be5b2bb4e4266124cfe5686a1c");
  const css = readFileSync(new URL("../../account-menu.css", import.meta.url), "utf8");
  assert.match(css, /\.pp-upgrade/);
  assert.match(css, /\.pp-textbtn/);
  assert.equal(styles.indexOf(".pp-upgrade"), -1);
  assert.equal(styles.indexOf(".pp-textbtn"), -1);
});
