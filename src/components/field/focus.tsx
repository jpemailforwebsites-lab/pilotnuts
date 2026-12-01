// Recovered UI module: parameters were emitted without types.
// @ts-nocheck
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { jsx, jsxs, Fragment } from "react/jsx-runtime";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Clock,
  Cloud,
  CloudRain,
  CloudSun,
  Compass,
  Download,
  Droplets,
  FlaskConical,
  Grape,
  HeartPulse,
  Leaf,
  LogOut,
  Mail,
  Plus,
  Scissors,
  Settings,
  Shield,
  Sprout,
  Sun,
  TriangleAlert,
  UserRound,
  Users,
  Wrench,
  Eye,
  Pencil,
  Bug,
  Calendar,
  Copy,
} from "lucide-react";
import { FV_SHA } from "@/lib/build-stamp";
import { activeProjects, activeValves, activeVarietals, allProjects, openIssues } from "@/lib/field/doc";
import { sprayReiEnd } from "@/lib/field/agenda";
import { fieldHistory, requestEditor } from "@/lib/field/server";
import { summarizeOp } from "@/lib/field/ops";
import { collapsePaintChunks } from "@/lib/field/paint-chunks";
import { hasBrix, PHENO_LABEL } from "@/lib/field/season";
import { BOOK_ROLES, PESTS, TIMEZONES, type BookRole, type BookSettings, type FieldDoc, type LaborCategory, type Op, type PhenoKind, type ProjectEntry, type ScoutLog } from "@/lib/field/types";
import { countCells, displayAcres, formatFixed, percentLive, tallyField } from "@/lib/field/math";
import { acresToArea, areaSuffix, formatDay, isMonthDay, timeInZone } from "@/lib/field/units";
import { localDayOf } from "@/lib/field/local-day";
import { addDays, daySpan, nextRun, vinesOnValveAndVarietal, vinesOnVarietal, weekdayUTC } from "@/lib/field/water";
import { TerraVineLogo } from "@/components/home/TerraVineLogo";
import { HomeCalendar } from "@/components/home/HomeCalendar";
import { gddReport, homeForecastView, type ResolvedDay } from "@/lib/field/weather";
import { DateField, ReminderSetup, Sheet } from "./panels";
import { WeatherPage } from "./weather-panel";
import { ThresholdsPage } from "./thresholds-page";
import { loadReminderPrefs } from "@/lib/field/notify";
import { GROK_PROVIDERS, signIn } from "@/lib/auth/client";
import { initials, peopleLine, reminderFace, roleChip, seasonStartLabel, syncFace, zoneCity } from "@/lib/field/account-menu";
import { readActiveFarmId } from "@/lib/field/account-scope";
import { clearErrors, errorLogText, errorTabLabel, errorWhen, loadErrors } from "@/components/observability/ErrorLog";
import { BackupControls } from "@/components/backup/BackupControls";
import { ensureFieldsVisible } from "@/lib/gate/pre-gate";
import { getAll } from "@/lib/offline/fieldCache";
import { WarnLine } from "./warn-sheet";
import { useBackLayer } from "./use-back";
import { MasterEntry } from "@/components/master/MasterEntry";
import { OnboardingScreen } from "./onboarding";
import { PeopleScreen, PersonScreen } from "./people-page";
import { ResetFarm } from "./reset-farm";
import { canResetFarm } from "@/lib/field/reset-farm";
import { PageTitle } from "./page-title";
import { SetupFieldCard } from "./setup-field-card";
import { HOME_TIPS, TipsButton } from "./tips-sheet";
import {
  EditFieldScreen,
  FieldScreen,
  IssueForm,
  LaborScreen,
  NewValveScreen,
  NewVarietalScreen,
  SampleKeypad,
  ValveScreen,
  VarietalScreen,
  WaterScreen,
} from "./book-pages";
import { commitProjectStatus, canWriteBook, HoursForm, IssueSheet, NewIssueSheet, ProjectFormSheet, ProjectList, reopenProblem, UploadLaborSheet, type IssuePin } from "./labor-sheet";
import { categoryHours, homeIssueWindow, hoursTotal, isBoardIssue, issueAge, issueCategory, issueSpot, issueTitle, LABOR_CATEGORY_LABEL, laborCategory, laborInSpan, projectLaborStats, restoreResolved } from "@/lib/field/labor";
import { weekHours } from "@/lib/field/labor-hours";
import { DataLanding, readDataScope } from "./data-landing";
import { DataChipHost, DataChipRow, useDataChips } from "./data-chip-scope";
import { DataBackupTap } from "./DataBackupTap";
import { DataLabSession, type DataLabRequest } from "./data-lab-session";
import type { SoilSpotHandlers } from "./soil-lab-import";
import { FinishToast } from "@/components/home/FinishToast";
import { deleteSendOps, sendStockIds } from "@/lib/field/send-delete";
import { withNamedUndo } from "@/lib/field/quiet-toast";
import { forgetSendStock, restoreSendStock, sendStockMovements } from "@/lib/stock/ledger";

type Commit = (op: Op) => { ok: boolean; reason?: string };
type RoleName = BookRole;

export type FocusHostProps = {
  tab: "home" | "data";
  doc: FieldDoc | null;
  fields: FieldDoc[];
  settings: BookSettings;
  today: string;
  zone: string;
  editor: boolean;
  admin: boolean;
  role: RoleName | null;
  userName: string;
  userEmail: string;
  signedIn: boolean;
  saveLine?: string | null;
  onOpenPending?: () => void;
  viewerLine?: string | null;
  hydrated?: boolean;
  members: { user_id: string; role: string; display_name: string; email: string }[];
  invites: { email: string; role: string; created_at?: string }[];
  requests?: { user_id: string; display_name: string; email: string; created_at: string }[];
  requestStatus?: "none" | "pending" | "approved" | "declined";
  lastActive?: Record<string, { at: string; summary: string }>;
  userId?: string;
  ownerId?: string | null;
  ops: Op[];
  trash: FieldDoc[];
  days: ResolvedDay[];
  currentF: number | null;
  station: string;
  syncLabel: string;
  onSync?: () => void;
  queued?: number;
  offline: boolean;
  waiting: boolean;
  openFieldId: string | null;
  onOpenFieldConsumed: () => void;
  onCommit: Commit;
  onActive: (id: string) => void;
  onNewField: () => void;
  onSettings: (next: BookSettings) => void;
  onRefreshPeople: () => void;
  onRestore: (id: string) => void;
  onExportJson: () => void;
  onExportCsv: () => void;
  onOpenExport?: (scopeId?: string) => void;
  onImport: () => void;
  onSignOut: () => void;
  onSignIn: () => void;
  owner?: boolean;
  rejectedCount?: number;
  onBackup?: () => unknown;
  onRestoreBackup?: (data: unknown) => void;
  onResetDone?: (ids: string[]) => void;
  onEnsureYear: (year: number) => Promise<unknown> | undefined;
  holdRoute?: boolean;
  openRoute?: FxRoute | null;
  onOpenRouteConsumed?: () => void;
  seedVarietalId?: string;
  boxCells?: string[];
  onOpenMap?: () => void;
  onPickOnMap?: (apply: (pin: IssuePin) => void) => void;
  onPickSoilSpot?: (pick: SoilSpotHandlers) => void;
  onEditArea?: (kind: "valve" | "varietal", id: string) => void;
  onShowOnMap?: (keys: string[], opts?: { showValves?: boolean; showVarietals?: boolean; flagTitle?: string; flagId?: string }) => void;
  onExportLaborCsv?: () => void;
  onExportCensusCsv?: () => void;
  onAddValve?: () => void;
  onAddVarietal?: () => void;
  soilRunId?: string | null;
  onSoilRunConsumed?: () => void;
  onTestVarietal?: (id: string) => void;
  visible?: boolean;
  shellTab?: string;
  onOpenWeather?: () => void;
  weatherAt?: string | null;
  weatherNote?: string;
  onOpenWeatherView?: (view: "year" | "gauge" | "alerts") => void;
  onOpenStock?: (productId?: string) => void;
  onOpenPlan?: (scopeId: string) => void;
  onOpenPlanLab?: (kind: "soil" | "tissue", varietalId: string) => void;
  insightUnlocked?: boolean;
  setInsightUnlocked?: (value: boolean) => void;
  onOpenWaterPlan?: () => void;
  dataView?: "list" | "n" | "tests" | "harvest" | "export" | "compare";
  compareYear?: number | null;
  onDataView?: (view: "list" | "n" | "tests" | "harvest" | "export" | "compare", year?: number) => void;
};

type Seg = "details" | "stages" | "crop" | "tests";
export type FxRoute =
  | { name: "hub" }
  | { name: "health" }
  | { name: "issue" }
  | { name: "labor" }
  | { name: "hours"; id?: string; varietalId?: string }
  | { name: "valves" }
  | { name: "valve"; id: string; from?: "data"; seg?: "Runs" }
  | { name: "varietals" }
  | { name: "varietal"; id: string; seg: Seg; from?: "data" }
  | { name: "sample"; varietalId: string; id?: string }
  | { name: "harvest"; varietalId: string; id?: string; from?: "data" }
  | { name: "stage"; varietalId: string; kind: PhenoKind }
  | { name: "fields" }
  | { name: "field"; id: string }
  | { name: "weather" }
  | { name: "thresholds"; back: "weather" | "field"; data?: boolean }
  | { name: "settings" }
  | { name: "timezone" }
  | { name: "season" }
  | { name: "reminders" }
  | { name: "backup" }
  | { name: "errorlog" }
  | { name: "people" }
  | { name: "person"; userId: string }
  | { name: "export" }
  | { name: "changes" }
  | { name: "privacy" }
  | { name: "run" }
  | { name: "note" }
  | { name: "newvar"; back?: "hub" }
  | { name: "newvalve"; back?: "hub" }
  | { name: "fieldedit"; from?: "data" };

/** Where each page's own Back/Cancel goes (mirrors the onBack props in the route switch). */
function parentRoute(route: FxRoute, fieldId: string | undefined): FxRoute {
  switch (route.name) {
    case "fieldedit": case "issue":
      return route.name === "fieldedit" && route.from === "data" ? { name: "hub" } : fieldId ? { name: "field", id: fieldId } : { name: "hub" };
    case "hours": return { name: "labor" };
    case "valve": return route.from === "data" ? { name: "hub" } : { name: "valves" };
    case "newvalve": return route.back === "hub" ? { name: "hub" } : { name: "valves" };
    case "varietal": return route.from === "data" ? { name: "hub" } : { name: "varietals" };
    case "newvar": return route.back === "hub" ? { name: "hub" } : { name: "varietals" };
    case "sample": return { name: "varietal", id: route.varietalId, seg: "crop" };
    case "harvest": return route.from === "data" ? { name: "hub" } : { name: "varietal", id: route.varietalId, seg: "crop" };
    case "stage": return { name: "varietal", id: route.varietalId, seg: "stages" };
    case "thresholds":
      return route.back === "field" ? { name: "fieldedit", from: route.data ? "data" : undefined } : { name: "weather" };
    case "timezone":
    case "season":
    case "reminders":
    case "backup":
    case "privacy":
      return { name: "settings" };
    case "errorlog":
    case "settings":
    case "people":
      return { name: "hub" };
    case "person":
      return { name: "people" };
    default: return { name: "hub" };
  }
}

var MONTHS = [
	"Jan",
	"Feb",
	"Mar",
	"Apr",
	"May",
	"Jun",
	"Jul",
	"Aug",
	"Sep",
	"Oct",
	"Nov",
	"Dec"
];
new Map(PESTS.map((item) => [item[0], item[1]]));
function uid() {
	return crypto.randomUUID();
}
function areaText(acres, settings) {
	const shown = acresToArea(acres, settings.areaUnit);
	return `${formatFixed(shown, shown >= 10 ? 1 : 2)} ${areaSuffix(settings.areaUnit)}`;
}
function fToTemp(f: number, unit?: string): number {
	return unit === "C" ? ((f - 32) * 5) / 9 : f;
}
function formatClock(hm: string): string {
	const [hStr, mStr] = (hm || "00:00").split(":");
	const h = Number(hStr) || 0;
	const m = Number(mStr) || 0;
	const period = h >= 12 ? "PM" : "AM";
	const h12 = h % 12 || 12;
	return `${h12}:${String(m).padStart(2, "0")} ${period}`;
}
function tempText(f, settings) {
	if (f == null || !Number.isFinite(f)) return "–";
	return `${Math.round(fToTemp(f, settings.tempUnit))}°`;
}
function dashTemp(f, settings) {
	if (f == null || !Number.isFinite(f)) return "—";
	return tempText(f, settings);
}
function num1(n) {
	return formatFixed(n, Number.isInteger(n) ? 0 : 1);
}
function brixText(tenths) {
	return (tenths / 10).toFixed(1);
}
function mondayWeek(anchor) {
	const dow = weekdayUTC(anchor);
	const back = dow === 0 ? 6 : dow - 1;
	const start = addDays(anchor, -back);
	return {
		start,
		end: addDays(start, 6)
	};
}
function latestSamples(doc, varietalId) {
	return doc.ripeness.filter((sample) => sample.varietalId === varietalId).filter(hasBrix).sort((a, b) => a.date < b.date ? 1 : -1);
}
function reiOpen(spray, today, nowTime) {
	if (!spray.reiHours) return null;
	const end = sprayReiEnd(spray);
	if (end.date > today || end.date === today && end.time > nowTime) return end;
	return null;
}
function WxIcon({ day, size = 18 }) {
	const chance = day.rainChancePct ?? 0;
	const wet = (day.precipIn ?? 0) >= .05 || chance >= 55;
	const damp = chance >= 30;
	const props = {
		size,
		strokeWidth: 1.75,
		"aria-hidden": true
	};
	if (wet) return jsx(CloudRain, {
		...props,
		className: "fx-rain"
	});
	if (damp) return jsx(CloudSun, { ...props });
	if (chance >= 20) return jsx(Cloud, { ...props });
	return jsx(Sun, { ...props });
}
function Page({ title, side, onBack, back, className, children, footer, chips }) {
	return jsxs("section", {
		className: className ? `fx-page ${className}` : "fx-page",
		"aria-label": title,
		children: [
			jsxs("header", {
				className: "fx-bar",
				children: [
					onBack ? jsx("button", {
						type: "button",
						className: back ? "fx-back am-back" : "fx-back",
						"aria-label": "Back",
						onClick: onBack,
						children: back || jsx(ChevronLeft, { size: 22 })
					}) : null,
					jsx("h1", { children: title }),
					side ? jsx("span", {
						className: "fx-side",
						children: side
					}) : null
				]
			}),
			jsx("div", {
				className: "fx-body",
				children: chips ? jsxs(Fragment, { children: [jsx(DataChipRow, {}), children] }) : children
			}),
			footer
		]
	});
}
function Segs({ value, options, onChange }) {
	return jsx("div", {
		className: "fx-segs",
		role: "tablist",
		children: options.map((option) => jsx("button", {
			type: "button",
			role: "tab",
			"aria-selected": value === option,
			onClick: () => onChange(option),
			children: option
		}, option))
	});
}
function Step({ label, value, onLess, onMore, text }) {
	return jsxs("div", {
		className: "fx-step",
		children: [
			jsx("span", { children: label }),
			jsx("button", {
				type: "button",
				"aria-label": `Less ${label}`,
				onClick: onLess,
				children: "–"
			}),
			jsx("b", { children: text ?? value }),
			jsx("button", {
				type: "button",
				"aria-label": `More ${label}`,
				onClick: onMore,
				children: "+"
			})
		]
	});
}
function Chips({ label, options, value, onChange }) {
	return jsxs("div", {
		className: "fx-chips",
		role: "group",
		"aria-label": label,
		children: [label ? jsx("span", {
			className: "fx-k",
			children: label
		}) : null, jsx("div", { children: options.map((option) => jsx("button", {
			type: "button",
			"aria-pressed": value === option.id,
			onClick: () => onChange(option.id),
			children: option.label
		}, option.id)) })]
	});
}
function Save({ label, disabled, onClick }) {
	return jsx("div", {
		className: "fx-foot",
		children: jsx("button", {
			type: "button",
			className: "btn btn-primary btn-lg fx-save",
			disabled,
			onClick,
			children: label
		})
	});
}
function DateRow({ label, value, onChange }) {
	return jsxs("label", {
		className: "fx-line",
		children: [
			jsx("span", { children: label }),
			jsx("input", {
				type: "date",
				"aria-label": label,
				value,
				onChange: (event) => onChange(event.target.value)
			}),
			jsx("b", { children: formatDay(value) })
		]
	});
}
export function FocusHost(props) {
	const [route, setRoute] = useState({ name: "hub" });
	const [addOpen, setAddOpen] = useState(false);
	const [menuOpen, setMenuOpen] = useState(false);
	const [dataPast, setDataPast] = useState(false);
	const [dataSeason, setDataSeason] = useState<number | null>(null);
	const [dataLab, setDataLab] = useState<DataLabRequest | null>(null);
	const prevTab = useMemo(() => ({ current: props.tab }), []);
	const { doc } = props;
	useEffect(() => {
		if (prevTab.current !== props.tab) {
			const skip = props.holdRoute;
			prevTab.current = props.tab;
			if (!skip) setRoute({ name: "hub" });
		}
	}, [
		props.tab,
		props.holdRoute,
		prevTab
	]);
	useEffect(() => {
		if (!props.openRoute) return;
		setRoute(props.openRoute);
		props.onOpenRouteConsumed?.();
	}, [props.openRoute]);
	useEffect(() => {
		if (!props.openFieldId) return;
		setRoute({
			name: "field",
			id: props.openFieldId
		});
		props.onOpenFieldConsumed();
	}, [props.openFieldId]);
	const go = (next) => {
		setAddOpen(false);
		setMenuOpen(false);
		setRoute(next);
	};
	const closeDataLab = () => {
		const current = dataLab;
		setDataLab(null);
		if (!current) return;
		go({
			name: "varietal",
			id: current.varietalId,
			seg: "tests",
			...(current.from === "data" ? { from: "data" } : {}),
		});
	};
	useBackLayer("page", props.visible !== false && route.name !== "hub", () => go(parentRoute(route, props.doc?.id)));
	useBackLayer("pop", menuOpen, () => setMenuOpen(false));
	const pageVarietal = route.name === "varietal" ? route.id : props.seedVarietalId || void 0;
	if (props.tab === "home" && route.name === "hub") return jsxs(Fragment, { children: [jsx(HomeScreen, {
		...props,
		onWeather: () => go({ name: "weather" }),
		onVarietals: () => go({ name: "varietals" }),
		onHealth: () => doc && go({
			name: "field",
			id: doc.id
		}),
		onLabor: () => go({ name: "labor" })
	}), addOpen && doc ? jsx(AddMenu, {
		doc,
		varietalId: pageVarietal,
		onClose: () => setAddOpen(false),
		onPick: (next) => go(next)
	}) : null] });
	const showDock = props.tab === "data" && route.name === "hub";
	const historyLocked = props.tab === "data" && dataPast;
	const showLaborAdd = route.name === "labor" && props.editor && !historyLocked;
	const showVarietalAdd = route.name === "varietal" && props.editor && !historyLocked;
	const menuLabel = props.signedIn && props.userName && props.userName !== "Sign in" ? props.userName : "Menu";
	const account = jsxs("div", {
		className: `fx-dock${showDock ? " is-flow" : " is-end"}`,
		children: [showDock ? jsxs("button", {
			type: "button",
			className: "fx-account",
			"aria-expanded": menuOpen,
			onClick: () => setMenuOpen((open) => !open),
			children: [
				jsx(UserRound, { size: 18 }),
				jsx("span", { children: menuLabel }),
				jsx(ChevronDown, {
					size: 16,
					className: menuOpen ? "is-up" : ""
				})
			]
		}) : null, props.editor && doc && !historyLocked ? jsx("button", {
			type: "button",
			className: "fx-plus",
			"aria-label": "Add",
			onClick: () => {
				if (!showLaborAdd) {
					setAddOpen(true);
					return;
				}
				const scope = doc ? readDataScope(doc.id) : "field";
				const varietalId = pageVarietal || (props.tab === "data" && scope !== "field" ? scope : "");
				go(varietalId ? { name: "hours", varietalId } : { name: "hours" });
			},
			children: jsx(Plus, {})
		}) : null]
	});
	const dataBody = jsx(DataBody, {
		...props,
		route,
		go,
		onOpenDataLab: (kind, varietalId, from, report) => setDataLab({ kind, varietalId, from, report }),
		footer: showDock ? account : null,
		onAdd: () => setAddOpen(true),
		historyLocked,
		dataSeason,
		onPast: (past: boolean, season: number) => { setDataPast(past); setDataSeason(season); }
	});
	return jsxs(Fragment, { children: [
		props.tab === "data" && doc ? jsx(DataChipHost, { doc, route, go, children: dataBody }) : dataBody,
		showLaborAdd || showVarietalAdd ? account : null,
		menuOpen ? jsxs(Fragment, { children: [jsx("button", {
			type: "button",
			className: "fx-scrim am-scrim",
			"aria-label": "Close menu",
			onClick: () => setMenuOpen(false)
		}), jsx(AccountMenu, {
			...props,
			farms: props.farms || [],
			activeFarmId: readActiveFarmId(props.userId || ""),
			onSwitchFarm: props.onSwitchFarm,
			onNewFarm: props.onNewFarm,
			onGo: go,
			onPending: () => {
				setMenuOpen(false);
				props.onOpenPending?.();
			}
		})] }) : null,
		addOpen && doc ? jsx(AddMenu, {
			doc,
			varietalId: pageVarietal,
			onClose: () => setAddOpen(false),
			onPick: (next) => go(next)
		}) : null,
		dataLab && doc ? jsx(DataLabSession, {
			doc,
			today: props.today,
			request: dataLab,
			onClose: closeDataLab,
			onOpenPlan: props.onOpenPlan,
			onPickSoilSpot: props.onPickSoilSpot,
		}) : null
	] });
}
function homeAlerts(doc, today, nowTime) {
	const alerts = [];
	const dates = [...doc.scouts.map((log) => log.date), ...doc.sprays.map((spray) => spray.date)].sort();
	const latest = dates[dates.length - 1];
	if (!latest || daySpan(latest, today) >= 7) alerts.push({
		id: "scout",
		label: "Scout is due"
	});
	const open = doc.sprays.map((spray) => reiOpen(spray, today, nowTime)).find(Boolean);
	if (open) alerts.push({
		id: "rei",
		label: `Re-entry ends ${formatClock(open.time)}`
	});
	return alerts;
}
function conditionWord(day) {
	const chance = day.rainChancePct ?? 0;
	if ((day.precipIn ?? 0) >= .05 || chance >= 55) return "Rain";
	if (chance >= 30) return "Cloudy";
	return "Clear";
}
function dayLabel(iso) {
	const [y, m, d] = iso.split("-").map(Number);
	return [
		"Sun",
		"Mon",
		"Tue",
		"Wed",
		"Thu",
		"Fri",
		"Sat"
	][new Date(Date.UTC(y, m - 1, d)).getUTCDay()] ?? "";
}
function longDate(iso) {
	const [y, m, d] = iso.split("-").map(Number);
	return `${[
		"Sunday",
		"Monday",
		"Tuesday",
		"Wednesday",
		"Thursday",
		"Friday",
		"Saturday"
	][new Date(Date.UTC(y, m - 1, d)).getUTCDay()]} ${d} ${MONTHS[m - 1]}`;
}
function AddMenu({ doc, varietalId, onClose, onPick }) {
	const row = (label, icon, route) => jsxs("button", {
		type: "button",
		className: "fx-add-row",
		onClick: () => onPick(route),
		children: [
			jsx("i", { children: icon }),
			jsx("span", { children: label }),
			jsx(ChevronRight, { size: 18 })
		]
	});
	return jsxs(Sheet, {
		title: "Add",
		gold: true,
		short: true,
		onClose,
		footer: jsx("span", {}),
		children: [
			row("Work hours", jsx(Clock, { size: 18 }), varietalId ? {
				name: "hours",
				varietalId
			} : { name: "hours" }),
			row("Water run", jsx(Droplets, { size: 18 }), doc.valves.some((valve) => !valve.deletedAt) ? { name: "run" } : { name: "valves" }),
			row("Issue or note", jsx(ClipboardList, { size: 18 }), { name: "issue" }),
			row("Varietal note", jsx(Grape, { size: 18 }), { name: "note" })
		]
	});
}
function DataBody(props) {
	const { doc, route, go } = props;
	if (!doc && props.hydrated === false) return jsxs("section", {
		className: "fx-page",
		children: [jsx("header", {
			className: "fx-bar",
			children: jsx(PageTitle, { children: "Data" })
		}), jsx("div", {
			className: "fx-body",
			children: jsx("p", {
				className: "fx-plan",
				children: props.hydrated === false ? "Loading…" : ""
			})
		})]
	});
	if (!doc) return jsx(SetupFieldCard, { title: "Data", onNewField: props.onNewField, signedIn: props.signedIn });
	if (route.name === "hub") return jsx(DataHub, {
		...props,
		doc,
		footer: props.footer
	});
	if (route.name === "health" || route.name === "field" || route.name === "fields") return jsx(FieldScreen, {
		...props,
		...hooks(props),
		onBack: () => go({ name: "hub" }),
		onEdit: () => go({ name: "fieldedit" }),
		onIssue: () => go({ name: "issue" })
	});
	if (route.name === "fieldedit") return jsx(EditFieldScreen, {
		...props,
		...hooks(props),
		names: props.fields,
		back: route.from === "data" ? "‹ Data" : "‹ Field",
		onOpenVarietal: (id) => go({ name: "varietal", id, seg: "details", from: route.from === "data" ? "data" : undefined }),
		onOpenValve: (id) => go({ name: "valve", id, from: route.from === "data" ? "data" : undefined }),
		onOpenThresholds: () => go({ name: "thresholds", back: "field", data: route.from === "data" }),
		onBack: () => go(route.from === "data" ? { name: "hub" } : { name: "field", id: doc.id })
	});
	if (route.name === "issue") return jsx(IssueForm, {
		...props,
		...hooks(props),
		onBack: () => go({
			name: "field",
			id: doc.id
		}),
		onSaved: () => go({
			name: "field",
			id: doc.id
		})
	});
	if (route.name === "labor") return jsx(LaborScreen, {
		...props,
		...hooks(props),
		readOnly: !!props.historyLocked,
		viewSeason: props.historyLocked ? props.dataSeason ?? undefined : undefined,
		onBack: () => go({ name: "hub" }),
		onOpen: (id, varietalId) => go({
			name: "hours",
			id: id || void 0,
			varietalId: id ? void 0 : varietalId
		})
	});
	if (route.name === "hours") return jsx(HoursForm, {
		...props,
		...hooks(props),
		entryId: route.id,
		varietalId: route.varietalId,
		personName: props.userName,
		onBack: () => go({ name: "labor" }),
		onSaved: () => go({ name: "labor" })
	});
	if (route.name === "valves") return jsx(WaterScreen, {
		...props,
		...hooks(props),
		editor: props.historyLocked ? false : props.editor,
		initial: "Valves",
		onBack: () => go({ name: "hub" }),
		onValve: (id) => go({
			name: "valve",
			id
		}),
		onVarietal: (id) => go({
			name: "varietal",
			id,
			seg: "details"
		}),
		onNewValve: () => go({ name: "newvalve" }),
		onNewVarietal: () => go({ name: "newvar" })
	});
	if (route.name === "valve") return jsx(ValveScreen, {
		...props,
		...hooks(props),
		editor: props.historyLocked ? false : props.editor,
		valveId: route.id,
		start: route.seg,
		onOpenVarietal: (id) => go({ name: "varietal", id, seg: "details" }),
		onBack: () => go(route.from === "data" ? { name: "hub" } : { name: "valves" })
	});
	if (route.name === "varietals") return jsx(WaterScreen, {
		...props,
		...hooks(props),
		initial: "Varietals",
		onBack: () => go({ name: "hub" }),
		onValve: (id) => go({
			name: "valve",
			id
		}),
		onVarietal: (id) => go({
			name: "varietal",
			id,
			seg: "details"
		}),
		onNewValve: () => go({ name: "newvalve" }),
		onNewVarietal: () => go({ name: "newvar" })
	});
	if (route.name === "varietal") return jsx(VarietalScreen, {
		...props,
		...hooks(props),
		varietalId: route.id,
		seg: route.seg,
		onBack: () => go(route.from === "data" ? { name: "hub" } : { name: "varietals" }),
		onSeg: (seg) => go({
			name: "varietal",
			id: route.id,
			seg,
			from: route.from
		}),
		onSample: (id) => go({
			name: "sample",
			varietalId: route.id,
			id
		}),
		onAddSoil: (report) => {
			props.onOpenDataLab?.("soil", route.id, route.from, report);
		},
		onAddPetiole: (report) => {
			props.onOpenDataLab?.("tissue", route.id, route.from, report);
		},
		onHarvest: (id) => go({
			name: "harvest",
			varietalId: route.id,
			id
		}),
		onStage: (kind) => go({
			name: "stage",
			varietalId: route.id,
			kind
		}),
		onTest: props.onTestVarietal,
		onOpenValve: (id) => go({ name: "valve", id, from: route.from })
	});
	if (route.name === "sample") return jsx(SampleKeypad, {
		...props,
		...hooks(props),
		varietalId: route.varietalId,
		sampleId: route.id,
		onBack: () => go({
			name: "varietal",
			id: route.varietalId,
			seg: "crop"
		})
	});
	if (route.name === "harvest") return jsx(HarvestForm, {
		...props,
		doc,
		editor: props.historyLocked ? false : props.editor,
		varietalId: route.varietalId,
		recordId: route.id,
		onBack: () => go(route.from === "data" ? { name: "hub" } : {
			name: "varietal",
			id: route.varietalId,
			seg: "crop"
		})
	});
	if (route.name === "stage") return jsx(StageForm, {
		...props,
		doc,
		varietalId: route.varietalId,
		kind: route.kind,
		onBack: () => go({
			name: "varietal",
			id: route.varietalId,
			seg: "stages"
		})
	});
	if (route.name === "weather") return jsx(WeatherPage, {
		doc,
		editor: props.editor,
		settings: props.settings,
		today: props.today,
		zone: props.zone,
		days: props.days,
		currentF: props.currentF,
		fetchedAt: props.weatherAt ?? null,
		note: props.weatherNote ?? "",
		onBack: () => go({ name: "hub" }),
		onCommit: props.onCommit,
		onOpenView: (view) => props.onOpenWeatherView?.(view),
		onOpenThresholds: () => go({ name: "thresholds", back: "weather" }),
	});
	if (route.name === "thresholds") return jsx(ThresholdsPage, {
		doc,
		editor: props.editor,
		settings: props.settings,
		back: route.back === "field" ? "‹ Field" : "‹ Weather",
		onBack: () => go(route.back === "field" ? { name: "fieldedit", from: route.data ? "data" : undefined } : { name: "weather" }),
		onCommit: props.onCommit,
		onOpenStock: () => props.onOpenStock?.(),
	});
	if (route.name === "settings") return jsx(SettingsPage, {
		...props,
		onBack: () => go({ name: "hub" }),
		onOpen: (name) => go({ name })
	});
	if (route.name === "timezone") return jsx(TimeZonePage, {
		...props,
		onBack: () => go({ name: "settings" })
	});
	if (route.name === "season") return jsx(SeasonPage, {
		...props,
		onBack: () => go({ name: "settings" })
	});
	if (route.name === "reminders") return jsx(RemindersPage, { onBack: () => go({ name: "settings" }) });
	if (route.name === "backup") return jsx(BackupPage, {
		...props,
		onBack: () => go({ name: "settings" })
	});
	if (route.name === "errorlog") return jsx(ErrorLogPage, { onBack: () => go({ name: "hub" }) });
	if (route.name === "people") return jsx(PeoplePage, {
		...props,
		onBack: () => go({ name: "hub" }),
		onOpenPerson: (userId) => go({ name: "person", userId })
	});
	if (route.name === "person") return props.admin ? jsx(PersonScreen, {
		userId: route.userId,
		members: props.members,
		ownerId: props.ownerId,
		selfId: props.userId,
		lastActive: props.lastActive,
		onBack: () => go({ name: "people" }),
		onRefreshPeople: props.onRefreshPeople
	}) : jsx(PeoplePage, {
		...props,
		onBack: () => go({ name: "hub" }),
		onOpenPerson: (userId) => go({ name: "person", userId })
	});
	if (route.name === "export") return jsx(ExportPage, {
		...props,
		onBack: () => go({ name: "hub" })
	});
	if (route.name === "changes") return jsx(ChangesPage, {
		...props,
		doc,
		onBack: () => go({ name: "hub" })
	});
	if (route.name === "privacy") return jsx(PrivacyPage, { onBack: () => go({ name: "settings" }) });
	if (route.name === "run") return jsx(RunForm, {
		...props,
		doc,
		onBack: () => go({ name: "hub" }),
		onSaved: () => go({ name: "valves" })
	});
	if (route.name === "note") return jsx(NoteMenu, {
		...props,
		doc,
		onBack: () => go({ name: "hub" }),
		onOpen: (id, seg) => {
			if (seg === "harvest") go({ name: "harvest", varietalId: id });
			else go({ name: "varietal", id, seg });
		}
	});
	if (route.name === "newvar") return jsx(NewVarietalScreen, {
		...props,
		...hooks(props),
		onBack: () => go(route.back === "hub" ? { name: "hub" } : { name: "varietals" }),
		onMade: (id) => {
			go({
				name: "varietal",
				id,
				seg: "details"
			});
		}
	});
	if (route.name === "newvalve") return jsx(NewValveScreen, {
		...props,
		...hooks(props),
		onBack: () => go(route.back === "hub" ? { name: "hub" } : { name: "valves" }),
		onMade: (id) => go({
			name: "valve",
			id
		})
	});
	return null;
}
function hooks(props: FocusHostProps) {
	return {
		boxCells: props.boxCells ?? [],
		onOpenMap: props.onOpenMap ?? (() => void 0),
		onEditArea: props.onEditArea ?? (() => void 0),
		onShowOnMap: props.onShowOnMap,
		onExportLaborCsv: props.onExportLaborCsv,
		onExportCensusCsv: props.onExportCensusCsv,
	};
}
function HarvestForm(props) {
	const existing = props.doc.harvests.find((record) => record.id === props.recordId);
	const brix = existing?.brixTenths == null ? "—" : (existing.brixTenths / 10).toFixed(1);
	return jsxs(Page, {
		title: "Harvest",
		chips: true,
		onBack: props.onBack,
		children: [
			jsx("p", { className: "fx-line", children: "Harvest is entered on Plan." }),
			existing ? jsxs("div", {
				children: [
					jsxs("p", { className: "fx-line", children: [jsx("span", { children: "Date" }), jsx("b", { children: existing.date })] }),
					jsxs("p", { className: "fx-line", children: [jsx("span", { children: "Tons" }), jsx("b", { children: `${existing.tons} t` })] }),
					jsxs("p", { className: "fx-line", children: [jsx("span", { children: "Brix" }), jsx("b", { children: brix })] }),
					jsxs("p", { className: "fx-line", children: [jsx("span", { children: "Note" }), jsx("b", { children: existing.note?.trim() || "—" })] })
				]
			}) : null
		]
	});
}
function StageForm(props) {
	const year = props.today.slice(0, 4);
	const existing = props.doc.phenology.find((entry) => entry.varietalId === props.varietalId && entry.kind === props.kind && entry.date.startsWith(year));
	const [date, setDate] = useState(existing?.date ?? props.today);
	const save = () => {
		if (props.onCommit({
			id: uid(),
			fieldId: props.doc.id,
			type: "pheno.upsert",
			baseVersion: props.doc.version,
			entry: {
				id: existing?.id ?? uid(),
				varietalId: props.varietalId,
				kind: props.kind,
				date,
				note: existing?.note ?? ""
			}
		}).ok) props.onBack();
	};
	return jsx(Page, {
		title: PHENO_LABEL[props.kind],
		chips: true,
		onBack: props.onBack,
		footer: jsx(Save, {
			label: "Save",
			disabled: !props.editor,
			onClick: save
		}),
		children: jsx(DateRow, {
			label: "Date",
			value: date,
			onChange: setDate
		})
	});
}
function GoogleMark() {
	return jsxs("svg", {
		width: 18,
		height: 18,
		viewBox: "0 0 18 18",
		"aria-hidden": true,
		children: [
			jsx("path", { fill: "#4285F4", d: "M17.6 9.2c0-.6-.1-1.2-.2-1.8H9v3.4h4.8c-.2 1.1-.8 2-1.8 2.7v2.2h2.9c1.7-1.6 2.7-3.9 2.7-6.5z" }),
			jsx("path", { fill: "#34A853", d: "M9 18c2.4 0 4.5-.8 6-2.2l-2.9-2.2c-.8.6-1.9.9-3.1.9-2.4 0-4.4-1.6-5.1-3.8H.9v2.3C2.4 16 5.5 18 9 18z" }),
			jsx("path", { fill: "#FBBC05", d: "M3.9 10.7c-.2-.6-.3-1.2-.3-1.7s.1-1.2.3-1.7V5H.9C.3 6.2 0 7.6 0 9s.3 2.8.9 4l3-2.3z" }),
			jsx("path", { fill: "#EA4335", d: "M9 3.6c1.3 0 2.5.5 3.4 1.3l2.6-2.6C13.5.9 11.4 0 9 0 5.5 0 2.4 2 .9 5l3 2.3C4.6 5.2 6.6 3.6 9 3.6z" })
		]
	});
}
function XMark() {
	return jsx("svg", {
		width: 16,
		height: 16,
		viewBox: "0 0 16 16",
		"aria-hidden": true,
		children: jsx("path", {
			d: "M3 3 L13 13 M13 3 L3 13",
			stroke: "currentColor",
			strokeWidth: 1.7,
			fill: "none"
		})
	});
}
function SettingsRow(props) {
	return jsxs("button", {
		type: "button",
		className: "am-row",
		onClick: () => props.onGo({ name: "settings" }),
		children: [
			jsx(Settings, { size: 18 }),
			jsx("b", { children: "Settings" }),
			jsx("em", { children: jsx(ChevronRight, { size: 16 }) })
		]
	});
}
function SignedInMenu(props) {
  const ops = Array.isArray(props.ops) ? props.ops : [];
  const held = ops.filter((op) => op && op.held === true).length;
  const sync = syncFace({
    rejected: (props.rejectedCount ?? 0) + held,
    queued: ops.length - held,
    offline: !!props.offline
  });
  const openSync = () => {
    if (sync.dest === "pending") props.onPending();
    else props.onGo({ name: "changes" });
  };
  const farms = Array.isArray(props.farms) ? props.farms : [];
  const activeId = props.activeFarmId || (props.farm && props.farm.id) || "";
  const syncClass = "am-sync is-" + sync.tone;
  return jsxs(Fragment, { children: [
    jsxs("div", {
      className: "am-id",
      children: [
        jsx("span", { className: "am-avatar", children: initials(props.userName || "") }),
        jsxs("div", {
          className: "am-who",
          children: [
            jsx("strong", { children: props.userName }),
            jsx("span", { children: props.userEmail })
          ]
        })
      ]
    }),
    sync.tone !== "ok" ? jsxs("button", {
      type: "button",
      className: syncClass,
      onClick: openSync,
      children: [
        jsx("i", { className: "dot" }),
        jsx("span", { children: sync.tone === "wait" ? "Server sync waiting" : sync.label }),
        jsxs("em", { children: [sync.action, jsx(ChevronRight, { size: 16 })] })
      ]
    }) : null,
    jsxs("div", { className: "am-farm-list", children: [
      ...farms.map((f) => {
        const isActive = f.id === activeId;
        return jsxs("button", {
          type: "button",
          className: "am-farm-row",
          onClick: () => { if (!isActive && props.onSwitchFarm) props.onSwitchFarm(f.id); },
          children: [
            isActive
              ? jsx("span", { className: "am-farm-check", children: "\u2713" })
              : jsx("span", { className: "am-farm-spacer" }),
            jsx("span", { className: "am-farm-name", children: f.name }),
            jsx("span", { className: "am-chip", children: roleChip(f.role === "owner", f.role) })
          ]
        }, f.id);
      }),
      jsx("button", {
        type: "button",
        className: "am-new-farm",
        onClick: () => { if (props.onNewFarm) props.onNewFarm(); },
        children: "+ New farm"
      })
    ]}),
    jsxs("div", {
      className: "am-card",
      children: [
        jsxs("button", {
          type: "button",
          className: "am-row",
          onClick: () => props.onGo({ name: "people" }),
          children: [
            jsx(Users, { size: 18 }),
            jsx("b", { children: "People" }),
            jsxs("em", { children: [
              peopleLine(props.members?.length ?? 0),
              props.admin && (props.requests?.length ?? 0) > 0
                ? " · " + props.requests.length + " " + (props.requests.length === 1 ? "request" : "requests")
                : "",
              jsx(ChevronRight, { size: 16 })
            ] })
          ]
        }),
        jsx(SettingsRow, { onGo: props.onGo })
      ]
    }),
    <MasterEntry userId={props.userId ? props.userId : null} className="am-sign" />,
    jsxs("button", {
      type: "button",
      className: "am-sign",
      onClick: props.onSignOut,
      children: [jsx(LogOut, { size: 18 }), "Sign out"]
    })
  ] });
}
function SignedOutMenu(props) {
	return jsxs(Fragment, { children: [
		jsxs("div", {
			className: "am-id",
			children: [
				jsx("span", {
					className: "am-avatar is-out",
					children: jsx(UserRound, { size: 22 })
				}),
				jsxs("div", {
					className: "am-who",
					children: [
						jsx("strong", { children: "Not signed in" }),
						jsx("span", { children: "Fields are on this phone only" })
					]
				})
			]
		}),
		jsx("div", {
			className: "am-out",
			children: GROK_PROVIDERS.map((provider) => jsxs("button", {
				type: "button",
				className: provider.providerId === "grok-google" ? "am-google" : "am-x",
				onClick: () => {
					void signIn(provider.providerId, { callbackURL: "/", errorCallbackURL: "/?signin=failed" });
				},
				children: [
					provider.idp === "google" ? jsx(GoogleMark, {}) : jsx(XMark, {}),
					`Continue with ${provider.label}`
				]
			}, provider.providerId))
		}),
		jsx("div", {
			className: "am-card",
			children: jsx(SettingsRow, { onGo: props.onGo })
		})
	] });
}
function AccountMenu(props) {
	return jsxs("div", {
		className: "fx-menu am-sheet",
		role: "menu",
		children: [
			jsx("span", { className: "am-grab", "aria-hidden": true }),
			props.signedIn ? jsx(SignedInMenu, props) : jsx(SignedOutMenu, props),
			jsxs("p", {
				className: "fv-build",
				children: ["build ", FV_SHA]
			})
		]
	});
}
function SettingsPage(props) {
	const save = (patch) => {
		if (!props.editor) return;
		props.onSettings({
			...props.settings,
			...patch
		});
	};
	const units = [
		["Area", "areaUnit", [["acres", "acres"], ["ha", "ha"]]],
		["Volume", "volumeUnit", [["gal", "gal"], ["L", "L"]]],
		["Temperature", "tempUnit", [["F", "°F"], ["C", "°C"]]],
		["Length", "lengthUnit", [["ft", "ft"], ["m", "m"]]]
	];
	const reminder = reminderFace(typeof Notification === "undefined" ? "" : Notification.permission, loadReminderPrefs());
	const errors = loadErrors();
	const row = (icon, label, value, name) => jsxs("button", {
		type: "button",
		className: "am-row",
		onClick: () => props.onOpen(name),
		children: [
			jsx(icon, { size: 18 }),
			jsx("b", { children: label }),
			jsxs("em", { children: [value, jsx(ChevronRight, { size: 16 })] })
		]
	}, label);
	return jsxs(Page, {
		className: "am-page",
		title: "Settings",
		back: "‹ Data",
		onBack: props.onBack,
		children: [
			!props.editor ? jsxs(Fragment, { children: [
				jsx("p", { className: "am-k", children: "Your access" }),
				jsxs("div", { className: "am-card", children: [
					jsxs("div", { className: "am-row", children: [
						jsx(Eye, { size: 18 }),
						jsx("b", { children: "Viewer" }),
						props.settings.farmName ? jsx("em", { children: props.settings.farmName }) : null
					] }),
					props.requestStatus === "pending" ? jsxs("div", { className: "am-row", children: [
						jsx(Pencil, { size: 18 }),
						jsx("b", { children: "Request editor access" }),
						jsx("em", { children: jsx("span", { className: "pp-waitchip", children: "Sent · waiting" }) })
					] }) : jsxs("button", {
						type: "button",
						className: "am-row",
						onClick: () => {
							requestEditor({ data: { farmId: readActiveFarmId(localStorage.getItem("fv.liveOwner") || "") } }).then((result) => {
								if (result?.ok) props.onRefreshPeople?.();
							});
						},
						children: [
							jsx(Pencil, { size: 18 }),
							jsx("b", { children: "Request editor access" }),
							props.requestStatus === "declined" ? jsx("em", { children: jsx("span", { className: "pp-waitchip is-no", children: "Declined" }) }) : null
						]
					})
				] })
			] }) : null,
			jsx("p", { className: "am-k", children: "Units" }),
			jsx("div", { className: "am-card", children: units.map(([label, key, options]) => jsxs("div", {
				className: "am-unit",
				children: [
					jsx("span", { children: label }),
					jsx("div", {
						className: props.editor ? "am-seg" : "am-seg is-ro",
						role: "group",
						"aria-label": label,
						children: options.map(([id, face]) => jsx("button", {
							type: "button",
							"aria-pressed": props.settings[key] === id,
							disabled: !props.editor,
							onClick: () => {
								if (!props.editor || props.settings[key] === id) return;
								save({ [key]: id });
							},
							children: face
						}, id))
					})
				]
			}, key)) }),
			jsx("p", { className: "am-k", children: "General" }),
			jsx("div", { className: "am-card", children: [
				row(Clock, "Time zone", zoneCity(props.settings.timezone), "timezone"),
				row(Calendar, "Season starts", seasonStartLabel(props.settings.waterSeasonStart, props.settings.laborSeasonStart), "season"),
				row(Mail, "Reminders", reminder, "reminders")
			] }),
			jsx("p", { className: "am-k", children: "Data" }),
			jsx("div", { className: "am-card", children: [
				row(Download, "Backup and export", "", "backup"),
				row(Shield, "Privacy", "", "privacy"),
				row(Bug, "Error log", errors.length === 0 ? "None" : String(errors.length), "errorlog")
			] }),
			canResetFarm({ owner: props.owner, admin: props.admin }) ? jsx(ResetFarm, {
				fields: props.fields,
				settings: props.settings,
				onSettings: props.onSettings,
				onBackup: props.onBackup,
				onCommit: props.onCommit,
				onMoved: props.onResetDone
			}) : null
		]
	});
}
function TimeZonePage(props) {
	const current = props.settings.timezone;
	const zones = (TIMEZONES as readonly string[]).includes(current) ? TIMEZONES : [current, ...TIMEZONES];
	const save = (timezone) => {
		if (!props.editor) return;
		props.onSettings({ ...props.settings, timezone });
	};
	return jsx(Page, {
		className: "am-page",
		title: "Time zone",
		back: "‹ Settings",
		onBack: props.onBack,
		children: jsx("div", {
			className: "am-card",
			children: zones.map((zone) => jsx("button", {
				type: "button",
				className: props.editor ? "am-zone" : "am-zone is-ro",
				"aria-pressed": current === zone,
				disabled: !props.editor,
				onClick: () => save(zone),
				children: zone
			}, zone))
		})
	});
}
function SeasonPage(props) {
	const year = new Date().getFullYear();
	const save = (patch) => {
		if (!props.editor) return;
		props.onSettings({ ...props.settings, ...patch });
	};
	const pick = (key) => jsxs("label", {
		className: "am-unit",
		children: [
			jsx("span", { children: key === "waterSeasonStart" ? "Water" : "Hours" }),
			jsx(DateField, {
				disabled: !props.editor,
				value: `${year}-${props.settings[key]}`,
				onChange: (value) => {
					const monthDay = value.slice(5);
					if (isMonthDay(monthDay)) save({ [key]: monthDay });
				}
			})
		]
	}, key);
	return jsx(Page, {
		className: "am-page",
		title: "Season starts",
		back: "‹ Settings",
		onBack: props.onBack,
		children: jsx("div", {
			className: "am-card",
			children: [pick("waterSeasonStart"), pick("laborSeasonStart")]
		})
	});
}
function RemindersPage(props) {
	return jsx(Page, {
		className: "am-page",
		title: "Reminders",
		back: "‹ Settings",
		onBack: props.onBack,
		children: jsx(ReminderSetup, {})
	});
}
function BackupPage(props) {
	return jsxs(Page, {
		className: "am-page",
		title: "Backup and export",
		back: "‹ Settings",
		onBack: props.onBack,
		children: jsx("div", {
			className: "am-card",
			children: [
				jsx(BackupControls, {
					book: props.onBackup ? props.onBackup() : {},
					onRestore: (data) => props.onRestoreBackup?.(data),
					exportLabel: "Backup file",
					restoreLabel: "Restore",
					restore: !!props.editor,
					bare: true
				}),
				jsx("button", {
					type: "button",
					className: "am-row",
					onClick: () => props.onOpenExport?.("field"),
					children: "Export CSV or JSON"
				}),
				props.editor ? jsx("button", {
					type: "button",
					className: "am-row",
					onClick: props.onImport,
					children: "Import"
				}) : null
			]
		})
	});
}
function ErrorLogPage(props) {
	const [entries, setEntries] = useState(() => loadErrors());
	const copy = () => {
		const text = errorLogText(loadErrors());
		if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) void navigator.clipboard.writeText(text);
	};
	const clear = () => {
		clearErrors();
		setEntries([]);
	};
	const newest = [...entries].reverse();
	return jsxs(Page, {
		className: "am-page",
		title: "Error log",
		back: "‹ Data",
		onBack: props.onBack,
		side: jsxs("button", {
			type: "button",
			className: "am-copy",
			onClick: copy,
			children: [jsx(Copy, { size: 16 }), "Copy"]
		}),
		children: entries.length === 0 ? jsx("p", {
			className: "am-empty",
			children: "No errors."
		}) : jsxs(Fragment, { children: [
			jsx("div", {
				className: "am-log-card",
				children: newest.map((entry, index) => jsxs("article", {
					className: "am-log",
					children: [
						jsxs("div", { children: [
							jsx("time", { children: errorWhen(entry.at) }),
							jsx("span", { className: "am-tab", children: errorTabLabel(entry.tab) })
						] }),
						jsx("p", { children: entry.message })
					]
				}, `${entry.at}-${index}`))
			}),
			jsx("button", {
				type: "button",
				className: "am-clear",
				onClick: clear,
				children: "Clear"
			})
		] })
	});
}
function PeoplePage(props) {
	if (!props.signedIn) return jsx("button", {
		type: "button",
		className: "btn btn-primary",
		onClick: props.onSignIn,
		children: "Sign in with Google or X"
	});
	return jsx(PeopleScreen, props);
}
function ExportPage(props) {
	return jsxs(Page, {
		title: "Import",
		onBack: props.onBack,
		children: [
			props.editor ? jsxs("button", {
				type: "button",
				className: "fx-hub",
				onClick: props.onImport,
				children: [jsx(Download, { size: 18 }), jsx("span", { children: jsx("b", { children: "Import" }) })]
			}) : null
		]
	});
}
function ChangesPage(props) {
	const [rows, setRows] = useState([]);
	const [ask, setAsk] = useState(null);
	const [undo, setUndo] = useState(null);
	const undoRef = useRef(null);
	undoRef.current = undo;
	const clearUndo = useCallback(() => setUndo(null), []);
	const undoSend = useCallback((id) => {
		const current = undoRef.current;
		if (!current || current.id !== id) return;
		for (const item of current.rows) {
			const op = current.route === "foliar"
				? { id: crypto.randomUUID(), fieldId: item.fieldId, type: "spray.upsert", spray: item.row, baseVersion: props.doc.version, releaseDrop: true }
				: { id: crypto.randomUUID(), fieldId: item.fieldId, type: "fert.upsert", entry: item.row, baseVersion: props.doc.version, releaseDrop: true };
			props.onCommit(op);
		}
		restoreSendStock(current.movements);
		setUndo(null);
	}, [props.doc.version, props.onCommit]);
	useEffect(() => {
		fieldHistory({ data: { fieldId: props.doc.id, farmId: readActiveFarmId(localStorage.getItem("fv.liveOwner") || "") } }).then((list) => setRows(Array.isArray(list) ? list : [])).catch(() => setRows([]));
	}, [props.doc.id]);
	const canDelete = canWriteBook(!!props.editor, props.signedIn) && !props.historyLocked;
	const books = props.fields?.length ? props.fields : [props.doc];
	const sends = [];
	for (const route of ["soil", "foliar"]) {
		const seen = new Set();
		const source = route === "foliar" ? props.doc.sprays : props.doc.fertilizers;
		for (const row of source ?? []) {
			const key = row.eventId || row.id;
			const id = `${route}:${key}`;
			if (seen.has(id)) continue;
			seen.add(id);
			const method = "method" in row ? String(row.method ?? "") : "";
			const word = route === "foliar" ? "Foliar" : /fertig/i.test(method) ? "Fertigation" : /broadcast/i.test(method) ? "Broadcast" : "Soil";
			sends.push({ route, key, word, name: row.bottleName || row.product || (route === "foliar" ? "Spray" : "Fertilizer"), date: row.date });
		}
	}
	function removeSend(route, key) {
		const ids = sendStockIds(books, route, key);
		const movements = sendStockMovements(ids);
		const kept = [];
		for (const field of books) {
			const source = route === "foliar" ? field.sprays : field.fertilizers;
			for (const row of source ?? []) {
				if ((row.eventId || row.id) !== key) continue;
				kept.push({ fieldId: field.id, row: { ...row } });
			}
		}
		const ops = deleteSendOps(books, route, key);
		for (const op of ops) {
			const result = props.onCommit(withNamedUndo(op));
			if (result && result.ok === false) return;
		}
		forgetSendStock(ids);
		const name = kept.map((item) => item.row.bottleName || item.row.product).find(Boolean) || "Send";
		setAsk(null);
		setUndo({ id: key, label: `${name} deleted`, route, rows: kept, movements });
	}
	return jsxs(Page, {
		title: "Changes",
		onBack: props.onBack,
		children: [
			jsx("h2", { children: "Waiting" }),
			props.ops.length === 0 ? jsx("p", {
				className: "fx-plan",
				children: "Nothing waiting"
			}) : props.ops.map((op) => jsx("p", {
				className: "fx-line",
				children: jsx("span", { children: summarizeOp(op) })
			}, op.id)),
			jsx("h2", { children: "Sends" }),
			sends.length === 0 ? jsx("p", {
				className: "fx-plan",
				children: "No sends on this field."
			}) : sends.map((send) => {
				const id = `${send.route}:${send.key}`;
				return jsxs("p", {
					className: "fx-line",
					children: [
						jsx("span", { children: `${send.name} · ${send.word} · ${formatDay(send.date)}` }),
						canDelete ? (ask === id ? jsxs("span", {
							children: [
								jsx("span", { children: "Delete this send? Stock and Plan credit will be put back." }),
								jsx("button", { type: "button", className: "fx-link", onClick: () => setAsk(null), children: "Cancel" }),
								jsx("button", { type: "button", className: "fx-link", onClick: () => removeSend(send.route, send.key), children: "Delete" })
							]
						}) : jsx("button", { type: "button", className: "fx-link", onClick: () => setAsk(id), children: "Delete" })) : null
					]
				}, id);
			}),
			jsx("h2", { children: "History" }),
			collapsePaintChunks(rows).map((row) => jsxs("p", {
				className: "fx-line",
				children: [jsx("span", { children: row.summary }), jsx("b", { children: formatDay(localDayOf(row.created_at)) })]
			}, row.op_id)),
			jsx("h2", { children: "Trash" }),
			props.trash.map((field) => jsxs("article", {
				className: "fx-row",
				children: [jsx("span", { children: jsx("b", { children: field.name }) }), props.editor ? jsx("button", {
					type: "button",
					className: "fx-link",
					onClick: () => props.onRestore(field.id),
					children: "Restore"
				}) : null]
			}, field.id)),
			undo ? jsx(FinishToast, { projectId: undo.id, tone: "bar", label: undo.label, onUndo: undoSend, onExpire: clearUndo }) : null
		]
	});
}
function PrivacyPage({ onBack }) {
	return jsxs(Page, {
		title: "Privacy",
		back: "‹ Settings",
		className: "am-page",
		onBack,
		children: [
			jsx("p", { children: "The field book on this phone is yours until you sign in. After that, edits sync to the shared book for people you invited." }),
			jsx("h2", { children: "What stays here" }),
			jsx("p", { children: "Vine states, water, labor hours, sprays, and photos you attach stay in this browser until they sync. Labor cost, pay, and overtime are not stored." }),
			jsx("h2", { children: "What is not cached" }),
			jsx("p", { children: "The app file cache stores scripts, styles, and icons so the book can open with no signal. It does not store sign-in, account, or field API answers. A response that sets a cookie is never saved." }),
			jsx("h2", { children: "Sign out" }),
			jsx("p", { children: "Sign out deletes the book on this phone and wipes every browser cache before it leaves the account. The next person on a shared phone does not see your fields." }),
			jsx("h2", { children: "People" }),
			jsx("p", { children: "The farm owner invites by email. Roles are Owner, Editor, and Viewer." })
		]
	});
}
function RunForm(props) {
	const chipScope = useDataChips()?.selected ?? "field";
	const valves = activeValves(props.doc).filter((valve) => chipScope === "field" || vinesOnValveAndVarietal(props.doc, valve.id, chipScope) > 0);
	const [valveId, setValveId] = useState(valves[0]?.id ?? "");
	const [date, setDate] = useState(props.today);
	const [minutes, setMinutes] = useState(45);
	const save = () => {
		if (props.onCommit({
			id: uid(),
			fieldId: props.doc.id,
			type: "run.upsert",
			baseVersion: props.doc.version,
			run: {
				id: uid(),
				valveId,
				date,
				time: timeInZone(props.zone),
				minutes,
				status: "ran",
				note: ""
			}
		}).ok) props.onSaved();
	};
	return jsxs(Page, {
		title: "Water run",
		chips: true,
		onBack: props.onBack,
		footer: jsx(Save, {
			label: "Save",
			disabled: !props.editor || !valveId,
			onClick: save
		}),
		children: [
			jsx(Chips, {
				label: "Valve",
				value: valveId,
				onChange: setValveId,
				options: valves.map((valve) => ({
					id: valve.id,
					label: valve.name
				}))
			}),
			jsx(DateRow, {
				label: "Date",
				value: date,
				onChange: setDate
			}),
			jsx(Step, {
				label: "Minutes",
				value: String(minutes),
				onLess: () => setMinutes((value) => Math.max(5, value - 5)),
				onMore: () => setMinutes((value) => Math.min(1440, value + 5))
			})
		]
	});
}
function NoteMenu(props) {
	const [id, setId] = useState(activeVarietals(props.doc)[0]?.id ?? "");
	return jsxs(Page, {
		title: "Varietal note",
		onBack: props.onBack,
		children: [
			jsx(Chips, {
				label: "Varietal",
				value: id,
				onChange: setId,
				options: activeVarietals(props.doc).map((item) => ({
					id: item.id,
					label: item.name
				}))
			}),
			jsx("button", {
				type: "button",
				className: "fx-hub",
				onClick: () => id && props.onOpen(id, "crop"),
				children: jsx("span", { children: jsx("b", { children: "Sample" }) })
			}),
			jsx("button", {
				type: "button",
				className: "fx-hub",
				onClick: () => id && props.onOpen(id, "stages"),
				children: jsx("span", { children: jsx("b", { children: "Stage" }) })
			}),
			jsx("button", {
				type: "button",
				className: "fx-hub",
				onClick: () => id && props.onOpen(id, "harvest"),
				children: jsx("span", { children: jsx("b", { children: "Harvest" }) })
			})
		]
	});
}

const ISSUE_ICON = {
  field: Compass,
  canopy: Scissors,
  irrigation: Droplets,
  fertilizer: FlaskConical,
  pest: Bug,
  plant: Sprout,
  harvest: Grape,
  misc: Wrench,
};

const HOME_CARD_KEY = "fv.home.card.v1";

function readHomeCard() {
  if (typeof localStorage === "undefined") return null;
  try {
    const raw = JSON.parse(localStorage.getItem(HOME_CARD_KEY) || "null");
    if (!raw || typeof raw.name !== "string" || typeof raw.id !== "string") return null;
    return raw;
  } catch {
    return null;
  }
}

function writeHomeCard(card) {
  try { localStorage.setItem(HOME_CARD_KEY, JSON.stringify(card)); } catch { /* the live card still paints */ }
}

function HomeScreen(props: FocusHostProps & { onWeather: () => void; onVarietals: () => void; onHealth: () => void; onLabor: () => void }) {
  const { doc, settings, today, days, currentF } = props;
  const [savedField, setSavedField] = useState<"check" | "yes" | "no">("check");
  const remembered = useState(readHomeCard)[0];
  useEffect(() => {
    if (doc) {
      setSavedField("yes");
      return;
    }
    let dead = false;
    void (async () => {
      try { await getAll("fields"); } catch { /* the cache opener creates the stores before the gate check */ }
      const yes = await ensureFieldsVisible().catch(() => false);
      if (!dead) setSavedField(yes ? "yes" : "no");
    })();
    return () => { dead = true; };
  }, [doc]);
  const [draft, setDraft] = useState<{ projectId?: string; entryId?: string; category?: LaborCategory; task?: string; valveId?: string; varietalId?: string; issueId?: string } | null>(null);
  const [laborOpen, setLaborOpen] = useState(false);
  const [projectOpen, setProjectOpen] = useState<string | null>(null);
  const [projectShown, setProjectShown] = useState(false);
  const [issueOpen, setIssueOpen] = useState(false);
  const [issueShown, setIssueShown] = useState(false);
  const [pickedIssue, setPickedIssue] = useState<string | null>(null);
  const [plus, setPlus] = useState(false);
  const [banner, setBanner] = useState<null | { kind: "finish" | "discard" | "issue" | "gone"; id: string; project?: ProjectEntry; log?: ScoutLog }>(null);
  const expireBanner = useCallback(() => setBanner(null), []);
  const undoBanner = useCallback((id: string) => {
    if (!doc || !banner || banner.id !== id) {
      setBanner(null);
      return;
    }
    if (banner.kind === "finish" && banner.project) commitProjectStatus(doc, banner.project, "active", props.onCommit);
    if (banner.kind === "discard" && banner.project) {
      const now = new Date().toISOString();
      props.onCommit({
        id: crypto.randomUUID(),
        fieldId: doc.id,
        type: "project.upsert",
        baseVersion: doc.version,
        at: now,
        project: { ...banner.project, deletedAt: null, updatedAt: now },
      });
    }
    if (banner.kind === "issue" && banner.log) reopenProblem(doc, banner.log, props.onCommit);
    if (banner.kind === "gone" && banner.log) {
      props.onCommit({
        id: crypto.randomUUID(),
        fieldId: doc.id,
        type: "scout.upsert",
        baseVersion: doc.version,
        log: banner.log,
      });
    }
    setBanner(null);
  }, [doc, banner, props.onCommit]);
  useBackLayer("pop", plus, () => setPlus(false));
  const tally = doc ? countCells(doc) : null;
  const acres = doc ? displayAcres(doc).acres : 0;
  const paint = !doc && savedField !== "no" ? remembered : null;
  const nowTime = timeInZone(props.zone);
  const hourNow = Number(nowTime.slice(0, 2)) || 0;
  const liveWx = homeForecastView({
    doc: doc ?? (paint ? { property: paint.property } : null),
    days,
    today,
    hour: hourNow,
    currentF,
  });
  const liveEmpty = !liveWx.strip.some((day) => day.tmaxF != null || day.tminF != null);
  const rememberedWx = remembered?.weather?.today === today && (!doc || remembered.id === doc.id) ? remembered.weather : null;
  const cachedWx = liveEmpty && rememberedWx && savedField !== "no" ? rememberedWx : null;
  const strip = cachedWx ? cachedWx.days : liveWx.strip;
  const todayDay = strip[0];
  const shownF = cachedWx ? cachedWx.currentF : liveWx.shownF;
  const wxSig = liveWx.strip.map((day) => `${day.date}:${day.tmaxF ?? ""}:${day.tminF ?? ""}`).join(",");
  useEffect(() => {
    if (!doc || !tally) return;
    const known = wxSig.includes(":") && liveWx.strip.some((day) => day.tmaxF != null || day.tminF != null);
    writeHomeCard({
      id: doc.id,
      name: doc.name,
      property: doc.property ?? "",
      acres,
      live: tally.live,
      dead: tally.dead,
      young: tally.young,
      stunted: tally.stunted,
      empty: tally.empty,
      vines: tally.vines,
      spaces: tally.spaces,
      weather: known ? {
        today,
        currentF: liveWx.shownF,
        sample: liveWx.sample,
        days: liveWx.strip.map((day) => ({ date: day.date, tmaxF: day.tmaxF, tminF: day.tminF })),
      } : undefined,
    });
  }, [doc, acres, today, wxSig, liveWx.shownF, liveWx.sample, tally?.live, tally?.dead, tally?.young, tally?.stunted, tally?.empty, tally?.vines, tally?.spaces]);
  const headline = todayDay ? conditionWord(todayDay) : "";
  const problems = doc ? openIssues(doc).filter(isBoardIssue) : [];
  const projects = doc ? activeProjects(doc) : [];
  const issueWindow = homeIssueWindow(problems);
  const picked = doc && pickedIssue ? doc.scouts.find((log) => log.id === pickedIssue) ?? null : null;
  return (
    <section className="fx-page fx-home" aria-label="Home">
      {(() => {
        const queued = props.queued ?? 0;
        const showSignIn = !props.signedIn && queued > 0;
        const showWaiting = props.signedIn && (queued > 0 || props.offline);
        if (showSignIn) {
          return (
            <button type="button" className="hub-sync-line is-signin" onClick={props.onSignIn}>
              Sign in to sync
            </button>
          );
        }
        if (showWaiting) {
          return (
            <button type="button" className="hub-sync-line" onClick={props.onSync}>
              Server sync waiting
            </button>
          );
        }
        return null;
      })()}
      <div className="fx-body">
        <WarnLine />
        <div className="hub-date-row" style={{ display: "none" }}>
          <h1 className="hub-date">{longDate(today)}</h1>
          {doc ? <TipsButton tab="Home" tips={HOME_TIPS} /> : null}
        </div>
        {!doc && savedField === "no" ? null : (
        <div className="wx-hero" style={{ backgroundImage: "url(/dusk.jpg)" }} onClick={props.onWeather}>
          <div className="wx-hero-top">
            <span className="hub-pin" aria-hidden="true">📍</span>
            <TerraVineLogo insight={!!props.insightUnlocked} className="hub-brand" />
            {props.setInsightUnlocked ? (
              <label className="insight-switch" onClick={(event) => event.stopPropagation()}>
                <input
                  type="checkbox"
                  checked={!!props.insightUnlocked}
                  onChange={(e) => props.setInsightUnlocked?.(e.target.checked)}
                />
                Insight unlocked
              </label>
            ) : null}
          </div>
          <div className="wx-hero-main">
            <b className="wx-hero-temp">{dashTemp(shownF, settings)}</b>
            <div className="wx-hero-side">
              <strong>{headline || "Clear"}</strong>
              <span>H {dashTemp(todayDay?.tmaxF ?? null, settings)} L {dashTemp(todayDay?.tminF ?? null, settings)}</span>
            </div>
          </div>
          {todayDay?.tminF != null && todayDay.tminF <= 32 ? (
            <div className="wx-freeze-pill">
              <span aria-hidden="true">❄</span> Freeze warning · tonight {dashTemp(todayDay.tminF, settings)}
            </div>
          ) : null}
        </div>
        )}
        {doc ? <HomeCalendar doc={doc} today={today} days={days} /> : savedField === "no" ? (
          <OnboardingScreen email={props.userEmail ?? ""} onNewField={props.onNewField} onImport={props.onImport} />
        ) : (
          <article className="fx-card">
            <p className="fx-card-title"><b>{paint?.name || "Opening saved field"}</b></p>
          </article>
        )}
        {doc ? (
          <section className="hb-board" aria-label="On the board">
            <h2>On the board</h2>
            {projects.length > 0 ? (
              <>
                <p className="hb-k">Projects</p>
                <ProjectList
                  board
                  doc={doc}
                  onPost={(id) => { setDraft({ projectId: id }); setLaborOpen(true); }}
                  onEdit={(id) => setProjectOpen(id)}
                  onFinish={(project) => {
                    const result = commitProjectStatus(doc, project, "done", props.onCommit);
                    if (result.ok) setBanner({ kind: "finish", id: project.id, project });
                  }}
                  onDiscard={(project) => {
                    const result = props.onCommit({
                      id: crypto.randomUUID(),
                      fieldId: doc.id,
                      type: "project.delete",
                      baseVersion: doc.version,
                      projectId: project.id,
                      quiet: true,
                    });
                    if (result.ok) setBanner({ kind: "discard", id: project.id, project });
                  }}
                />
              </>
            ) : null}
            {problems.length > 0 ? (
              <div className="hb-issues">
                <p className="hb-k">Issues · <b>{problems.length}</b></p>
                <div className="hb-issue-card">
                  {issueWindow.shown.map((log) => {
                    const Icon = ISSUE_ICON[issueCategory(log)];
                    return (
                      <button key={log.id} type="button" className="hb-issue-row" onClick={() => setPickedIssue(log.id)}>
                        <i className="hb-issue-ico" aria-hidden="true"><Icon size={14} /></i>
                        <span>
                          <b>{issueTitle(log)}</b>
                          {log.note?.trim() ? <small>{log.note.trim()}</small> : null}
                          <small>{issueSpot(doc, log)}</small>
                        </span>
                        <em>{issueAge(log.date, today)}</em>
                        <ChevronRight size={16} aria-hidden="true" />
                      </button>
                    );
                  })}
                  {issueWindow.seeAll ? (
                    <button type="button" className="hb-see" onClick={() => props.onOpenMap?.()}>See all {issueWindow.seeAll} on map ›</button>
                  ) : null}
                </div>
              </div>
            ) : null}
            {projects.length === 0 && problems.length === 0 && doc.labor.filter((e) => !e.deletedAt).length === 0 ? (
              <p className="hb-empty">Nothing on the board. Tap + to post labor, an issue, or a project.</p>
            ) : null}
            {doc.labor.filter((e) => !e.deletedAt).length > 0 ? (
              <div className="hb-issues">
                <p className="hb-k">Labor · <b>{doc.labor.filter((e) => !e.deletedAt).length}</b></p>
                {doc.labor.filter((e) => !e.deletedAt).slice(0, 5).map((entry) => {
                  const target = entry.varietalId ? (doc.varietals.find((v) => v.id === entry.varietalId)?.name || "Varietal") : "Whole field";
                  const type = LABOR_CATEGORY_LABEL[laborCategory(entry, doc.projects)] || "Labor";
                  return (
                    <div key={entry.id} className="hb-issue-row">
                      <span>
                        <b>{entry.date.slice(5)} · {target}</b>
                        <small>{type} · {entry.hours} h{entry.note?.trim() ? ` · ${entry.note.trim()}` : ""}</small>
                      </span>
                    </div>
                  );
                })}
              </div>
            ) : null}
          </section>
        ) : null}
      </div>
      {doc && banner?.kind !== "discard" && banner?.kind !== "issue" && banner?.kind !== "gone" ? <button type="button" className="fx-fab" aria-expanded={plus} aria-label="Add" onClick={() => setPlus((value) => !value)}>+</button> : null}
      {doc && plus ? (
        <div className="fx-plus-pop" role="menu">
          <button type="button" role="menuitem" onClick={() => { setPlus(false); setDraft((current) => current ?? { projectId: "" }); setLaborOpen(true); }}>
            <Clock size={18} /> Labor
          </button>
          <button type="button" role="menuitem" onClick={() => { setPlus(false); setIssueOpen(true); setIssueShown(true); }}>
            <span className="fx-bang" aria-hidden="true">!</span> Issue
          </button>
          <button type="button" role="menuitem" onClick={() => { setPlus(false); setProjectOpen((current) => current ?? ""); setProjectShown(true); }}>
            <ClipboardList size={18} /> Project
          </button>
        </div>
      ) : null}
      {doc && draft ? (
        <div hidden={!laborOpen} style={laborOpen ? undefined : { display: "none" }}>
          <HoursForm key={draft.entryId || draft.projectId || "new"} doc={doc} today={today} editor={props.editor} signedIn={props.signedIn} personName={props.userName} entryId={draft.entryId} projectId={draft.projectId || undefined} varietalId={draft.varietalId} initialCategory={draft.category} initialTask={draft.task} initialValveId={draft.valveId} issueId={draft.issueId} boxCells={props.boxCells} sheetOpen={laborOpen} onBack={() => setLaborOpen(false)} onSaved={() => { setDraft(null); setLaborOpen(false); }} onCommit={props.onCommit} />
        </div>
      ) : null}
      {doc && projectOpen != null ? (
        <div hidden={!projectShown} style={projectShown ? undefined : { display: "none" }}>
          <ProjectFormSheet doc={doc} projectId={projectOpen || undefined} editor={props.editor} signedIn={props.signedIn} sheetOpen={projectShown} onClose={() => setProjectShown(false)} onSaved={() => { setProjectOpen(null); setProjectShown(false); }} onCommit={props.onCommit} />
        </div>
      ) : null}
      {doc && issueOpen ? (
        <div hidden={!issueShown} style={issueShown ? undefined : { display: "none" }}>
          <NewIssueSheet doc={doc} today={today} editor={props.editor} signedIn={props.signedIn} sheetOpen={issueShown} onClose={() => setIssueShown(false)} onCommit={props.onCommit} onSaved={() => { setIssueOpen(false); setIssueShown(false); }} onPickOnMap={props.onPickOnMap} />
        </div>
      ) : null}
      {doc && picked ? (
        <IssueSheet
          doc={doc}
          issue={picked}
          today={today}
          editor={props.editor}
          signedIn={props.signedIn}
          onClose={() => setPickedIssue(null)}
          onCommit={props.onCommit}
          onResolved={() => setBanner({ kind: "issue", id: picked.id, log: picked })}
          onDeleted={(issue) => setBanner({ kind: "gone", id: issue.id, log: issue })}
          onShowOnMap={(keys) => {
            if (keys.length > 0 && props.onShowOnMap) props.onShowOnMap(keys);
            else props.onOpenMap?.();
          }}
        />
      ) : null}
      {banner?.kind === "finish" ? <FinishToast projectId={banner.id} onUndo={undoBanner} onExpire={expireBanner} /> : null}
      {banner && banner.kind !== "finish" ? (
        <FinishToast
          projectId={banner.id}
          tone="bar"
          label={banner.kind === "discard" ? `${banner.project?.name ?? "Project"} discarded` : banner.kind === "gone" ? `${banner.log ? issueTitle(banner.log) : "Issue"} deleted` : "Issue resolved"}
          onUndo={undoBanner}
          onExpire={expireBanner}
        />
      ) : null}
    </section>
  );
}

function DataHub(props: FocusHostProps & { doc: FieldDoc; go: (route: FxRoute) => void; footer?: ReactNode; onAdd?: () => void }) {
  const { doc, today } = props;
  const [post, setPost] = useState<{ varietalId?: string; entryId?: string; issueId?: string; category?: LaborCategory; task?: string; valveId?: string } | null>(null);
  const [postOpen, setPostOpen] = useState(false);
  const [pickedIssue, setPickedIssue] = useState<string | null>(null);
  const [reopenBanner, setReopenBanner] = useState<null | { id: string; prev: { resolvedAt: string | null; resolvedNote: string | null; replant: ScoutLog["replant"] } }>(null);
  const [deletedIssue, setDeletedIssue] = useState<ScoutLog | null>(null);
  const week = mondayWeek(today);
  const posted = weekHours(doc.labor, week.start, today);
  const hoursDoc: FieldDoc = {
    ...doc,
    labor: posted > 0 ? [{
      id: "week-hours",
      date: today,
      task: "Hours",
      crew: 1,
      workers: "",
      hours: posted,
      category: "field",
      varietalId: "",
      valveId: "",
    }] : [],
  };
  return (
    <>
      <DataBackupTap>
      <DataLanding
        doc={hoursDoc}
        fields={props.fields}
        settings={props.settings}
        today={today}
        zone={props.zone}
        onActive={props.onActive}
        onInfoField={() => props.go({ name: "fieldedit", from: "data" })}
        onInfoVarietal={(id) => props.go({ name: "varietal", id, seg: "details", from: "data" })}
        onValve={(id) => props.go({ name: "valve", id, from: "data" })}
        onAddValve={props.onAddValve ?? (() => props.go({ name: "newvalve", back: "hub" }))}
        onAddVarietal={props.onAddVarietal ?? (() => props.go({ name: "newvar", back: "hub" }))}
        onPostLabor={(varietalId) => { setPost({ varietalId: varietalId || undefined }); setPostOpen(true); }}
        onOpenLabor={() => props.go({ name: "labor" })}
        onOpenLaborEntry={(id) => { setPost({ entryId: id }); setPostOpen(true); }}
        onOpenRun={(valveId) => props.go({ name: "valve", id: valveId, from: "data", seg: "Runs" })}
        onOpenIssue={(id) => setPickedIssue(id)}
        onOpenHarvest={(varietalId, id) => props.go({ name: "harvest", varietalId, id, from: "data" })}
        onOpenValves={() => props.go({ name: "valves" })}
        onOpenExport={(scopeId) => props.onOpenExport?.(scopeId)}
        dataView={props.dataView}
        compareYear={props.compareYear}
        onDataView={props.onDataView}
        onCommit={props.onCommit}
        onSettings={props.onSettings}
        gdd={doc.weatherBook ? gddReport(props.days, doc.weatherBook, today, 12) : null}
        footer={props.footer}
        labor={doc.labor}
        onOpenPlan={props.onOpenPlan}
        onOpenWaterPlan={props.onOpenWaterPlan}
        onShowOnMap={props.onShowOnMap}
        onPast={props.onPast}
        editor={!!props.editor && !props.historyLocked}
        signedIn={props.signedIn}
      />
      </DataBackupTap>
      {post != null ? (
        <div hidden={!postOpen} style={postOpen ? undefined : { display: "none" }}>
        <HoursForm
          doc={doc}
          today={today}
          editor={!!props.editor && !props.historyLocked}
          signedIn={props.signedIn}
          personName={props.userName}
          entryId={post.entryId}
          varietalId={post.varietalId}
          issueId={post.issueId}
          initialCategory={post.category}
          initialTask={post.task}
          initialValveId={post.valveId}
          boxCells={props.boxCells}
          sheetOpen={postOpen}
          onBack={() => setPostOpen(false)}
          onSaved={() => { setPost(null); setPostOpen(false); }}
          onCommit={props.onCommit}
        />
        </div>
      ) : null}
      {(() => {
        const issue = pickedIssue ? doc.scouts.find((item) => item.id === pickedIssue) ?? null : null;
        if (!issue) return null;
        const resolved = Boolean(issue.resolvedAt) || (issue.kind === "replant" && issue.replant === "done");
        return (
          <IssueSheet
            doc={doc}
            issue={issue}
            today={today}
            editor={!!props.editor && !props.historyLocked}
            signedIn={props.signedIn}
            readOnly={resolved}
            onClose={() => setPickedIssue(null)}
            onCommit={props.onCommit}
            onReopen={(prev) => setReopenBanner({ id: issue.id, prev })}
            onDeleted={(gone) => setDeletedIssue(gone)}
            onShowOnMap={props.onShowOnMap ? (keys) => {
              if (keys.length > 0) props.onShowOnMap?.(keys);
              else if (!resolved) props.onOpenMap?.();
            } : undefined}
          />
        );
      })()}
      {deletedIssue ? (
        <FinishToast
          projectId={deletedIssue.id}
          tone="bar"
          label={`${issueTitle(deletedIssue)} deleted`}
          onUndo={(id) => {
            if (deletedIssue.id === id) {
              props.onCommit({
                id: crypto.randomUUID(),
                fieldId: doc.id,
                type: "scout.upsert",
                baseVersion: doc.version,
                log: deletedIssue,
              });
            }
            setDeletedIssue(null);
          }}
          onExpire={() => setDeletedIssue(null)}
        />
      ) : null}
      {reopenBanner ? (
        <FinishToast
          projectId={reopenBanner.id}
          tone="bar"
          label="Issue reopened"
          onUndo={(id) => {
            const current = doc.scouts.find((item) => item.id === id);
            if (current && reopenBanner.id === id) restoreResolved(doc, current, reopenBanner.prev, props.onCommit);
            setReopenBanner(null);
          }}
          onExpire={() => setReopenBanner(null)}
        />
      ) : null}
    </>
  );
}
