import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  SIGN_IN_ERROR_CALLBACK,
  SIGN_IN_FAIL_LINE,
  SIGN_IN_RETURN_COOKIE,
  cookieHas,
  knownProvider,
  signInBoot,
  signInFailed,
  stripSignInParams,
} from "../auth/sign-in-return.ts";
import { freshLaborCategory, laborPostReady } from "./labor.ts";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

test("a failed sign-in URL is recognized and then stripped", () => {
  assert.equal(signInFailed("?signin=failed"), true);
  assert.equal(signInFailed("?error=state_mismatch"), true);
  assert.equal(signInFailed(""), false);
  assert.equal(signInFailed("?tab=field"), false);
  assert.equal(stripSignInParams("https://gardennuts.example/?signin=failed&error=state_mismatch"), "/");
  assert.equal(stripSignInParams("/?signin=failed&tab=data"), "/?tab=data");
  const boot = signInBoot("?signin=failed", `${SIGN_IN_RETURN_COOKIE}=1`);
  assert.equal(boot.failed, true);
  assert.equal(boot.returning, false);
  assert.equal(signInBoot("", `${SIGN_IN_RETURN_COOKIE}=1`).returning, true);
  assert.equal(signInBoot("", "").returning, false);
  assert.equal(cookieHas("a=1; fv_signin=1", SIGN_IN_RETURN_COOKIE), true);
  assert.equal(knownProvider("grok-x"), "grok-x");
  assert.equal(knownProvider(null), "grok-google");
  assert.equal(SIGN_IN_ERROR_CALLBACK, "/?signin=failed");
  const buttons = [
    read("../../components/field/field-app.tsx"),
    read("../../components/field/focus.tsx"),
    read("../../routes/login.tsx"),
    read("../auth/gates.tsx"),
    read("../auth/client.ts"),
  ].join("\n");
  assert.match(buttons, /errorCallbackURL: "\/\?signin=failed"/);
  assert.match(buttons, /errorCallbackURL = opts.errorCallbackURL \?\? SIGN_IN_ERROR_CALLBACK/);
  assert.match(buttons, /authClient\.signIn\.oauth2/);
  assert.doesNotMatch(read("../auth/client.ts"), /getItem\(["']oauth|cachedUrl|authorizeUrl/);
  assert.equal(SIGN_IN_FAIL_LINE, "Sign-in timed out. Try again");
  assert.match(read("../../components/field/field-app.tsx"), /SIGN_IN_FAIL_LINE/);
  assert.match(read("../../components/field/field-app.tsx"), /Try again/);
  const splash = read("../../routes/index.tsx");
  assert.match(splash, /SIGNING_IN_LINE/);
  assert.match(splash, /signingIn \?/);
  assert.match(splash, /data\.signingIn && hold/);
});

test("new labor with no project starts unset and Save stays blocked", () => {
  assert.equal(freshLaborCategory("", "", ""), "");
  assert.equal(freshLaborCategory("field", "", ""), "field");
  assert.equal(freshLaborCategory("", "irrigation", ""), "irrigation");
  assert.equal(freshLaborCategory("", "", "plant"), "plant");
  const open = { canWrite: true, hours: 4, date: "2026-11-15", crew: 1, category: "", hasProject: false };
  assert.equal(laborPostReady(open), false);
  assert.equal(laborPostReady({ ...open, category: "field" }), true);
  assert.equal(laborPostReady({ ...open, hasProject: true }), true);
  assert.equal(laborPostReady({ ...open, category: "field", hours: 0 }), false);
  const sheet = read("../../components/field/labor-sheet.tsx");
  assert.match(sheet, /freshLaborCategory\(existing \? laborCategory\(existing\) : "", props\.initialCategory, project0\?\.category\)/);
  assert.match(sheet, /laborPostReady\(/);
  assert.doesNotMatch(sheet, /project0\?\.category \?\? "field"/);
});
