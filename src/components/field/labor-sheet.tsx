// Recovered from the last build after a bad write. Behavior matches that build.
// @ts-nocheck
import { Fragment, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  Bug,
  Check,
  Compass,
  Droplets,
  FlaskConical,
  Grape,
  Pencil,
  Scissors,
  Sprout,
  Trash2,
  Upload,
  Wrench,
  X,
  ChevronRight,
  MapPin,
} from "lucide-react";
import { activeProjects, activeValves, activeVarietals, allProjects, completedProjects, draftProjects, openIssues, resolvedIssues } from "@/lib/field/doc";
import { isBoardIssue, issueAge, issueCategory, issueMapKeys, issueSeverity, issueSpot, issueTitle, ISSUE_CHIPS, LABOR_CATEGORY_COLOR, LABOR_CATEGORY_LABEL, LABOR_CATEGORY_META, freshLaborCategory, isLaborCategory, laborCategory, laborPostReady, NOTE_PRESETS, projectLaborStats } from "@/lib/field/labor";
import { laborTemplateCsv, parseLaborFile, type LaborImport } from "@/lib/field/labor-import";
import { useBackLayer } from "./use-back";
import { ScopeChip, ScopeRow } from "./scope-chip";
import { type FieldDoc, type LaborCategory, type LaborEntry, type Op, type ProjectEntry, type ScoutLog } from "@/lib/field/types";
import { formatDay, parseHoursText } from "@/lib/field/units";
import { localDayOf } from "@/lib/field/local-day";
import { localDayLabel } from "@/lib/field/timeline";
import { addDays } from "@/lib/field/water";
import { withNamedUndo } from "@/lib/field/quiet-toast";
import { WarnLine } from "./warn-sheet";
import { topSoon, useWarn } from "./use-warnings";

export type IssuePin = {
  label: string;
  row?: number;
  vine?: number;
  varietalId?: string;
  valveId?: string;
  cells?: { r: number; v: number }[];
};

var CAT_ICON = {
	field: Compass,
	canopy: Scissors,
	irrigation: Droplets,
	fertilizer: FlaskConical,
	pest: Bug,
	plant: Sprout,
	harvest: Grape,
	misc: Wrench
};
var HOUR_PRESETS = [
	.5,
	1,
	2,
	4,
	8,
	16,
	24
];
var TARGET_PRESETS = [
	8,
	16,
	24,
	40
];
var TITLE_CHIPS = [
	"Nets",
	"Pruning",
	"Suckering",
	"Shoot thinning",
	"Leaf pulling",
	"Weed control",
	"Trellis repair",
	"Harvest"
];
function uid() {
	return crypto.randomUUID();
}
function num1(n) {
	return (Math.round((n + Number.EPSILON) * 100) / 100).toFixed(1).replace(/\.0$/, "");
}
export function canWriteBook(editor, signedIn) {
	return Boolean(editor || !signedIn);
}
export function commitProjectStatus(doc, project, nextStatus, onCommit) {
	const now = (new Date()).toISOString();
	return onCommit({
		id: uid(),
		fieldId: doc.id,
		type: "project.upsert",
		baseVersion: doc.version,
		at: now,
		project: {
			...project,
			status: nextStatus,
			completedAt: nextStatus === "done" ? now : null,
			updatedAt: now,
			deletedAt: project.deletedAt ?? null
		}
	});
}
export function resolveIssue(doc, issue, onCommit, note = "") {
	const trimmed = (note ?? "").trim().slice(0, 200);
	return onCommit({
		id: uid(),
		fieldId: doc.id,
		type: "scout.upsert",
		baseVersion: doc.version,
		log: {
			...issue,
			replant: issue.kind === "replant" ? "done" : issue.replant,
			resolvedAt: (new Date()).toISOString(),
			resolvedNote: trimmed || null
		}
	});
}
export function reopenProblem(doc, log, onCommit) {
	const current = doc.scouts.find((item) => item.id === log.id) ?? log;
	return onCommit({
		id: uid(),
		fieldId: doc.id,
		type: "scout.upsert",
		baseVersion: doc.version,
		log: {
			...current,
			replant: current.kind === "replant" ? "needed" : current.replant,
			resolvedAt: null,
			resolvedNote: null
		}
	});
}
function projectTarget(doc, project) {
	if (project.varietalId) return doc.varietals.find((item) => item.id === project.varietalId)?.name || doc.name;
	if (project.valveId) return doc.valves.find((item) => item.id === project.valveId)?.name || doc.name;
	return doc.name;
}
function SpecificVarietalField(props: {
	doc: FieldDoc;
	varietalId: string;
	onVarietalId: (id: string) => void;
}) {
	const varietals = activeVarietals(props.doc);
	return (
		<div>
			<p className="fx-k">Specific varietal (or entire field)</p>
			<ScopeRow label="Varietal">
				<ScopeChip label={`All of ${props.doc.name}`} pressed={props.varietalId === ""} onClick={() => props.onVarietalId("")} />
				{varietals.map((item) => (
					<ScopeChip key={item.id} label={item.name} color={item.color} dot pressed={props.varietalId === item.id} onClick={() => props.onVarietalId(item.id)} />
				))}
			</ScopeRow>
		</div>
	);
}
export function CategoryGrid(props) {
	return <div className="fx-cat-block"><div className="fx-cat-head"><span className="fx-k">{props.label ?? "Category"}</span></div><div className="fx-cat-grid" role="group" aria-label={props.label ?? "Category"}>{LABOR_CATEGORY_META.map((cat) => {
				const Icon = CAT_ICON[cat.id];
				const active = props.value === cat.id;
				return <button key={cat.id} type="button" className={`fx-cat-tile${active ? " is-on" : ""}`} aria-pressed={active} disabled={props.disabled} style={active ? {
						borderColor: cat.color,
						background: `${cat.color}24`,
						color: cat.color
					} : void 0} onClick={() => props.onChange(cat.id)}><Icon size={18} strokeWidth={1.9} /><i style={{ background: cat.color }} /><span>{cat.label}</span></button>;
			})}</div></div>;
}
export function HoursForm(props) {
	useBackLayer("sheet", !!props.doc && props.sheetOpen !== false, props.onBack);
	const doc = props.doc;
	const existing = doc?.labor.find((entry) => entry.id === props.entryId && !entry.deletedAt);
	const warn = useWarn();
	const soon = !existing ? topSoon(warn.active, props.today) : null;
	const projects = doc ? allProjects(doc) : [];
	const seedProject = existing?.projectId || props.projectId || "";
	const project0 = projects.find((item) => item.id === seedProject) ?? null;
	const [projectId, setProjectId] = useState(project0?.id ?? "");
	const [category, setCategory] = useState(freshLaborCategory(existing ? laborCategory(existing) : "", props.initialCategory, project0?.category));
	const [target, setTarget] = useState(existing?.varietalId || props.varietalId || project0?.varietalId || "");
	const [valve, setValve] = useState(existing?.valveId || props.initialValveId || project0?.valveId || "");
	const [hours, setHours] = useState(existing?.hours ?? 4);
	const [hoursDraft, setHoursDraft] = useState<string | null>(null);
	const [crew, setCrew] = useState(existing?.crew && existing.crew > 0 ? existing.crew : 1);
	const [date, setDate] = useState(existing?.date ?? props.today);
	const [task, setTask] = useState(existing?.task ?? props.initialTask ?? "");
	const [note, setNote] = useState(existing?.note ?? props.initialNote ?? "");
	const [resolveOnSave, setResolveOnSave] = useState(Boolean(props.issueId));
	const [toast, setToast] = useState("");
	const [ask, setAsk] = useState(false);
	const [busy, setBusy] = useState(false);
	const [localHours, setLocalHours] = useState(0);
	const cancelRef = useRef(null);
	const trashRef = useRef(null);
	const canWrite = canWriteBook(props.editor, props.signedIn);
	useEffect(() => {
		if (!ask) return;
		cancelRef.current?.focus();
		const onKey = (ev) => {
			if (ev.key === "Escape") {
				ev.preventDefault();
				ev.stopPropagation();
				setAsk(false);
			}
		};
		document.addEventListener("keydown", onKey, true);
		return () => {
			document.removeEventListener("keydown", onKey, true);
			trashRef.current?.focus();
		};
	}, [ask]);
	useBackLayer("pop", ask && !!existing, () => setAsk(false));
	if (!doc) return null;
	const project = projects.find((item) => item.id === projectId) ?? null;
	const logged = ((project ? projectLaborStats(doc, project) : null)?.hours ?? 0) + localHours;
	const valves = activeValves(doc);
	const ready = laborPostReady({
		canWrite,
		hours,
		date,
		crew,
		category,
		hasProject: !!project
	});
	const postLabel = project ? `Post labor · ${num1(hours)} h to ${project.name}` : `Post labor · ${num1(hours)} h`;
	const who = (props.personName && props.personName !== "Sign in" ? props.personName : "Me").trim() || "Me";
	const yesterday = addDays(props.today, -1);
	const lockReason = canWrite ? "" : props.signedIn ? "View only: ask an Admin to set your role to Editor to delete hours." : "Sign in to delete hours.";
	const pickProject = (next) => {
		setProjectId(next?.id ?? "");
		if (!next) return;
		setCategory(next.category);
		if (next.varietalId) setTarget(next.varietalId);
		if (next.category === "irrigation") setValve(next.valveId ?? "");
	};
	const finishLinked = () => {
		if (!project || project.status !== "active" || !canWrite) return;
		commitProjectStatus(doc, project, "done", props.onCommit);
		props.onSaved();
	};
	const save = (again, finish = false) => {
		if (busy || !canWrite) return;
		if (!ready) {
			if (finish) finishLinked();
			return;
		}
		const chosen = projects.find((item) => item.id === projectId) ?? null;
		const varietalForEntry = target;
		const writtenCategory = chosen ? chosen.category : category;
		if (!isLaborCategory(writtenCategory)) return;
		const written = task.trim() || chosen?.name || chosen?.notes || LABOR_CATEGORY_LABEL[writtenCategory];
		const linkId = (props.issueId || existing?.issueId || "").trim().slice(0, 80);
		const replantIssue = linkId ? doc.scouts.find((item) => item.id === linkId && item.kind === "replant") : void 0;
		const issueId = writtenCategory === "plant" && linkId && (replantIssue || existing?.issueId === linkId) ? linkId : "";
		const entry = {
			id: again ? uid() : existing?.id ?? uid(),
			date,
			task: written.slice(0, 80),
			crew,
			workers: existing?.workers ?? "",
			hours,
			category: writtenCategory,
			varietalId: varietalForEntry,
			valveId: valve,
			projectId: chosen?.id ?? null,
			projectName: chosen?.name ?? null,
			note: note.trim().slice(0, 200),
			...issueId ? { issueId } : {}
		};
		setBusy(true);
		const result = props.onCommit({
			id: uid(),
			clientId: entry.id,
			fieldId: doc.id,
			type: "labor.upsert",
			baseVersion: doc.version,
			entry
		});
		setBusy(false);
		if (!result.ok) {
			setToast(result.reason || "Could not save labor.");
			return;
		}
		if (props.issueId && (resolveOnSave || writtenCategory === "plant" && replantIssue)) {
			const issue = doc.scouts.find((item) => item.id === props.issueId);
			if (issue && !issue.resolvedAt && issue.replant !== "done") resolveIssue(doc, issue, props.onCommit);
		}
		if (finish && chosen?.status === "active") {
			commitProjectStatus(doc, chosen, "done", props.onCommit);
			props.onSaved();
			return;
		}
		if (!again) {
			props.onSaved();
			return;
		}
		setLocalHours((value) => value + hours);
		setTask("");
		setNote("");
		setHours(4);
		setToast("Saved · ready for next entry");
		window.setTimeout(() => setToast(""), 1600);
	};
	const confirmDelete = () => {
		if (!existing || !canWrite) return;
		const res = props.onCommit({
			id: uid(),
			fieldId: doc.id,
			type: "labor.delete",
			entryId: existing.id,
			baseVersion: doc.version
		});
		setAsk(false);
		if (res.ok) props.onSaved();
		else setToast(res.reason || "Could not delete hours.");
	};
	const bumpHours = (delta: number) => {
		setHours((value) => {
			const next = Math.min(24, Math.max(0.25, Math.round((value + delta) * 100) / 100));
			setHoursDraft((draft) => (draft == null ? null : num1(next)));
			return next;
		});
	};
	const commitHours = (raw: string) => {
		const next = parseHoursText(raw);
		if (next != null) setHours(next);
		setHoursDraft(null);
	};
	return <><div className="scrim is-open" onClick={props.onBack} role="presentation"><div className="fv-sheet is-open fx-post-sheet fx-labor-compact" role="dialog" aria-modal="true" aria-label={existing ? "Edit labor" : "Post labor"} onClick={(event) => event.stopPropagation()}><div className="fv-sheet-handle" /><header className="fx-post-head"><h2>{existing ? "Edit labor" : "Post labor"}</h2>{project ? <span className="fx-proj-pill" style={{
								color: LABOR_CATEGORY_COLOR[project.category],
								borderColor: LABOR_CATEGORY_COLOR[project.category]
							}}>Project: {project.name}{project.targetHours ? ` · ${num1(logged)} / ${num1(project.targetHours)} h` : ` · ${num1(logged)} h`}</span> : null}{existing ? <button ref={trashRef} type="button" className="fx-post-close" aria-label="Delete labor" disabled={!canWrite} title={lockReason || "Delete labor"} aria-describedby={lockReason ? "fx-labor-lock" : void 0} onClick={() => setAsk(true)}><Trash2 size={16} /></button> : null}<button type="button" className="fx-post-close" aria-label="Close" onClick={props.onBack}><X size={18} /></button></header><div className="fv-sheet-body fx-post-body"><p className="fx-me" role="note">{who} · posting as me</p>{soon ? <div className="fx-wlabor"><WarnLine finding={soon} compact onOpen={() => warn.open(soon.key)} /></div> : null}{existing && lockReason ? <p id="fx-labor-lock" className="fx-k" role="note">{lockReason}</p> : null}<ScopeRow label="Project"><span className="fx-k">Project</span><ScopeChip label="None" pressed={!projectId} onClick={() => {
										if (canWrite) pickProject(null);
									}} />{projects.map((item) => <ScopeChip key={item.id} label={item.status === "done" ? `✓ ${item.name}` : item.status === "draft" ? `Draft · ${item.name}` : item.name} pressed={projectId === item.id} onClick={() => {
										if (canWrite) pickProject(item);
									}} />)}</ScopeRow>{props.issueId ? <label className="fx-check"><input type="checkbox" checked={resolveOnSave} disabled={!canWrite} onChange={(event) => setResolveOnSave(event.target.checked)} />✓ Mark problem resolved when saved</label> : null}<SpecificVarietalField doc={doc} varietalId={target} onVarietalId={setTarget} />{category === "irrigation" ? <p className="fx-k">Valve</p> : null}{category === "irrigation" ? (<ScopeRow label="Valve worked"><ScopeChip label="Whole field" pressed={!valve} onClick={() => {
									if (canWrite) setValve("");
								}} />{valves.map((item) => <ScopeChip key={item.id} label={item.name} pressed={valve === item.id} onClick={() => {
									if (canWrite) setValve(item.id);
								}} />)}</ScopeRow>) : null}{project ? <p className="fx-k">Category <em className="fx-catpill" style={{
									color: LABOR_CATEGORY_COLOR[project.category],
									borderColor: LABOR_CATEGORY_COLOR[project.category]
								}}>{LABOR_CATEGORY_LABEL[project.category]}</em></p> : <CategoryGrid value={category} disabled={!canWrite} label="Category" onChange={setCategory} />}<div className="fx-post-split"><label><span className="fx-k">Hours</span><span className="fx-stepper"><button type="button" aria-label="Less hours" disabled={!canWrite} onClick={() => bumpHours(-0.5)}>−</button><input inputMode="decimal" aria-label="Hours" disabled={!canWrite} value={hoursDraft ?? `${num1(hours)} h`} onFocus={() => setHoursDraft(num1(hours))} onBlur={(event) => commitHours(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); commitHours(event.currentTarget.value); } }} onChange={(event) => setHoursDraft(event.target.value)} /><button type="button" aria-label="More hours" disabled={!canWrite} onClick={() => bumpHours(0.5)}>+</button></span></label><label><span className="fx-k">Crew</span><span className="fx-stepper"><button type="button" aria-label="Fewer crew" disabled={!canWrite} onClick={() => setCrew((value) => Math.max(1, value - 1))}>−</button><input inputMode="numeric" aria-label="Crew" disabled={!canWrite} value={String(crew)} onChange={(event) => {
											const next = Number(event.target.value);
											if (Number.isInteger(next)) setCrew(Math.min(200, Math.max(1, next)));
										}} /><button type="button" aria-label="More crew" disabled={!canWrite} onClick={() => setCrew((value) => Math.min(200, value + 1))}>+</button></span></label></div><div className="fx-pills" role="group" aria-label="Hour presets">{HOUR_PRESETS.map((value) => <button key={value} type="button" aria-pressed={hours === value} disabled={!canWrite} onClick={() => { setHours(value); setHoursDraft(null); }}>{num1(value)}h</button>)}</div><div className="fx-post-split"><label><span className="fx-k">Date</span><input type="date" aria-label="Date" disabled={!canWrite} value={date} onChange={(event) => event.target.value && setDate(event.target.value)} /></label><div className="fx-pills fx-date-pills"><button type="button" aria-pressed={date === props.today} disabled={!canWrite} onClick={() => setDate(props.today)}>Today</button><button type="button" aria-pressed={date === yesterday} disabled={!canWrite} onClick={() => setDate(yesterday)}>Yesterday</button></div></div><div className="fx-post-split"><label className="fx-field"><span className="fx-k">Task description</span><input aria-label="Task description" maxLength={80} disabled={!canWrite} value={task} placeholder={project ? `e.g. ${project.notes || project.name}` : "e.g. Bird netting · R13–R24"} onChange={(event) => setTask(event.target.value)} /></label><label className="fx-field"><span className="fx-k">Note (optional)</span><input aria-label="Note" maxLength={200} disabled={!canWrite} value={note} placeholder="e.g. Crew of 2 · west side" onChange={(event) => setNote(event.target.value)} /></label></div>{props.boxCells && props.boxCells.length > 0 ? <button type="button" className="fx-link" onClick={() => {
								const cells = props.boxCells.flatMap((key) => {
									const [r, v] = key.split(":").map(Number);
									return Number.isInteger(r) && Number.isInteger(v) ? [{
										r,
										v
									}] : [];
								});
								if (cells.length === 0) return;
								const rMin = Math.min(...cells.map((c) => c.r));
								const rMax = Math.max(...cells.map((c) => c.r));
								const vMin = Math.min(...cells.map((c) => c.v));
								const vMax = Math.max(...cells.map((c) => c.v));
								const label = cells.length === 1 ? `Row ${rMin} · Vine ${vMin}` : `Row ${rMin}–${rMax} · Vine ${vMin}–${vMax}`;
								setNote((value) => value.includes(label) ? value : `${value}${value ? " · " : ""}${label}`.slice(0, 200));
							}}>Pin boxed vines ({props.boxCells.length})</button> : null}{toast ? <p className="fx-toast" role="status">{toast}</p> : null}</div><footer className="fx-post-foot"><button type="button" className="fx-btn-ghost" disabled={!ready || busy} onClick={() => save(true)}>Save & +1</button>{project && project.status === "active" ? <button type="button" className="fx-proj-finish" disabled={!canWrite || busy} onClick={() => save(false, true)}>✓ Finish project (→ Data)</button> : null}<button type="button" className="fx-btn-gold" disabled={!ready || busy} onClick={() => save(false)}>{existing ? "Save labor" : postLabel}</button></footer></div></div>{ask && existing ? createPortal(<div className="scrim is-open" role="presentation" onClick={(ev) => {
			ev.stopPropagation();
			setAsk(false);
		}}><div className="dialog" role="alertdialog" aria-modal="true" aria-label="Delete this entry?" onClick={(ev) => ev.stopPropagation()}><h2>Delete this entry?</h2><div className="dialog-foot"><button ref={cancelRef} type="button" className="btn btn-ghost btn-lg" onClick={() => setAsk(false)}>Cancel</button><button type="button" className="btn btn-destructive btn-lg" disabled={!canWrite} onClick={confirmDelete}>Delete</button></div></div></div>, document.body) : null}</>;
}
export function ProjectFormSheet(props) {
	useBackLayer("sheet", props.sheetOpen !== false, props.onClose);
	const existing = (props.doc.projects ?? []).find((item) => item.id === props.projectId && !item.deletedAt);
	const titleInputRef = useRef(null);
	const [name, setName] = useState(existing?.name ?? "");
	const [category, setCategory] = useState(existing?.category ?? "canopy");
	const [varietalId, setVarietalId] = useState(existing?.varietalId ?? "");
	const [valveId, setValveId] = useState(existing?.valveId ?? "");
	const [targetHours, setTargetHours] = useState(existing?.targetHours ? String(existing.targetHours) : "");
	const [startDate, setStartDate] = useState(existing?.startDate ?? "");
	const [dueDate, setDueDate] = useState(existing?.dueDate ?? "");
	const [peopleText, setPeopleText] = useState((existing?.people ?? []).join(", "));
	const [notes, setNotes] = useState(existing?.notes ?? "");
	const [errorMsg, setErrorMsg] = useState(null);
	const canWrite = canWriteBook(props.editor, props.signedIn);
	const valves = activeValves(props.doc);
	const save = (status) => {
		const finalTitle = name.trim();
		if (!finalTitle) {
			setErrorMsg("Please enter a project title at the top (or tap a preset like Nets or Pruning).");
			titleInputRef.current?.focus();
			titleInputRef.current?.scrollIntoView({ block: "center" });
			return;
		}
		const finalVarietalId = varietalId || null;
		const hours = targetHours.trim() ? Number(targetHours) : null;
		const now = (new Date()).toISOString();
		const people = peopleText.split(",").map((item) => item.trim()).filter(Boolean).slice(0, 12);
		const project = {
			id: existing?.id ?? uid(),
			name: finalTitle.slice(0, 80),
			category,
			targetHours: hours != null && Number.isFinite(hours) && hours > 0 ? Math.round(hours * 100) / 100 : null,
			varietalId: finalVarietalId,
			valveId: category === "irrigation" && valveId ? valveId : null,
			notes: notes.trim().slice(0, 120),
			status,
			completedAt: null,
			createdAt: existing?.createdAt ?? now,
			updatedAt: now,
			deletedAt: null,
			startDate: startDate || null,
			dueDate: dueDate || null,
			people
		};
		const result = props.onCommit({
			id: uid(),
			fieldId: props.doc.id,
			type: "project.upsert",
			baseVersion: props.doc.version,
			at: now,
			project
		});
		if (result.ok) (props.onSaved ?? props.onClose)();
		else setErrorMsg(result.reason ?? "Could not post project.");
	};
	const archive = () => {
		if (!existing || !canWrite) return;
		if (props.onCommit({
			id: uid(),
			fieldId: props.doc.id,
			type: "project.delete",
			baseVersion: props.doc.version,
			projectId: existing.id
		}).ok) (props.onSaved ?? props.onClose)();
	};
	return <div className="scrim is-open" onClick={props.onClose} role="presentation"><div className="fv-sheet is-open fx-post-sheet" role="dialog" aria-modal="true" aria-label={existing ? "Edit project" : "Post project"} onClick={(event) => event.stopPropagation()}><div className="fv-sheet-handle" /><header className="fx-post-head"><h2>{existing ? "Edit project" : "Post project"}</h2><button type="button" className="fx-post-close" aria-label="Close" onClick={props.onClose}><X size={18} /></button></header><div className="fv-sheet-body fx-post-body"><label className="fx-field"><span className="fx-k">Project title</span><input ref={titleInputRef} type="text" aria-label="Project title" maxLength={80} value={name} placeholder="Enter project title (e.g. Nets, Pruning, Suckering…)" onChange={(event) => {
									setName(event.target.value);
									if (errorMsg) setErrorMsg(null);
								}} /></label><div className="fx-pills" role="group" aria-label="Project title presets">{TITLE_CHIPS.map((chip) => <button key={chip} type="button" aria-pressed={name === chip} onClick={() => {
									setName(chip);
									setErrorMsg(null);
								}}>{chip}</button>)}</div><CategoryGrid value={category} label="Category" onChange={setCategory} /><SpecificVarietalField doc={props.doc} varietalId={varietalId} onVarietalId={setVarietalId} /><label className="fx-field"><span className="fx-k">Target hours (optional)</span><input aria-label="Target hours" inputMode="decimal" value={targetHours} placeholder="16" onChange={(event) => setTargetHours(event.target.value)} /></label><div className="fx-pills" role="group" aria-label="Target hour presets">{TARGET_PRESETS.map((value) => <button key={value} type="button" aria-pressed={Number(targetHours) === value} onClick={() => setTargetHours(String(value))}>{value}h</button>)}</div><div className="fx-post-split"><label className="fx-field"><span className="fx-k">Start</span><input type="date" aria-label="Start" value={startDate} onChange={(event) => setStartDate(event.target.value)} /></label><label className="fx-field"><span className="fx-k">Due</span><input type="date" aria-label="Due" value={dueDate} onChange={(event) => setDueDate(event.target.value)} /></label></div><label className="fx-field"><span className="fx-k">People</span><input aria-label="Assigned people" value={peopleText} placeholder="Names, separated by commas" onChange={(event) => setPeopleText(event.target.value)} /></label>{category === "irrigation" ? <><p className="fx-k">Irrigation valve</p><div className="fx-pills"><button type="button" aria-pressed={!valveId} onClick={() => setValveId("")}>None</button>{valves.map((item) => <button key={item.id} type="button" aria-pressed={valveId === item.id} onClick={() => setValveId(item.id)}>{item.name}</button>)}</div></> : null}<label className="fx-field"><span className="fx-k">Scope / notes</span><input aria-label="Notes" maxLength={120} value={notes} placeholder="Bird netting R1–R24" onChange={(event) => setNotes(event.target.value)} /></label>{existing ? <button type="button" className="fx-link" disabled={!canWrite} onClick={archive}>Archive</button> : null}{errorMsg ? <p className="fx-text-danger" role="alert">{errorMsg}</p> : null}</div><footer className="fx-post-foot">{existing?.status === "done" ? <button type="button" className="fx-btn-gold" disabled={!canWrite} onClick={() => save("active")}>Reactivate</button> : <><button type="button" className="fx-btn-ghost" disabled={!canWrite} onClick={() => save("draft")}>Save draft</button><button type="button" className="fx-btn-gold" disabled={!canWrite} onClick={() => save("active")}>Activate</button></>}</footer></div></div>;
}
function shrinkIssuePhoto(file) {
	return new Promise((resolve, reject) => {
		const reader = new FileReader();
		reader.onerror = () => reject(new Error("That photo could not be read."));
		reader.onload = () => {
			const image = new Image();
			image.onerror = () => reject(new Error("That photo could not be read."));
			image.onload = () => {
				const scale = Math.min(1, 800 / Math.max(image.width, image.height));
				const canvas = document.createElement("canvas");
				canvas.width = Math.max(1, Math.round(image.width * scale));
				canvas.height = Math.max(1, Math.round(image.height * scale));
				const ctx = canvas.getContext("2d");
				if (!ctx) {
					reject(new Error("This phone could not shrink the photo."));
					return;
				}
				ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
				const data = canvas.toDataURL("image/jpeg", .6);
				if (!data.startsWith("data:image/jpeg") || data.length > 18e4) reject(new Error("That photo is still too large."));
				else resolve(data);
			};
			image.src = String(reader.result);
		};
		reader.readAsDataURL(file);
	});
}
export function NewIssueSheet(props) {
	useBackLayer("sheet", props.sheetOpen !== false, props.onClose);
	const canWrite = canWriteBook(props.editor, props.signedIn);
	const [title, setTitle] = useState(ISSUE_CHIPS[0]);
	const [note, setNote] = useState(props.initialNote ?? "");
	const [noteTag, setNoteTag] = useState("");
	const [date, setDate] = useState(props.today);
	const [photo, setPhoto] = useState("");
	const [pin, setPin] = useState(null);
	const [err, setErr] = useState("");
	const fromVine = props.row != null && props.vine != null;
	const vinePlace = fromVine ? props.place || `Row ${props.row} · Vine ${props.vine}` : "";
	const pinLabel = pin?.label || "";
	const save = () => {
		const cleanTitle = title.trim();
		if (!cleanTitle) {
			setErr("Pick an issue type.");
			return;
		}
		const row = pin?.row ?? props.row;
		const vine = pin?.vine ?? props.vine;
		const varietalId = pin?.varietalId || props.initialVarietalId || "";
		const valveId = pin?.valveId || props.initialValveId || "";
		const cells = pin?.cells ?? props.cells ?? (row && vine ? [{
			r: row,
			v: vine
		}] : []);
		const replant = cleanTitle === "Replant";
		const log = {
			id: uid(),
			kind: replant ? "replant" : "watch",
			date,
			scope: cells.length ? "vines" : valveId ? "valve" : varietalId ? "varietal" : "field",
			varietalId,
			valveId,
			cells,
			note: note.trim().slice(0, 500),
			photos: photo ? [photo] : [],
			pest: "",
			pestOther: cleanTitle.slice(0, 80),
			severityMode: "",
			incidencePct: null,
			severityPct: null,
			scale: null,
			replant: replant ? "needed" : "",
			title: cleanTitle.slice(0, 100),
			category: replant ? "plant" : valveId || /emitter|leak|mainline/i.test(cleanTitle) ? "irrigation" : "field",
			rowNum: row ?? null,
			vineNum: vine ?? null,
			resolvedAt: null,
			resolvedNote: null,
			projectId: null
		};
		const res = props.onCommit({
			id: uid(),
			fieldId: props.doc.id,
			type: "scout.upsert",
			baseVersion: props.doc.version,
			log
		});
		if (!res.ok) {
			setErr(res.reason ?? "Could not save issue.");
			return;
		}
		props.onSaved?.();
		props.onClose();
	};
	return <div className="scrim is-open" onClick={props.onClose} role="presentation"><div className="fv-sheet is-open fx-post-sheet" role="dialog" aria-modal="true" aria-label="Post issue" onClick={(event) => event.stopPropagation()}><div className="fv-sheet-handle" /><header className="fx-post-head"><h2>Post issue</h2><button type="button" className="fx-post-close" aria-label="Close" onClick={props.onClose}><X size={18} /></button></header><div className="fv-sheet-body fx-post-body">{vinePlace ? <p className="vn-loc"><MapPin size={16} /> {vinePlace}</p> : null}<p className="hb-k">Type</p><ScopeRow label="Type">{ISSUE_CHIPS.map((chip) => <ScopeChip key={chip} label={chip} color="#d7d0c0" pressed={title === chip} onClick={() => {
									if (canWrite) {
										setTitle(chip);
										setErr("");
									}
								}} />)}</ScopeRow><p className="hb-k">Note</p>{fromVine ? <ScopeRow label="Note">{NOTE_PRESETS.map((chip) => <ScopeChip key={chip} label={chip} pressed={noteTag === chip} onClick={() => {
									if (!canWrite) return;
									setNoteTag(chip);
									setNote((prev) => prev.trim() ? prev : chip);
								}} />)}</ScopeRow> : null}<textarea className="vn-note" aria-label="Note" maxLength={500} rows={3} disabled={!canWrite} value={note} placeholder={fromVine ? "" : "What the crew needs..."} onChange={(event) => setNote(event.target.value)} /><label className="vn-row"><b>Add photo</b><span>{photo ? "Added" : "Optional"}</span><ChevronRight size={16} /><input type="file" accept="image/*" hidden disabled={!canWrite} onChange={(event) => {
										const file = event.target.files?.[0];
										event.target.value = "";
										if (!file) return;
										shrinkIssuePhoto(file).then(setPhoto).catch((error) => setErr(error.message));
									}} /></label>{!fromVine && props.onPickOnMap ? <button type="button" className="vn-row" onClick={() => props.onPickOnMap?.((next) => {
								setPin(next);
								setErr("");
							})}><b>Pin on map</b><span className={pinLabel ? "is-gold" : ""}>{pinLabel || "Vine or zone"}</span><ChevronRight size={16} /></button> : null}{props.doc.property === "Sample data" ? <p className="hb-sample">Sample data · example only</p> : null}{err ? <p className="fx-text-danger">{err}</p> : null}</div><footer className="fx-post-foot"><button type="button" className="fx-btn-text" onClick={props.onClose}>Cancel</button><button type="button" className="fx-btn-gold" onClick={save}>Post issue</button></footer></div></div>;
}
export function UploadLaborSheet(props) {
	useBackLayer("sheet", props.sheetOpen !== false, props.onClose);
	const canWrite = canWriteBook(props.editor, props.signedIn);
	const [fileName, setFileName] = useState("");
	const [fileSize, setFileSize] = useState("");
	const [parsed, setParsed] = useState(null);
	const [error, setError] = useState("");
	const ready = useMemo(() => (parsed?.rows ?? []).filter((row) => row.ok && !row.duplicate && row.entry), [parsed]);
	const errors = (parsed?.rows ?? []).filter((row) => !row.ok).length;
	const dups = (parsed?.rows ?? []).filter((row) => row.duplicate).length;
	const totalHours = ready.reduce((sum, row) => sum + (row.entry?.hours ?? 0), 0);
	const load = async (file) => {
		if (!file) return;
		setError("");
		setFileName(file.name);
		setFileSize(file.size < 1024 ? `${file.size} B` : `${Math.round(file.size / 1024)} KB`);
		try {
			setParsed(await parseLaborFile(file, props.doc));
		} catch (err) {
			setParsed(null);
			setError(err instanceof Error ? err.message : "That file could not be read.");
		}
	};
	const download = () => {
		const blob = new Blob([laborTemplateCsv(props.doc.name)], { type: "text/csv" });
		const url = URL.createObjectURL(blob);
		const link = document.createElement("a");
		link.href = url;
		link.download = `${props.doc.name.toLowerCase().replace(/\s+/g, "-")}-labor-template.csv`;
		link.click();
		URL.revokeObjectURL(url);
	};
	const commit = () => {
		if (!canWrite) return;
		const entries = ready.flatMap((row) => row.entry ? [row.entry] : []);
		if (!entries.length) return;
		const names = new Map();
		for (const entry of entries) {
			const named = (entry.projectName ?? "").trim();
			if (named) names.set(named.toLowerCase(), entry);
		}
		const known = new Set(allProjects(props.doc).map((item) => item.name.trim().toLowerCase()));
		const projects = [];
		for (const [key, entry] of names) {
			if (known.has(key)) continue;
			projects.push({
				id: uid(),
				name: (entry.projectName ?? "").trim(),
				category: entry.category ?? "field",
				targetHours: null,
				varietalId: entry.varietalId || null,
				valveId: entry.category === "irrigation" ? entry.valveId || null : null,
				notes: "",
				status: "active",
				completedAt: null,
				createdAt: (new Date()).toISOString(),
				updatedAt: (new Date()).toISOString(),
				deletedAt: null
			});
		}
		if (props.onCommit({
			id: uid(),
			fieldId: props.doc.id,
			type: "labor.bulkAdd",
			baseVersion: props.doc.version,
			entries,
			projects
		}).ok) props.onClose();
	};
	const chips = parsed ? [
		["Date", parsed.mapped.date],
		["Project / Task", parsed.mapped.project || parsed.mapped.task],
		["Category", parsed.mapped.category],
		["Hours", parsed.mapped.hours],
		["Target", parsed.mapped.target]
	] : [];
	return <div className="scrim is-open" onClick={props.onClose} role="presentation"><div className="fv-sheet is-open fx-upload-sheet" role="dialog" aria-modal="true" aria-label="Upload labor" onClick={(event) => event.stopPropagation()}><div className="fv-sheet-handle" /><header className="fx-post-head"><h2>Upload labor</h2><small>CSV or Excel (.xlsx) · auto-matched to {props.doc.name}</small><button type="button" className="fx-post-close" aria-label="Close" onClick={props.onClose}><X size={18} /></button></header><div className="fv-sheet-body fx-post-body"><div className="fx-drop" onDragOver={(event) => event.preventDefault()} onDrop={(event) => {
								event.preventDefault();
								load(event.dataTransfer.files[0]);
							}}><div><b>{fileName ? fileName : "Select or drop a .csv / .tsv / .xlsx file"}</b><small>{parsed ? `${fileSize} · ${parsed.rows.length} rows detected · UTF-8` : "Choose a labor sheet"}</small></div><label className="fx-btn-ghost">{fileName ? "Change file" : "Choose file"}<input type="file" accept=".csv,.tsv,.xlsx,text/csv,text/tab-separated-values,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={(event) => void load(event.target.files?.[0])} /></label><button type="button" className="fx-btn-ghost" onClick={download}>Template .csv</button></div>{error ? <p className="fx-text-danger">{error}</p> : null}{parsed ? <><p className="fx-k">Column mapping <b className="is-ok">Auto-matched {parsed.matched}/{parsed.expected}</b></p><div className="fx-map-chips">{chips.map(([label, on]) => <span key={label}>{on ? "✓" : "–"} {label}</span>)}</div><p className="fx-k">Preview · {parsed.rows.length} rows · {num1(totalHours)} h</p><div className="fx-preview"><div className="fx-preview-head"><span>Date</span><span>Task / project</span><span>Category</span><span>Hrs</span><span>Target</span></div>{parsed.rows.map((row) => <div key={row.line} className={row.ok && !row.duplicate ? "" : "is-bad"}><span>{row.dateLabel}</span><span><b>{row.task}</b>{row.projectName ? <small>Project: {row.projectName}</small> : null}</span><span>{row.category ? <em style={{ color: LABOR_CATEGORY_COLOR[row.category] }}>{LABOR_CATEGORY_LABEL[row.category]}</em> : row.error}</span><span>{row.hours == null ? "–" : num1(row.hours)}</span><span>{row.targetLabel}</span></div>)}</div><p className="fx-valid">✓ {ready.length} of {parsed.rows.length} rows ready · {errors} errors · {dups} duplicates</p></> : null}</div><footer className="fx-post-foot"><button type="button" className="fx-btn-ghost" onClick={props.onClose}>Cancel</button><button type="button" className="fx-btn-gold" disabled={!canWrite || ready.length === 0} onClick={commit}><Upload size={16} /> Import {ready.length} entries ({num1(totalHours)} h)</button></footer></div></div>;
}
export function DraftProjectList(props) {
	const projects = draftProjects(props.doc);
	if (projects.length === 0) return null;
	return <div className="fx-done-list">{projects.map((project) => <article key={project.id} className="fx-done-card"><div className="fx-done-copy"><b>{project.name}</b><small>{LABOR_CATEGORY_LABEL[project.category]}</small></div><button type="button" className="fx-done-reopen-btn" onClick={() => props.onActivate(project)}>Activate</button><button type="button" className="fx-done-edit-btn" onClick={() => props.onEdit?.(project.id)}>Edit</button></article>)}</div>;
}
export function ProjectDetailSheet(props) {
	useBackLayer("sheet", props.sheetOpen !== false, props.onClose);
	const project = (props.doc.projects ?? []).find((item) => item.id === props.projectId && !item.deletedAt);
	if (!project) return null;
	const stats = projectLaborStats(props.doc, project);
	const byPerson = new Map();
	for (const entry of stats.entries) {
		const who = entry.savedBy?.trim() || "Me";
		byPerson.set(who, (byPerson.get(who) ?? 0) + entry.hours);
	}
	return <div className="scrim is-open" onClick={props.onClose} role="presentation"><div className="fv-sheet is-open fx-post-sheet" role="dialog" aria-modal="true" aria-label={project.name} onClick={(event) => event.stopPropagation()}><div className="fv-sheet-handle" /><header className="fx-post-head"><h2>{project.name}</h2><button type="button" className="fx-post-close" aria-label="Close" onClick={props.onClose}><X size={18} /></button></header><div className="fv-sheet-body fx-post-body">{project.status === "done" ? <p className="fx-me">Finished</p> : null}{project.status === "draft" ? <p className="fx-k">Draft</p> : null}<p className="fx-live"><b>{num1(stats.hours)}</b>{project.targetHours ? ` / ${num1(project.targetHours)} h` : " h"}</p><p className="fx-k">{LABOR_CATEGORY_LABEL[project.category]}{(project.people ?? []).length ? ` · ${(project.people ?? []).join(", ")}` : ""}</p>{[...byPerson.entries()].map(([name, hours]) => <p key={name} className="fx-line"><span>{name}</span><b>{num1(hours)} h</b></p>)}{stats.entries.length === 0 ? <p className="fx-quiet">No hours posted yet.</p> : stats.entries.slice(0, 8).map((entry) => <p key={entry.id} className="fx-line"><span>{entry.savedBy?.trim() || "Me"} · {entry.task}</span><b>{num1(entry.hours)} h</b></p>)}</div><footer className="fx-post-foot">{project.status === "active" ? <button type="button" className="fx-proj-finish" onClick={props.onFinish}>✓ Finish</button> : null}{project.status === "done" ? <button type="button" className="fx-btn-gold" onClick={props.onReactivate}>Reactivate</button> : null}{project.status === "draft" ? <button type="button" className="fx-btn-gold" onClick={props.onActivate}>Activate</button> : null}<button type="button" className="fx-btn-gold" onClick={props.onPost}>+ Post hours</button></footer></div></div>;
}
export function IssueSheet(props) {
	useBackLayer("sheet", props.sheetOpen !== false, props.onClose);
	const [note, setNote] = useState("");
	const [errorMsg, setErrorMsg] = useState("");
	const [askDelete, setAskDelete] = useState(false);
	const title = issueTitle(props.issue);
	const spot = issueSpot(props.doc, props.issue);
	const age = issueAge(props.issue.date, props.today);
	const varietal = props.issue.varietalId ? props.doc.varietals.find((item) => item.id === props.issue.varietalId) : void 0;
	const canWrite = canWriteBook(props.editor, props.signedIn);
	const photos = props.issue.photos.filter((photo) => photo.startsWith("data:image/"));
	const mapKeys = issueMapKeys(props.doc, props.issue);
	const logged = formatDay(props.issue.date);
	const resolvedWhen = props.issue.resolvedAt ? `Resolved ${localDayLabel(props.issue.resolvedAt)}` : "Resolved";
	function resolve() {
		const result = resolveIssue(props.doc, props.issue, props.onCommit, note);
		if (!result.ok) {
			setErrorMsg(result.reason ?? "Could not resolve that issue.");
			return;
		}
		props.onResolved?.();
		props.onClose();
	}
	function reopen() {
		const prev = {
			resolvedAt: props.issue.resolvedAt ?? null,
			resolvedNote: props.issue.resolvedNote ?? null,
			replant: props.issue.replant
		};
		const result = reopenProblem(props.doc, props.issue, props.onCommit);
		if (!result.ok) {
			setErrorMsg(result.reason ?? "Could not reopen that issue.");
			return;
		}
		props.onReopen?.(prev);
		props.onClose();
	}
	function remove() {
		const result = props.onCommit(withNamedUndo({
			id: uid(),
			fieldId: props.doc.id,
			type: "scout.delete",
			baseVersion: props.doc.version,
			logId: props.issue.id
		}));
		if (!result.ok) {
			setErrorMsg(result.reason ?? "Could not delete that issue.");
			return;
		}
		props.onDeleted?.(props.issue);
		props.onClose();
	}
	return <div className="scrim is-open" onClick={props.onClose} role="presentation"><div className="fv-sheet is-open fx-post-sheet" role="dialog" aria-modal="true" aria-label={title} onClick={(event) => event.stopPropagation()}><div className="fv-sheet-handle" /><header className="fx-post-head"><h2>{title}</h2><button type="button" className="fx-post-close" aria-label="Close" onClick={props.onClose}><X size={18} /></button></header><div className="fv-sheet-body fx-post-body"><p className="hb-issue-meta"><span>{spot}</span><span>· {props.readOnly ? `logged ${logged}` : age}</span>{varietal ? <em className="hb-vpill" style={{
										color: varietal.color,
										borderColor: varietal.color
									}}><i style={{ background: varietal.color }} />{varietal.name}</em> : null}</p>{props.issue.note?.trim() ? <p className="hb-issue-note"><span className="fx-k">Note</span> {props.issue.note.trim()}</p> : null}{photos.map((photo) => <img key={photo.slice(0, 48)} className="hb-issue-photo" src={photo} alt="" />)}{props.readOnly ? <><p>{resolvedWhen}</p>{props.issue.resolvedNote?.trim() ? <p>{props.issue.resolvedNote.trim()}</p> : null}</> : null}{props.onShowOnMap && (!props.readOnly || mapKeys.length > 0) ? <button type="button" className="fx-link" onClick={() => props.onShowOnMap?.(mapKeys)}>Show on map</button> : null}{props.readOnly ? null : <label className="fx-field"><span className="fx-k">What was done</span><input aria-label="What was done" maxLength={200} value={note} placeholder="What was done" onChange={(event) => setNote(event.target.value)} /></label>}{errorMsg ? <p className="fx-text-danger" role="alert">{errorMsg}</p> : null}</div><footer className="fx-post-foot">{props.readOnly && canWrite ? <button type="button" className="fx-btn-gold" onClick={reopen}>Reopen</button> : null}{props.readOnly ? null : <button type="button" className="fx-btn-gold" disabled={!canWrite} onClick={resolve}>Resolve</button>}{canWrite ? askDelete ? <span className="fx-line"><span>Delete this issue?</span><button type="button" className="fx-btn-ghost" onClick={() => setAskDelete(false)}>Cancel</button><button type="button" className="fx-btn-ghost" onClick={remove}>Delete</button></span> : <button type="button" className="fx-btn-ghost" onClick={() => setAskDelete(true)}>Delete</button> : null}<button type="button" className="fx-btn-ghost" onClick={props.onClose}>Close</button></footer></div></div>;
}
function BoardProjectCard(props) {
	const track = useRef(null);
	const drag = useRef(null);
	const moved = useRef(false);
	const [shift, setShift] = useState(0);
	const [dragging, setDragging] = useState(false);
	const stats = projectLaborStats(props.doc, props.project);
	const color = LABOR_CATEGORY_COLOR[props.project.category];
	const Icon = CAT_ICON[props.project.category];
	const target = projectTarget(props.doc, props.project);
	const hours = num1(stats.hours);
	function onDown(event) {
		if (event.target.closest("button")) return;
		drag.current = {
			id: event.pointerId,
			x: event.clientX,
			y: event.clientY,
			lock: null,
			last: shift
		};
	}
	function onMove(event) {
		const current = drag.current;
		if (!current || current.id !== event.pointerId) return;
		const dx = event.clientX - current.x;
		const dy = event.clientY - current.y;
		if (!current.lock) {
			if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
			current.lock = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
			if (current.lock === "y") {
				moved.current = true;
				drag.current = null;
				return;
			}
			track.current?.setPointerCapture(event.pointerId);
			setDragging(true);
		}
		if (current.lock !== "x") return;
		const width = track.current?.clientWidth ?? 320;
		const next = Math.max(-width, Math.min(0, dx));
		current.last = next;
		moved.current = true;
		setShift(next);
	}
	function onUp(event) {
		const current = drag.current;
		if (!current || current.id !== event.pointerId) return;
		drag.current = null;
		setDragging(false);
		if (current.lock !== "x") return;
		const width = track.current?.clientWidth ?? 320;
		if (-current.last > width / 2) props.onDiscard?.();
		setShift(0);
	}
	return <div className={props.menuOpen ? "hb-swipe is-menu" : "hb-swipe"} ref={track} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}><button type="button" className="hb-swipe-discard" style={{ visibility: shift < 0 ? "visible" : "hidden" }} onClick={(event) => {
				event.stopPropagation();
				props.onDiscard?.();
			}}><Trash2 size={16} aria-hidden="true" />Discard</button><article className={dragging ? "fx-proj-card hb-card is-drag" : "fx-proj-card hb-card"} style={{
				borderLeftColor: color,
				transform: `translateX(${shift}px)`
			}} onClick={() => {
				if (moved.current) {
					moved.current = false;
					return;
				}
				props.onPost();
			}}><span className="fx-proj-top"><b>{props.project.name}</b><button type="button" className="hb-more" aria-label="Project options" aria-expanded={props.menuOpen} onClick={(event) => {
							event.stopPropagation();
							props.onMenu();
						}}>•••</button></span><span className="fx-proj-meta"><em className="fx-catpill" style={{
							color,
							borderColor: color
						}}><Icon size={12} /> {LABOR_CATEGORY_LABEL[props.project.category]}</em><small>{stats.entryCount} {stats.entryCount === 1 ? "entry" : "entries"} · {target}</small></span><span className="hb-hours"><span className="fx-proj-bar"><i style={{
								width: `${stats.progressPct}%`,
								background: color
							}} /></span><strong>{hours}{props.project.targetHours ? <em> / {num1(props.project.targetHours)} h</em> : <em> h</em>}</strong><button type="button" className="hb-post" onClick={(event) => {
								event.stopPropagation();
								props.onPost();
							}}>+ Post hours</button></span>{props.menuOpen ? <div className="hb-menu" role="menu"><button type="button" role="menuitem" onClick={(event) => {
								event.stopPropagation();
								props.onFinish?.();
							}}><Check size={16} aria-hidden="true" /> Finish</button><button type="button" role="menuitem" onClick={(event) => {
								event.stopPropagation();
								props.onEdit?.();
							}}><Pencil size={16} aria-hidden="true" /> Edit</button><button type="button" role="menuitem" className="is-discard" onClick={(event) => {
								event.stopPropagation();
								props.onDiscard?.();
							}}><Trash2 size={16} aria-hidden="true" /> Discard</button></div> : null}</article></div>;
}
export function ProjectList(props) {
	const projects = activeProjects(props.doc);
	const [menuId, setMenuId] = useState(null);
	useBackLayer("pop", Boolean(props.board && menuId), () => setMenuId(null));
	useEffect(() => {
		if (!menuId) return;
		const close = (event) => {
			const node = event.target instanceof Element ? event.target : null;
			if (node?.closest(".hb-menu, .hb-more")) return;
			setMenuId(null);
			if (node?.closest(".hb-card") && !node.closest("button")) node.closest(".hb-card")?.addEventListener("click", (click) => click.stopPropagation(), {
				capture: true,
				once: true
			});
		};
		document.addEventListener("pointerdown", close);
		return () => document.removeEventListener("pointerdown", close);
	}, [menuId]);
	if (projects.length === 0 && !props.before && !props.after) return <p className="fx-proj-empty">tap +</p>;
	return <div className={props.board ? "fx-proj-grid is-board" : "fx-proj-grid"}>{props.before}{projects.length === 0 ? <p className="fx-proj-empty">tap +</p> : null}{projects.map((project) => {
				if (props.board) return <BoardProjectCard key={project.id} doc={props.doc} project={project} menuOpen={menuId === project.id} onMenu={() => setMenuId((current) => current === project.id ? null : project.id)} onPost={() => {
						setMenuId(null);
						props.onPost(project.id);
					}} onEdit={() => {
						setMenuId(null);
						props.onEdit?.(project.id);
					}} onFinish={() => {
						setMenuId(null);
						props.onFinish?.(project);
					}} onDiscard={() => {
						setMenuId(null);
						props.onDiscard?.(project);
					}} />;
				const stats = projectLaborStats(props.doc, project);
				const color = LABOR_CATEGORY_COLOR[project.category];
				const Icon = CAT_ICON[project.category];
				const target = projectTarget(props.doc, project);
				return <article key={project.id} className="fx-proj-card" style={{ borderLeftColor: color }} onClick={() => props.onOpen ? props.onOpen(project.id) : props.onPost(project.id)}><span className="fx-proj-top"><b>{project.name}</b><strong>{project.targetHours ? <><i>{num1(stats.hours)}</i> / {num1(project.targetHours)} h</> : <><i>{num1(stats.hours)}</i> h</>}</strong></span><span className="fx-proj-bar"><i style={{
								width: `${stats.progressPct}%`,
								background: color
							}} /></span><span className="fx-proj-meta"><em className="fx-catpill" style={{
										color,
										borderColor: color
									}}><Icon size={12} /> {LABOR_CATEGORY_LABEL[project.category]}</em>{(project.people ?? []).length > 0 ? <span className="fx-avatars" aria-hidden="true">{(project.people ?? []).slice(0, 3).map((name) => <i key={name}>{name.slice(0, 1).toUpperCase()}</i>)}</span> : null}<small>{stats.entryCount} {stats.entryCount === 1 ? "entry" : "entries"} · {target}</small></span>{project.notes && !props.board ? <small className="fx-proj-notes">{project.notes}</small> : null}<span className="fx-proj-actions">{props.allowPost === false ? null : <button type="button" className="fx-proj-post" onClick={(event) => {
										event.stopPropagation();
										props.onPost(project.id);
									}}>+ Post my hours</button>}<button type="button" className="fx-proj-finish" onClick={(event) => {
										event.stopPropagation();
										props.onFinish?.(project);
									}}>✓ Finish</button><button type="button" className="fx-proj-edit" onClick={(event) => {
										event.stopPropagation();
										props.onEdit?.(project.id);
									}}>Edit</button></span></article>;
			})}{props.after}</div>;
}
export function CompletedProjectList(props) {
	const projects = completedProjects(props.doc);
	if (projects.length === 0) return null;
	return <div className="fx-done-list">{projects.map((project) => {
			const stats = projectLaborStats(props.doc, project);
			const color = LABOR_CATEGORY_COLOR[project.category];
			const when = localDayOf(project.completedAt ?? project.updatedAt);
			return <article key={project.id} className="fx-done-card"><span className="fx-done-check" aria-hidden="true">✓</span><div className="fx-done-copy"><b>{project.name} · {num1(stats.hours)} h</b><small style={{ color }}>{LABOR_CATEGORY_LABEL[project.category]} · {projectTarget(props.doc, project)} · {stats.entryCount} {stats.entryCount === 1 ? "entry" : "entries"} · {when}</small></div>{props.allowPost === false ? null : <button type="button" className="fx-done-post-btn" onClick={() => props.onPost(project.id)}>+ Post labor</button>}<button type="button" className="fx-done-reopen-btn" onClick={() => props.onReopen(project)}>Reactivate</button><button type="button" className="fx-done-edit-btn" onClick={() => props.onEdit?.(project.id)}>Edit</button></article>;
		})}</div>;
}
//#endregion