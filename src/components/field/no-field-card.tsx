import { useState } from "react";
import { CircleHelp } from "lucide-react";
import { NEW_FIELD_TIPS, TipsSheet } from "./tips-sheet";

export function EmptySignIn({ signedIn }: { signedIn?: boolean }) {
  if (signedIn) return null;
  return (
    <p className="empty-signin">
      Already use FieldView?{" "}
      <button type="button" className="text-btn" onClick={() => { window.location.assign("/login"); }}>Sign in</button>
      {" "}to load your fields.
    </p>
  );
}

export function NoFieldCard({ onNew, signedIn }: { onNew: () => void; signedIn?: boolean }) {
  const [tips, setTips] = useState(false);
  return (
    <article className="fx-card nf-empty">
      <button type="button" className="nf-help" aria-label="New field tips" onClick={() => setTips(true)}>
        <CircleHelp size={18} />
      </button>
      <h3>No field yet</h3>
      <p>Start by mapping your rows.</p>
      <button type="button" className="btn btn-primary btn-lg" onClick={onNew}>+ New field</button>
      <EmptySignIn signedIn={signedIn} />
      {tips ? <TipsSheet title="New field" tips={NEW_FIELD_TIPS} onClose={() => setTips(false)} /> : null}
    </article>
  );
}