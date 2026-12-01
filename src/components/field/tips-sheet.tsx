import { useState, type ReactNode } from "react";
import {
  AlignJustify,
  ArrowLeftRight,
  Calendar,
  Clipboard,
  CloudSun,
  Download,
  Droplets,
  List,
  Package,
  PackageMinus,
  PackagePlus,
  Plus,
  Send,
  StepForward,
  Tag,
  type LucideIcon,
} from "lucide-react";
import { Sheet } from "./panels";

export type FieldTip = {
  id: string;
  icon:
    | "rows"
    | "list"
    | "arrows"
    | "cloud"
    | "clipboard"
    | "plus"
    | "package-plus"
    | "droplets"
    | "package-minus"
    | "package"
    | "send"
    | "tag"
    | "forward"
    | "calendar"
    | "download";
  title: string;
  body: ReactNode;
};

const ICONS: Record<FieldTip["icon"], LucideIcon> = {
  rows: AlignJustify,
  list: List,
  arrows: ArrowLeftRight,
  cloud: CloudSun,
  clipboard: Clipboard,
  plus: Plus,
  "package-plus": PackagePlus,
  droplets: Droplets,
  "package-minus": PackageMinus,
  package: Package,
  send: Send,
  tag: Tag,
  forward: StepForward,
  calendar: Calendar,
  download: Download,
};

/** All tip copy lives here. */
export const NEW_FIELD_TIPS: readonly FieldTip[] = [
  {
    id: "quick",
    icon: "rows",
    title: "Quick rows",
    body: "Number of rows and your longest row. Best for a square block.",
  },
  {
    id: "count",
    icon: "list",
    title: "Count each row",
    body: "Rows uneven? Type the vines in each row instead.",
  },
  {
    id: "short",
    icon: "arrows",
    title: "Short rows, after",
    body: <>Fix them on the map with <b>Move row ends</b>.</>,
  },
];

export const HOME_TIPS: readonly FieldTip[] = [
  {
    id: "weather",
    icon: "cloud",
    title: "Weather",
    body: "A station runs the water math. A ZIP is a heads-up only. Set either in Field setup.",
  },
  {
    id: "board",
    icon: "clipboard",
    title: "The board",
    body: "Projects and issues stay here until they're done.",
  },
  {
    id: "post",
    icon: "plus",
    title: "Post with +",
    body: "Post labor, an issue or a project. An issue can be pinned to a vine.",
  },
];

export const STOCK_TIPS: readonly FieldTip[] = [
  {
    id: "add",
    icon: "package-plus",
    title: "+ Receive",
    body: "Search the sample catalog or enter your own product.",
  },
  {
    id: "used",
    icon: "droplets",
    title: "Used in Apply",
    body: "Load stock in Apply picks from these bottles.",
  },
  {
    id: "sends",
    icon: "package-minus",
    title: "Sends take from it",
    body: "Each send in Apply takes the amount off the bottle.",
  },
];

export const APPLY_TIPS: readonly FieldTip[] = [
  {
    id: "how",
    icon: "droplets",
    title: "Pick how it goes on",
    body: "Fertigation, Broadcast or Foliar, then the varietal and stage.",
  },
  {
    id: "load",
    icon: "package",
    title: "Load from Stock",
    body: "Load stock adds a bottle. The budget shows the pending change before you send.",
  },
  {
    id: "send",
    icon: "send",
    title: "Send",
    body: "Takes it from Stock, counts it as Applied on Plan and logs it in Data.",
  },
];

export const PLAN_TIPS: readonly FieldTip[] = [
  {
    id: "budget",
    icon: "list",
    title: "Season budget",
    body: "Planned, Applied and Left for each nutrient. Pick Whole field or a varietal.",
  },
  {
    id: "default",
    icon: "tag",
    title: "default",
    body: "Crop says numbers are a starting point. A test or your own target replaces them.",
  },
  {
    id: "advance",
    icon: "forward",
    title: "Advance",
    body: "On Plan. Moves the block to its next stage. Block age is set on the varietal.",
  },
];

export const DATA_TIPS: readonly FieldTip[] = [
  {
    id: "log",
    icon: "list",
    title: "The log",
    body: "Every send, labor post, water test and harvest lands here.",
  },
  {
    id: "seasons",
    icon: "calendar",
    title: "Seasons",
    body: "Pick a season, or compare it with another.",
  },
  {
    id: "export",
    icon: "download",
    title: "Export",
    body: "Save the log as a CSV from the top right.",
  },
];

export function TipsSheet({
  title,
  tips,
  onClose,
}: {
  title: string;
  tips: readonly FieldTip[];
  onClose: () => void;
}) {
  const shown = tips.slice(0, 3);
  return (
    <Sheet
      title={title}
      aside={<span className="nf-tips-k">tips</span>}
      onClose={onClose}
      footer={<button type="button" className="btn btn-ghost btn-lg" onClick={onClose}>Back</button>}
    >
      <ul className="nf-tips">
        {shown.map((tip) => {
          const Icon = ICONS[tip.icon];
          return (
            <li key={tip.id}>
              <i className="nf-ico" aria-hidden="true"><Icon size={18} /></i>
              <span>
                <b>{tip.title}</b>
                <small>{tip.body}</small>
              </span>
            </li>
          );
        })}
      </ul>
    </Sheet>
  );
}

/** Tap-only help. Starts closed. Writes nothing. */
export function TipsButton({ tab, tips }: { tab: string; tips: readonly FieldTip[] }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="tab-help-slot">
      <button type="button" className="tab-help" aria-label={`${tab} tips`} onClick={() => setOpen(true)}>?</button>
      {open ? <TipsSheet title={tab} tips={tips} onClose={() => setOpen(false)} /> : null}
    </span>
  );
}
