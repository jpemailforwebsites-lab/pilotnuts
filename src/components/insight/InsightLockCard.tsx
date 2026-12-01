import { useState } from "react";
import { InsightSignupSheet } from "./InsightSignupSheet";

/** Overlay card for locked Insight rows. Tap opens the sign-up sheet; blur stays until Sign up. */
export function InsightLockCard(props: { onUnlock: () => void }) {
  const [sheetOpen, setSheetOpen] = useState(false);
  return (
    <>
      <aside className="insight-lock-card" role="region" aria-label="Unlock Insight">
        <div className="insight-lock-head">
          <span className="insight-lock-icon" aria-hidden="true">🔒</span>
          <span>Unlock Insight to see everything.</span>
        </div>
        <button type="button" className="insight-lock-btn" onClick={() => setSheetOpen(true)}>
          Tap here to unlock
        </button>
      </aside>
      <InsightSignupSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        onSignup={() => {
          setSheetOpen(false);
          props.onUnlock();
        }}
      />
    </>
  );
}
