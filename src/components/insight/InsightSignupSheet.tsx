import { useState } from "react";

/** Bottom sheet for Insight sign-up. Matches the approved mock. */
export function InsightSignupSheet(props: { open: boolean; onClose: () => void; onSignup: () => void }) {
  const [plan, setPlan] = useState<"full" | "mid">("full");
  if (!props.open) return null;
  return (
    <div className="insight-signup-scrim" onClick={props.onClose}>
      <div className="insight-signup-sheet" role="dialog" aria-label="Insight" onClick={(e) => e.stopPropagation()}>
        <div className="insight-signup-grab" />
        <div className="insight-signup-head">
          <h2>Insight</h2>
          <button type="button" className="insight-signup-close" aria-label="Close" onClick={props.onClose}>×</button>
        </div>
        <p className="insight-signup-sub">See every nutrient on Apply and Plan.</p>
        <div className="insight-signup-options">
          <button type="button" className={plan === "full" ? "insight-signup-opt is-selected" : "insight-signup-opt"} onClick={() => setPlan("full")}>
            <div>
              <b>Full season</b>
              <span>Whole season</span>
            </div>
            <b>$500</b>
          </button>
          <button type="button" className={plan === "mid" ? "insight-signup-opt is-selected" : "insight-signup-opt"} onClick={() => setPlan("mid")}>
            <div>
              <b>Mid-season</b>
              <span>Join mid-season</span>
            </div>
            <b>$300</b>
          </button>
        </div>
        <button type="button" className="insight-signup-btn" onClick={props.onSignup}>Sign up</button>
      </div>
    </div>
  );
}
