import type { Nutrient } from "@/lib/field/budget";

/** Live Data page element mark: rounded-square outline, symbol inside. */
export const ELEMENT_COLOR: Record<Nutrient, string> = {
  N: "#3E9A62",
  P: "#E07A3A",
  K: "#7B61C9",
  Ca: "#C4A46A",
  Mg: "#7FA36B",
  S: "#E0B84C",
  Zn: "#4C8FE8",
  B: "#9A6BD0",
  Mn: "#C47A8A",
  Fe: "#C45A4A",
  Cu: "#D08A4C",
};

export function ElementMark(props: { nutrient: Nutrient }) {
  return (
    <i className="el-mark" style={{ color: ELEMENT_COLOR[props.nutrient] }}>
      {props.nutrient}
    </i>
  );
}

/** Circular outline used on soil check results and soil sample review. */
export function NutrientBadge(props: { nutrient: string }) {
  const color = ELEMENT_COLOR[props.nutrient as Nutrient] ?? "#C4A574";
  const letters = props.nutrient.length <= 2 ? props.nutrient : props.nutrient.slice(0, 2);
  return (
    <i
      className="nutrient-badge"
      aria-hidden="true"
      style={{
        boxSizing: "border-box",
        width: 32,
        height: 32,
        borderRadius: 999,
        border: `1.5px solid ${color}`,
        color,
        display: "inline-grid",
        placeItems: "center",
        flexShrink: 0,
        fontStyle: "normal",
        fontWeight: 650,
        fontSize: letters.length > 1 ? 12 : 15,
        lineHeight: 1,
        background: "transparent",
      }}
    >
      {letters}
    </i>
  );
}

export function ElementGroup(props: { children: string }) {
  return <h3 className="el-group">{props.children}</h3>;
}
