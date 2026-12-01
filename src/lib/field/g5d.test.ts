import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { gmailComposeUrl, inviteCopyText, inviteFarmLabel, inviteLink, inviteMail, inviterLabel, mailtoUrl } from "./invite-mail.ts";
import type { InviteMail } from "./invite-mail.ts";

function mailOf(input: Parameters<typeof inviteMail>[0]): InviteMail {
  const mail = inviteMail(input);
  if (!mail) throw new Error("inviteMail returned null");
  return mail;
}

test("G-5d 1", () => {
  assert.equal(inviteLink("goldnuts.grok.me", "farm-abc"), "https://goldnuts.grok.me/?join=farm-abc");
  assert.equal(inviteLink("  ", "farm-abc"), "https://goldnuts.grok.me/?join=farm-abc");
  assert.equal(inviterLabel("Jake P"), "Jake P");
  assert.equal(inviterLabel(""), "The farm owner");
  assert.equal(inviterLabel("Sign in"), "The farm owner");
  assert.equal(inviterLabel("Invited person"), "The farm owner");
  assert.equal(inviterLabel(undefined), "The farm owner");
  assert.equal(inviteFarmLabel(""), "the farm");
});

test("G-5d 2", () => {
  const m = mailOf({ to: "maria@example.com", inviter: "Jake P", farm: "Test Farm B", farmId: "farm-abc", host: "goldnuts.grok.me" });
  assert.equal(m.subject, "Jake P invited you to Test Farm B");
  assert.equal(m.body, "Jake P invited you to Test Farm B\n\nSign in with Google or X using this email to open it.\n\nOpen Test Farm B\nhttps://goldnuts.grok.me/?join=farm-abc");
  assert.equal(inviteCopyText(m), m.body);
});

test("G-5d 3", () => {
  const m = mailOf({ to: "maria@example.com", inviter: "Jake P", farm: "Test Farm B", farmId: "farm-abc", host: "goldnuts.grok.me" });
  assert.equal(gmailComposeUrl(m), "https://mail.google.com/mail/?view=cm&fs=1&to=maria%40example.com&su=Jake%20P%20invited%20you%20to%20Test%20Farm%20B&body=Jake%20P%20invited%20you%20to%20Test%20Farm%20B%0A%0ASign%20in%20with%20Google%20or%20X%20using%20this%20email%20to%20open%20it.%0A%0AOpen%20Test%20Farm%20B%0Ahttps%3A%2F%2Fgoldnuts.grok.me%2F%3Fjoin%3Dfarm-abc");
});

test("G-5d 4", () => {
  const m = mailOf({ to: "maria@example.com", inviter: "Jake P", farm: "Test Farm B", farmId: "farm-abc", host: "goldnuts.grok.me" });
  const url = mailtoUrl(m);
  assert.equal(url, "mailto:maria@example.com?subject=Jake%20P%20invited%20you%20to%20Test%20Farm%20B&body=Jake%20P%20invited%20you%20to%20Test%20Farm%20B%0D%0A%0D%0ASign%20in%20with%20Google%20or%20X%20using%20this%20email%20to%20open%20it.%0D%0A%0D%0AOpen%20Test%20Farm%20B%0D%0Ahttps%3A%2F%2Fgoldnuts.grok.me%2F%3Fjoin%3Dfarm-abc");
  assert.equal(url.includes("+"), false);
  assert.equal(url.includes("\n"), false);
});

test("G-5d 5", () => {
  const m = mailOf({ to: "maria@example.com", inviter: "Jake P", farm: "Smith & Sons #2", farmId: "farm-abc", host: "goldnuts.grok.me" });
  assert.equal(gmailComposeUrl(m).includes("Smith%20%26%20Sons%20%232"), true);
  assert.equal(mailtoUrl(m).includes("Smith%20%26%20Sons%20%232"), true);
  const m2 = mailOf({ to: "maria@example.com", inviter: "", farm: "Test Farm B", farmId: "farm-abc", host: "goldnuts.grok.me" });
  assert.equal(m2.subject.startsWith("The farm owner invited you to"), true);
  assert.equal(inviteMail({ to: "maria", inviter: "Jake P", farm: "Test Farm B", farmId: "farm-abc", host: "goldnuts.grok.me" }), null);
  assert.equal(inviteMail({ to: "a@b.com,c@d.com", inviter: "Jake P", farm: "Test Farm B", farmId: "farm-abc", host: "goldnuts.grok.me" }), null);
  assert.equal(inviteMail({ to: "maria@example.com", inviter: "Jake P", farm: "Test Farm B", farmId: "", host: "goldnuts.grok.me" }), null);
  assert.equal(inviteMail({ to: "maria@example.com", inviter: "Jake P", farm: "Test Farm B", farmId: "x?join=1", host: "goldnuts.grok.me" }), null);
  const m3 = mailOf({ to: " maria@example.com ", inviter: "Jake P", farm: "Test Farm B", farmId: "farm-abc", host: "goldnuts.grok.me" });
  assert.equal(m3.to, "maria@example.com");
});

test("G-5d 6", () => {
  const people = readFileSync(new URL("../../components/field/people-page.tsx", import.meta.url), "utf8");
  assert.match(people, /Open in Gmail/);
  assert.match(people, /Other mail app/);
  assert.match(people, /Copy invite/);
  assert.match(people, /Copied/);
  assert.match(people, /Not copied/);
  assert.match(people, /pp-mail-acts/);
  assert.match(people, /target="_blank"/);
  assert.match(people, /rel="noopener noreferrer"/);
  assert.match(people, /navigator\.clipboard\.writeText/);
  assert.match(people, /gmailComposeUrl\(draft\)/);
  assert.match(people, /mailtoUrl\(draft\)/);
  assert.match(people, /const draft = open && sent && paid \? mailDraft\(\) : null;/);
  assert.match(people, /notEmailedLine\(email, window\.location\.host\)/);
  assert.equal(people.indexOf(String.fromCharCode(96)), -1);
  assert.doesNotMatch(people, /Invite link/);
  const app = readFileSync(new URL("../../components/field/field-app.tsx", import.meta.url), "utf8");
  assert.match(app, /inviteFarmId=\{book\.farm \? book\.farm\.id : ""\}/);
  assert.match(app, /farmPaid=\{book\.farm \? book\.farm\.paid : null\}/);
  const mail = readFileSync(new URL("./invite-mail.ts", import.meta.url), "utf8");
  assert.equal(mail.indexOf("window"), -1);
  assert.equal(mail.indexOf("document"), -1);
  assert.equal(mail.indexOf("navigator"), -1);
  assert.equal(mail.indexOf("localStorage"), -1);
  assert.equal(mail.indexOf("URLSearchParams"), -1);
  assert.equal(mail.indexOf(String.fromCharCode(96)), -1);
});

test("G-5d 7", () => {
  const styles = readFileSync(new URL("../../styles.css", import.meta.url), "utf8");
  const hash = createHash("sha256").update(styles).digest("hex");
  assert.equal(hash, "b407f1fc525e5a5fdb6848778707acd2fa6c99be5b2bb4e4266124cfe5686a1c");
  assert.equal(styles.indexOf(".pp-mail"), -1);
  const css = readFileSync(new URL("../../account-menu.css", import.meta.url), "utf8");
  assert.match(css, /\.pp-mail-acts/);
  assert.match(css, /\.pp-mail-act\.is-done/);
  const focus = readFileSync(new URL("../../components/field/focus.tsx", import.meta.url), "utf8");
  assert.equal((focus.match(/<MasterEntry/g) || []).length, 1);
  const migrations = readdirSync(new URL("../../../migrations", import.meta.url)).filter((file) => /^\d{4}_.+\.sql$/.test(file)).sort();
  assert.equal(migrations[migrations.length - 1], "0023_farm_keys.sql");
});
