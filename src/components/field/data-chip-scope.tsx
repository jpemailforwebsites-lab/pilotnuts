import { createContext, useCallback, useContext, useMemo, useSyncExternalStore, type ReactNode } from "react";
import type { FieldDoc } from "@/lib/field/types";
import { readDataScope, subscribeDataScope, writeDataScope } from "./data-landing";
import { VarietalChips } from "./varietal-chips";

type ChipRoute = {
  name: string;
  id?: string;
  seg?: string;
  from?: string;
  varietalId?: string;
};

type Api = {
  doc: FieldDoc;
  selected: string;
  onSelect: (id: string) => void;
  /** Varietal setup has no Whole field chip. Every other Data page leads with it. */
  whole: "start" | "none";
};

const Ctx = createContext<Api | null>(null);

export function useDataChips(): Api | null {
  return useContext(Ctx);
}

/** The Data chip row. Renders nothing off the Data tab. */
export function DataChipRow() {
  const api = useContext(Ctx);
  if (!api) return null;
  return <VarietalChips doc={api.doc} mode="single" selected={api.selected} onSelect={api.onSelect} whole={api.whole} />;
}

/** Shared Data scope for every Data sub-page. Home and Plan never mount this. */
export function DataChipHost(props: {
  doc: FieldDoc;
  route: ChipRoute;
  go: (route: ChipRoute) => void;
  children: ReactNode;
}) {
  const scope = useSyncExternalStore(subscribeDataScope, () => readDataScope(props.doc.id), () => "field");
  const route = props.route;
  const go = props.go;
  const docId = props.doc.id;
  const onSelect = useCallback((id: string) => {
    if (route.name === "varietal") {
      if (id === "field") {
        writeDataScope(docId, "field");
        go({ name: "fieldedit", from: "data" });
        return;
      }
      writeDataScope(docId, id);
      if (id !== route.id) go({ name: "varietal", id, seg: route.seg || "details", from: route.from });
      return;
    }
    if (route.name === "sample" || route.name === "harvest" || route.name === "stage") {
      writeDataScope(docId, id);
      if (id === "field") {
        go({ name: "fieldedit", from: "data" });
        return;
      }
      if (id === route.varietalId) return;
      if (route.name === "stage") go({ name: "varietal", id, seg: "stages", from: "data" });
      else if (route.name === "sample") go({ name: "varietal", id, seg: "crop", from: "data" });
      else go({ name: "harvest", varietalId: id, from: "data" });
      return;
    }
    writeDataScope(docId, id);
  }, [route.name, route.id, route.seg, route.from, route.varietalId, go, docId]);
  const selected = route.name === "varietal"
    ? (route.id || scope)
    : (route.name === "sample" || route.name === "harvest" || route.name === "stage")
      ? (route.varietalId || scope)
      : scope;
  const whole: "start" | "none" = route.name === "varietal" ? "none" : "start";
  const value = useMemo(() => ({ doc: props.doc, selected, onSelect, whole }), [props.doc, selected, onSelect, whole]);
  return <Ctx.Provider value={value}>{props.children}</Ctx.Provider>;
}
