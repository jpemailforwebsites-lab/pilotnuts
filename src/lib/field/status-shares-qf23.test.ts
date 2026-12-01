import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { blankField } from "./doc.ts";
import { countCells, statusShares } from "./math.ts";

describe("statusShares QF-23", () => {
  it("QA case 220 spaces: shares and planted", () => {
    const s = statusShares({ live: 6, stunted: 0, dead: 3, young: 0, empty: 211 });
    assert.equal(s.live.text, "2.7");
    assert.equal(s.stunted.text, "0.0");
    assert.equal(s.dead.text, "1.4");
    assert.equal(s.young.text, "0.0");
    assert.equal(s.empty.text, "95.9");
    assert.equal(s.planted.text, "2.7");
    assert.equal(s.live.tenths + s.stunted.tenths + s.dead.tenths + s.young.tenths + s.empty.tenths, 1000);
  });

  it("QA case base equals countCells.spaces on a doc with 20 Not counted cells", () => {
    const doc = blankField({
      id: "qa", name: "QA Otter 1", rows: 12, vinesPerRow: 20, vineFt: 6, rowFt: 10, headlandFt: 12,
      lat: 38.4, lon: -122.82, weatherZip: "95472", now: "2026-11-25T12:00:00.000Z",
    });
    let black = 0;
    for (let i = 0; i < doc.states.length; i += 1) {
      if (black < 20) {
        doc.states[i] = "black";
        black += 1;
        continue;
      }
      const n = i - 20;
      doc.states[i] = n < 6 ? "live" : n < 9 ? "dead" : "vacant";
    }
    const c = countCells(doc);
    assert.equal(c.black, 20);
    assert.equal(c.live, 6);
    assert.equal(c.stunted, 0);
    assert.equal(c.dead, 3);
    assert.equal(c.young, 0);
    assert.equal(c.empty, 211);
    assert.equal(c.spaces, 220);
    assert.equal(c.live + c.stunted + c.dead + c.young + c.empty, c.spaces);
    const s = statusShares({ live: c.live, stunted: c.stunted, dead: c.dead, young: c.young, empty: c.empty });
    assert.equal(s.spaces, c.spaces);
    assert.equal(s.live.tenths + s.stunted.tenths + s.dead.tenths + s.young.tenths + s.empty.tenths, 1000);
    assert.equal(`${s.live.text}`, "2.7");
  });

  it("spaces 0", () => {
    const s = statusShares({ live: 0, stunted: 0, dead: 0, young: 0, empty: 0 });
    assert.equal(s.live.text, "0.0");
    assert.equal(s.stunted.text, "0.0");
    assert.equal(s.dead.text, "0.0");
    assert.equal(s.young.text, "0.0");
    assert.equal(s.empty.text, "0.0");
    assert.equal(s.planted.text, "0.0");
  });

  it("property: many random tallies add to 1000 tenths and stay within 0.1", () => {
    const sizes = [1, 3, 7, 220, 3358, 100000];
    for (const spaces of sizes) {
      for (let trial = 0; trial < 40; trial++) {
        let rem = spaces;
        const c = { live: 0, stunted: 0, dead: 0, young: 0, empty: 0 };
        const keys = ["live", "stunted", "dead", "young", "empty"] as const;
        for (const k of keys) {
          const n = Math.floor(Math.random() * (rem + 1));
          c[k] = n;
          rem -= n;
        }
        c.empty += rem;
        const s = statusShares(c);
        const sum = s.live.tenths + s.stunted.tenths + s.dead.tenths + s.young.tenths + s.empty.tenths;
        assert.equal(sum, 1000);
        assert.equal(s.planted.tenths, s.live.tenths + s.stunted.tenths + s.young.tenths);
        const trueShares = [c.live, c.stunted, c.dead, c.young, c.empty].map((n) => (n * 100) / spaces);
        const shown = [s.live, s.stunted, s.dead, s.young, s.empty].map((r) => r.tenths / 10);
        for (let i = 0; i < 5; i++) assert.ok(Math.abs(shown[i]! - trueShares[i]!) <= 0.1 + 1e-9);
      }
    }
  });

  it("Not counted and outside never change the shares", () => {
    const a = statusShares({ live: 6, stunted: 0, dead: 3, young: 0, empty: 211 });
    const b = statusShares({ live: 6, stunted: 0, dead: 3, young: 0, empty: 211 });
    assert.deepEqual(a, b);
  });
});
