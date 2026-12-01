import { useState } from "react";
import { DISPLAY_STAGES, displayIndex, fieldStage, matureAdvanceTarget, seasonMarks, seasonViewOp, stageLabel, stageScopeLabel, stageSetOp, advanceOp, varietalDisplayStage, isDisplayStage, saveVarietalDisplayStage, type DisplayStage } from "@/lib/field/phenology";
import { stageScope } from "@/lib/field/stage-keys";
import { stageCard } from "@/lib/field/season-plan";
import { BABY_STAGES, blockStageOf, effectiveAge, indexCell, isBaby, nextBaby, prevBaby, replantsTurning, withTurned, type BabyStage } from "@/lib/field/baby-block";
import type { FieldDoc, Op, Varietal, VigorPrompt } from "@/lib/field/types";
import { VIGOR_ADVANCE_CHIPS, vigorAdvancePayloads, vigorAdvancePick, vigorAdvanceRead, vigorAdvanceVarietals, type VigorClass, type VigorRead } from "@/lib/field/vigor";
import { tombstoneStages, upsertStages, addMissingStageTombstones } from "@/lib/field/stage-log";
import { upsertSnapshots } from "@/lib/field/snapshot-log";
import { buildSnapshotPayload } from "@/lib/field/snapshot-payload";
import { foldOps, planStageMove, stageTombstoneRows, type PlanStageMoveInput } from "@/lib/field/stage-keys";
import { archiveReport, isPlanPetiole, reportsFor } from "@/lib/field/plan-evidence";
import { HarvestRecord } from "./harvest-record";
import { StageCheckDialog } from "./stage-check";
import { StageRail } from "../apply/stage-rail";

function rejected(result: unknown): boolean {
  return !!result && typeof result === "object" && "ok" in result && (result as { ok: boolean }).ok === false;
}

function varietalPatch(doc: FieldDoc, varietal: Varietal): Op {
  return { id: crypto.randomUUID(), fieldId: doc.id, type: "varietal.patch", varietal, baseVersion: doc.version };
}

/** Advance or step back the one field stage. Confirm before it moves. A baby block uses its own four stages. */
export function StageBar(props: {
  doc: FieldDoc;
  season: number;
  today: string;
  varietalId?: string | null;
  onCommit?: (op: Op) => unknown;
  onGrow?: () => void;
  settings?: { vigorPrompt?: VigorPrompt | null } | null;
}) {
  const varietal = props.varietalId ? props.doc.varietals.find((item) => item.id === props.varietalId && !item.deletedAt) ?? null : null;
  const cls = varietal ? effectiveAge(varietal, props.season) : null;
  const baby = varietal && cls && isBaby(cls) ? { varietal, cls } : null;
  const field = fieldStage(props.doc, props.season);
  const babyStage = baby ? blockStageOf(baby.varietal, props.season, field) : null;
  const scoped = props.varietalId ? varietalDisplayStage(props.doc, props.varietalId) : null;
  const stage = (props.varietalId && isDisplayStage(scoped) ? scoped : field) as DisplayStage | null;
  const liveStage = baby ? null : (stage ?? "Dormant");
  const at = displayIndex(liveStage);
  const rolled = baby ? null : matureAdvanceTarget(liveStage, props.season);
  const next = baby
    ? (babyStage === "Post" ? "Dormant" : nextBaby(babyStage!))
    : rolled?.stage ?? null;
  const prev = baby ? prevBaby(babyStage!) : at > 0 ? DISPLAY_STAGES[at - 1]! : null;
  const [ask, setAsk] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [card, setCard] = useState<DisplayStage | null>(null);
  const [railOn, setRailOn] = useState(false);
  const [vigorPick, setVigorPick] = useState<VigorClass | null>(null);

  function advanceRead(target: string | null): VigorRead | null {
    if (baby || !target) return null;
    const read = vigorAdvanceRead(target, props.settings);
    return read && vigorAdvanceVarietals(props.doc, props.season, props.varietalId).length > 0 ? read : null;
  }

  /** One stage record and one snapshot per (field, season, scope, stage). Never blocks or undoes the move. */
  function saveStageMove(move: Omit<PlanStageMoveInput, "fieldId" | "payload" | "nowIso">, payloadVarietalId: string | null, committed: readonly Op[]) {
    try {
      const nowIso = new Date().toISOString();
      const payload = move.forward ? buildSnapshotPayload(foldOps(props.doc, committed), payloadVarietalId, move.snapshotSeason) : null;
      const plan = planStageMove({ ...move, fieldId: props.doc.id, payload, nowIso });
      upsertStages(plan.upsert);
      tombstoneStages(plan.tombstoneIds, nowIso);
      addMissingStageTombstones(stageTombstoneRows({ ...move, fieldId: props.doc.id, payload, nowIso }));
      upsertSnapshots(plan.snapshots);
    } catch (err) {
      console.warn("Stage record was not saved", err);
    }
  }

  function archiveDormantPetioles(closedSeason: number) {
    if (!props.varietalId) return;
    for (const report of reportsFor(props.doc.id, props.varietalId)) {
      if (report.kind === "tissue" && isPlanPetiole(report) && !report.archived && report.season === closedSeason) archiveReport(report.id);
    }
  }

  function commitBaby(target: BabyStage, season: number) {
    if (!props.onCommit || !baby) return;
    const forward = BABY_ORDER(babyStage!) < BABY_ORDER(target) || season > props.season;
    const nextCls = effectiveAge(baby.varietal, season);
    const committed: Op[] = [];
    if (!isBaby(nextCls)) {
      const stageOp = stageSetOp(props.doc, season, "Dormant", new Date().toISOString());
      const result = props.onCommit(stageOp);
      if (rejected(result)) {
        setError((result as { reason?: string }).reason || "The stage was not saved.");
        return;
      }
      committed.push(stageOp);
    } else {
      const patchOp = varietalPatch(props.doc, {
        ...baby.varietal,
        blockStage: { season, stage: target, setAt: new Date().toISOString() },
      });
      const result = props.onCommit(patchOp);
      if (rejected(result)) {
        setError((result as { reason?: string }).reason || "The stage was not saved.");
        return;
      }
      committed.push(patchOp);
      if (season !== props.season) {
        const viewOp = seasonViewOp(props.doc, season);
        if (!rejected(props.onCommit(viewOp))) committed.push(viewOp);
      }
    }
    const isClose = babyStage === "Post" && target === "Dormant" && season > props.season;
    saveStageMove({ season, scope: baby.varietal.id, fromStage: babyStage, toStage: target, forward, rail: BABY_STAGES, kind: isClose ? "season_close" : "stage", snapshotSeason: isClose ? props.season : season }, baby.varietal.id, committed);
    if (target === "Dormant") archiveDormantPetioles(season > props.season ? props.season : season);
    setError("");
    setAsk(null);
    if (forward && target === "Grow" && season === props.season) props.onGrow?.();
  }

  function commit(target: DisplayStage) {
    if (!props.onCommit) return;
    const forward = stage == null || displayIndex(target) > displayIndex(stage);
    const nowIso = new Date().toISOString();
    const committed: Op[] = [];
    let stageOp: Op | null = null;

    if (props.varietalId) {
      stageOp = advanceOp(props.doc, props.varietalId, target, props.today, nowIso);
      if (!stageOp) {
        setError("The stage was not saved.");
        return;
      }
    } else {
      stageOp = stageSetOp(props.doc, props.season, target, nowIso);
    }

    const result = props.onCommit(stageOp);
    if (rejected(result)) {
      setError((result as { reason?: string }).reason || "The stage was not saved.");
      return;
    }
    committed.push(stageOp);
    if (props.varietalId) saveVarietalDisplayStage(props.varietalId, target);
    if (forward && stage === "Harvest" && target === "Post") {
      for (const group of replantsTurning(props.doc, props.season)) {
        const row = props.doc.varietals.find((item) => item.id === group.varietalId);
        if (!row) continue;
        const paintOp: Op = {
          id: crypto.randomUUID(),
          fieldId: props.doc.id,
          type: "paint",
          baseVersion: props.doc.version,
          season: props.season,
          cells: group.indexes.map((index) => {
            const cell = indexCell(props.doc.vinesPerRow, index);
            return { r: cell.r, v: cell.v, state: "live" as const, before: "baby" as const, keepPlanted: true };
          }),
        };
        if (!rejected(props.onCommit(paintOp))) committed.push(paintOp);
        const patchOp = varietalPatch(props.doc, withTurned(row, props.season, group.indexes.length));
        if (!rejected(props.onCommit(patchOp))) committed.push(patchOp);
      }
    }
    setError("");
    setAsk(null);
    if (forward) setCard(target);
    const read = forward ? advanceRead(target) : null;
    if (read) {
      for (const record of vigorAdvancePayloads(props.doc, props.season, read, vigorPick, props.today, undefined, props.varietalId)) {
        const vigorOp: Op = { id: crypto.randomUUID(), fieldId: props.doc.id, type: "vigor.upsert", baseVersion: props.doc.version, record };
        const saved = props.onCommit(vigorOp);
        if (rejected(saved)) {
          setError((saved as { reason?: string }).reason || "Vigor was not saved.");
          break;
        }
        committed.push(vigorOp);
      }
    }
    const scope = stageScope(props.varietalId ?? null);
    saveStageMove(
      { season: props.season, scope, fromStage: stage ?? null, toStage: target, forward, rail: DISPLAY_STAGES, kind: "stage", snapshotSeason: props.season },
      props.varietalId ?? null,
      committed,
    );
    if (target === "Dormant") archiveDormantPetioles(props.season);
    setVigorPick(null);
  }

  function commitAt(season: number, target: DisplayStage) {
    if (!props.onCommit) return;
    const nowIso = new Date().toISOString();
    let stageOp: Op | null = null;
    if (props.varietalId) {
      stageOp = advanceOp(props.doc, props.varietalId, target, props.today, nowIso);
      if (!stageOp) {
        setError("The stage was not saved.");
        return;
      }
    } else {
      stageOp = stageSetOp(props.doc, season, target, nowIso);
    }
    const result = props.onCommit(stageOp);
    if (rejected(result)) {
      setError((result as { reason?: string }).reason || "The stage was not saved.");
      return;
    }
    if (props.varietalId) saveVarietalDisplayStage(props.varietalId, target);
    const isClose = season > props.season && target === "Dormant";
    const scope = props.varietalId ? stageScope(props.varietalId) : "field";
    saveStageMove({ season, scope, fromStage: "Post", toStage: target, forward: true, rail: DISPLAY_STAGES, kind: isClose ? "season_close" : "stage", snapshotSeason: isClose ? props.season : season }, props.varietalId ?? null, [stageOp]);
    if (target === "Dormant") archiveDormantPetioles(isClose ? props.season : season);
    setError("");
    setAsk(null);
  }

  const movingForward = ask != null && (baby
    ? (babyStage === "Post" ? ask === "Dormant" : BABY_ORDER(ask) > BABY_ORDER(babyStage!))
    : ((stage === "Post" && ask === "Dormant") || stage == null || displayIndex(ask as DisplayStage) > displayIndex(stage)));
  const askRead = movingForward ? advanceRead(ask) : null;
  const opened = card ? stageCard(props.doc, props.season, card) : null;
  const currentLabel = baby ? babyStage : liveStage ? stageLabel(liveStage) : "";
  const postRoll = !baby && stage === "Post" && next === "Dormant";
  const askSeason = ask === "Dormant" && ((baby && babyStage === "Post") || (!baby && stage === "Post")) ? props.season + 1 : props.season;
  const iconStage = baby ? (babyStage ?? "Dormant") : (liveStage ?? "Dormant");
  const railStages = baby ? BABY_STAGES : DISPLAY_STAGES;

  return (
    <>
    <style>{`
      .sp-stage-acts-line {
        display: flex;
        justify-content: space-between;
        align-items: center;
        margin: 0 0 4px;
        min-height: 20px;
      }
      .sp-stage-acts-line .sp-step,
      .sp-stage-acts-line .sp-adv {
        background: transparent;
        border: none;
        color: #C9A227;
        font-size: 13px;
        padding: 0;
      }
    `}</style>
    <div className="sp-stage">
      <div className="sp-stage-acts-line">
        {prev ? <button type="button" className="sp-step" onClick={() => { setError(""); setVigorPick(null); setAsk(prev); }}>‹ {baby ? prev : stageLabel(prev)}</button> : <span />}
        {next ? <button type="button" className="sp-adv" onClick={() => { setError(""); const read = advanceRead(next); setVigorPick(read ? vigorAdvancePick(props.doc, props.season, read, props.varietalId) : null); setAsk(next); }}>Advance</button> : null}
      </div>
      <StageRail
        stages={railStages}
        now={iconStage}
        viewed={iconStage}
        onView={() => {}}
      />
      {!baby && stage === "Harvest" ? <HarvestRecord doc={props.doc} season={props.season} today={props.today} onCommit={props.onCommit} /> : null}
      {error ? <p className="note warn">{error}</p> : null}
      {ask ? (
        <div className="scrim is-open" onClick={() => setAsk(null)} role="presentation">
          <div className="dialog" role="alertdialog" aria-label={movingForward ? "Advance stage" : "Step back"} onClick={(event) => event.stopPropagation()}>
            <h2>{movingForward ? `Advance to ${baby ? askName(ask) : stageLabel(ask)}?` : `Step back to ${baby ? ask : stageLabel(ask)}?`}</h2>
            <p>
              {currentLabel ? `This block is ${currentLabel}.` : "This field has no stage yet."}
              {" "}Plan, Apply, and Data will show {baby ? askName(ask) : stageLabel(ask)} for {askSeason}.
              {!baby && ask === "Dormant" && seasonMarks(props.doc).some((item) => item.season < props.season) ? " Earlier seasons stay as they were." : ""}
            </p>
            {askRead ? (
              <div className="dialog-vigor" role="group" aria-label="Vigor">
                <div className="dialog-vigor-label">Vigor · optional</div>
                <div className="dialog-vigor-chips">
                  {VIGOR_ADVANCE_CHIPS.map((chip) => (
                    <button key={chip.vigor} type="button" className={vigorPick === chip.vigor ? "chip is-selected" : "chip"} aria-pressed={vigorPick === chip.vigor} onClick={() => setVigorPick(vigorPick === chip.vigor ? null : chip.vigor)}>{chip.label}</button>
                  ))}
                </div>
                <div className="dialog-vigor-hint">High holds soil N in Plan. Leave blank if you are not scoring it.</div>
              </div>
            ) : null}
            <div className="dialog-foot">
              <button type="button" className="btn btn-ghost btn-lg" onClick={() => setAsk(null)}>Back</button>
              <button type="button" className="btn btn-primary btn-lg" onClick={() => {
                if (baby && (ask === "Dormant" || ask === "Budbreak" || ask === "Grow" || ask === "Post")) {
                  const season = babyStage === "Post" && ask === "Dormant" ? props.season + 1 : props.season;
                  commitBaby(ask, season);
                } else if (!baby && stage === "Post" && ask === "Dormant") {
                  commitAt(props.season + 1, "Dormant");
                } else commit(ask as DisplayStage);
              }}>{movingForward ? "Advance" : "Step back"}</button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
    {card && opened ? <StageCheckDialog stage={card} season={props.season} scope={stageScopeLabel(varietal?.name)} card={opened} onClose={() => setCard(null)} /> : null}
    </>
  );
}

function BABY_ORDER(stage: string): number {
  return stage === "Dormant" ? 0 : stage === "Budbreak" ? 1 : stage === "Grow" ? 2 : stage === "Post" ? 3 : -1;
}

function askName(stage: string | null): string {
  return stage === "Post" ? "Post" : stage ?? "";
}

export function chooseSeasonOp(doc: FieldDoc, year: number, _today: string): Op {
  // The chip only views. Only Advance writes a season mark (Jordin, 17 Nov 2026).
  return seasonViewOp(doc, year);
}
