import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { BABY_STAGES } from "./baby-block.ts";
import { DISPLAY_STAGES } from "./phenology.ts";
import { railCountsAsTap, railFrame, railGesture, railMove, railSwipe, railTap, railWheelStep } from "./stage-rail.ts";

const stages = DISPLAY_STAGES;

test("the rail centers Bloom and stops at the edge for Dormant and Post", () => {
  const dormant = railFrame(stages, "Dormant", "Dormant");
  assert.deepEqual(dormant.visible, ["Dormant", "Budbreak", "Shoot", "Bloom", "Set"]);
  assert.deepEqual(dormant.left, []);
  assert.equal(dormant.right[0], "Lag");
  assert.equal(dormant.nowPlace, "edge");
  assert.equal(dormant.viewedPlace, "edge");
  assert.equal(dormant.nowSide, "visible");

  const bloom = railFrame(stages, "Bloom", "Bloom");
  assert.deepEqual(bloom.visible, ["Budbreak", "Shoot", "Bloom", "Set", "Lag"]);
  assert.deepEqual(bloom.left, ["Dormant"]);
  assert.deepEqual(bloom.right, ["Veraison", "Harvest", "Post"]);
  assert.equal(bloom.nowPlace, "center");
  assert.equal(bloom.viewedPlace, "center");

  const post = railFrame(stages, "Post", "Post");
  assert.deepEqual(post.visible, ["Set", "Lag", "Veraison", "Harvest", "Post"]);
  assert.deepEqual(post.right, []);
  assert.equal(post.left.at(-1), "Bloom");
  assert.equal(post.nowPlace, "edge");
  assert.equal(post.viewedPlace, "edge");
  assert.equal(post.nowSide, "visible");
});

test("swipe and tap preview a stage, and tapping the preview returns to Now", () => {
  assert.equal(railSwipe(stages, "Bloom", 1), "Set");
  assert.equal(railSwipe(stages, "Dormant", -1), "Dormant");
  assert.equal(railSwipe(stages, "Post", 1), "Post");

  assert.equal(railTap(stages, "Bloom", "Bloom", "left"), "Dormant");
  assert.equal(railTap(stages, "Bloom", "Bloom", "right"), "Veraison");

  let viewed = railSwipe(stages, "Bloom", 1);
  viewed = railSwipe(stages, viewed, 1);
  viewed = railSwipe(stages, viewed, 1);
  assert.equal(viewed, "Veraison");
  const preview = railFrame(stages, "Bloom", viewed);
  assert.equal(preview.viewedPlace, "center");
  assert.deepEqual(preview.visible, ["Set", "Lag", "Veraison", "Harvest", "Post"]);
  assert.equal(preview.nowPlace, "stack");
  assert.equal(preview.nowSide, "left");
  assert.equal(railTap(stages, "Bloom", "Veraison", "Veraison"), "Bloom");
  assert.equal(railTap(stages, "Bloom", "Set", "Set"), "Bloom");
  assert.equal(railTap(stages, "Bloom", "Bloom", "Bloom"), "Bloom");
});

test("a baby block uses the same rail with its 4 stages and no stacks", () => {
  const now = railFrame(BABY_STAGES, "Budbreak", "Budbreak");
  assert.deepEqual(now.visible, ["Dormant", "Budbreak", "Grow", "Post"]);
  assert.deepEqual(now.left, []);
  assert.deepEqual(now.right, []);
  assert.equal(now.nowPlace, "center");
  const edge = railFrame(BABY_STAGES, "Dormant", "Post");
  assert.equal(edge.nowPlace, "edge");
  assert.equal(edge.viewedPlace, "edge");
  assert.equal(railSwipe(BABY_STAGES, "Post", 1), "Post");
  assert.equal(railTap(BABY_STAGES, "Budbreak", "Grow", "Grow"), "Budbreak");
});

test("390 stacks the nine stages and 1024 lays every chip flat", () => {
  const phone = railFrame(stages, "Dormant", "Dormant", 390);
  assert.deepEqual(phone.visible, ["Dormant", "Budbreak", "Shoot", "Bloom", "Set"]);
  assert.equal(phone.left.length, 0);
  assert.ok(phone.right.length > 0);
  const bloom = railFrame(stages, "Bloom", "Bloom", 390);
  assert.deepEqual(bloom.visible, ["Budbreak", "Shoot", "Bloom", "Set", "Lag"]);
  assert.deepEqual(bloom.left, ["Dormant"]);
  const wide = railFrame(stages, "Dormant", "Bloom", 1024);
  assert.deepEqual(wide.visible, [...stages]);
  assert.deepEqual(wide.left, []);
  assert.deepEqual(wide.right, []);
  assert.equal(wide.nowSide, "visible");
  const baby = railFrame(BABY_STAGES, "Budbreak", "Budbreak", 390);
  assert.deepEqual(baby.left, []);
  assert.deepEqual(baby.right, []);
  assert.deepEqual(railFrame(BABY_STAGES, "Budbreak", "Grow", 1024).visible, [...BABY_STAGES]);
});

test("a stacked rail drag and a horizontal wheel move the window", () => {
  const width = 593;
  const bloom = railFrame(stages, "Bloom", "Bloom", width);
  assert.equal(bloom.visible.length, 5);
  assert.ok(bloom.left.length + bloom.right.length > 0);
  assert.equal(bloom.visible.includes("Harvest"), false);
  const pitch = 76 + 6;
  const towardHarvest = railGesture(-4 * pitch, 0, pitch);
  assert.equal(towardHarvest.drag, true);
  assert.equal(railCountsAsTap(towardHarvest.drag), false);
  const viewed = railMove(stages, "Bloom", towardHarvest.steps);
  assert.equal(viewed, "Harvest");
  const shifted = railFrame(stages, "Bloom", viewed, width);
  assert.ok(shifted.visible.includes("Harvest"));
  assert.equal(shifted.visible.includes("Budbreak"), false);
  // A native image drag ends in pointercancel. The last point still snaps.
  const cancelled = railGesture(20 - 230, 238 - 238, pitch);
  assert.equal(cancelled.drag, true);
  assert.equal(railMove(stages, "Bloom", cancelled.steps), "Veraison");
  assert.equal(railWheelStep(420, 0), 1);
  assert.equal(railMove(stages, "Bloom", railWheelStep(420, 0)), "Set");
  const wheeled = railFrame(stages, "Bloom", "Set", width);
  assert.notDeepEqual(wheeled.visible, bloom.visible);
  assert.equal(railGesture(8, 40, pitch).drag, false);
  assert.equal(railWheelStep(0, 420), 0);
  const ui = readFileSync(new URL("../../components/apply/stage-rail.tsx", import.meta.url), "utf8");
  assert.match(ui, /onPointerCancel/);
  assert.match(ui, /endDrag/);
  assert.match(ui, /draggable=\{false\}/);
  assert.match(ui, /onDragStart/);
  assert.match(ui, /capture: true/);
});

test("a drag snaps by chips and a horizontal wheel moves one stage", () => {
  const one = railGesture(-82, 4, 82);
  assert.equal(one.drag, true);
  assert.equal(one.steps, 1);
  assert.equal(railCountsAsTap(one.drag), false);
  assert.equal(railMove(stages, "Bloom", one.steps), "Set");
  const three = railGesture(-246, 0, 82);
  assert.equal(three.drag, true);
  assert.equal(three.steps, 3);
  assert.equal(railMove(stages, "Bloom", three.steps), "Veraison");
  const tap = railGesture(-12, 3, 82);
  assert.equal(tap.drag, false);
  assert.equal(railCountsAsTap(tap.drag), true);
  assert.equal(railGesture(10, 40, 82).drag, false);
  assert.equal(railWheelStep(120, 4), 1);
  assert.equal(railWheelStep(-400, 2), -1);
  assert.equal(railWheelStep(4, 80), 0);
  assert.equal(railMove(stages, "Bloom", railWheelStep(180, 0)), "Set");
  assert.equal(railMove(stages, "Dormant", -1), "Dormant");
});

