import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

type ReasonInput = {
  sendBlocked: boolean;
  sneak: boolean;
  writeBlocked: string;
  noRecipient: boolean;
  paceNote: string;
  preview: boolean;
};

/** Same priority as ApplyComposer sendReason. Pace notes and Preview stay off this line. */
function sendReason(input: ReasonInput): string {
  return !input.sendBlocked
    ? ""
    : input.sneak
    ? "Insight locked"
    : input.writeBlocked
    ? input.writeBlocked
    : input.noRecipient
    ? "Choose at least one varietal."
    : "";
}

test("Send reason states the actual cause, never a pace note or Preview", () => {
  const src = readFileSync(new URL("../../components/apply/ApplyComposer.tsx", import.meta.url), "utf8");
  const body = src.slice(src.indexOf("const sendReason"), src.indexOf("const capPending"));
  assert.match(body, /const sendReason = negative \? "Enter a positive amount\." : overHand \? "Not enough on hand\." : !sendBlocked/);
  assert.match(body, /props\.sneak\s*\?\s*"Insight locked"/);
  assert.match(body, /props\.writeBlocked/);
  assert.match(body, /noRecipient\s*\?\s*"Choose at least one varietal\."/);
  assert.doesNotMatch(body, /Preview|paceNotes|Unlock Insight|split\.reason/);
  assert.match(src, /disabled=\{sendBlocked\}/);
  assert.match(src, /const sendBlocked = !!props\.sneak \|\| !!props\.writeBlocked \|\| noRecipient \|\| !split\.ok \|\| capBlocksSend\(\) \|\| overHand \|\| negative/);

  const blocked = { sendBlocked: true, sneak: false, writeBlocked: "", noRecipient: false, paceNote: "Leaves off · N would wash out", preview: true };
  assert.equal(sendReason({ ...blocked, sendBlocked: false, sneak: true }), "");
  assert.equal(sendReason({ ...blocked, sneak: true, writeBlocked: "View only", noRecipient: true }), "Insight locked");
  assert.equal(sendReason({ ...blocked, writeBlocked: "View only", noRecipient: true }), "View only");
  assert.equal(sendReason({ ...blocked, noRecipient: true }), "Choose at least one varietal.");
  assert.equal(sendReason(blocked), "");
});
