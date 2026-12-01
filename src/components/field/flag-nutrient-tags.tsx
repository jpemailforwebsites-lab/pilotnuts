import { NUTRIENT_TAG_KEYS, type NutrientTag } from "@/lib/field/flag-walk";
import { ELEMENT_COLOR } from "./element-mark";

const TAG_COLOR: Record<NutrientTag, string> = {
  N: ELEMENT_COLOR.N,
  P: ELEMENT_COLOR.P,
  K: ELEMENT_COLOR.K,
  Mg: ELEMENT_COLOR.Mg,
  B: ELEMENT_COLOR.B,
  Zn: ELEMENT_COLOR.Zn,
  Fe: ELEMENT_COLOR.Fe,
  "?": "#9aa696",
};

export function FlagTagChips(props: { tags: readonly string[]; size?: "sm" | "md" }) {
  const size = props.size ?? "sm";
  return (
    <span className={size === "md" ? "flag-chips is-md" : "flag-chips"}>
      {props.tags.map((tag) => (
        <i
          key={tag}
          className="flag-chip is-display"
          style={{ color: TAG_COLOR[tag as NutrientTag] ?? TAG_COLOR["?"] }}
        >
          {tag}
        </i>
      ))}
    </span>
  );
}

export function FlagTagPicker(props: {
  selected: readonly string[];
  onToggle: (tag: string) => void;
}) {
  const set = new Set(props.selected);
  return (
    <div className="flag-chips is-picker">
      {NUTRIENT_TAG_KEYS.map((tag) => {
        const on = set.has(tag);
        return (
          <button
            key={tag}
            type="button"
            className={on ? "flag-chip is-picked" : "flag-chip"}
            style={{ color: TAG_COLOR[tag] }}
            onClick={() => props.onToggle(tag)}
            aria-pressed={on}
          >
            {tag}
          </button>
        );
      })}
    </div>
  );
}
