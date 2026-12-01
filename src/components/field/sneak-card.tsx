import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

/** Compact free-tier card. Portaled so the page scroll does not clip it. Sits above the dock. */
export function SneakCard(props: { title: string; body: string; onDismiss: () => void }) {
  const [node, setNode] = useState<HTMLElement | null>(null);
  useEffect(() => { setNode(document.body); }, []);
  if (!node) return null;
  return createPortal(
    <aside className="sneak-card" role="region" aria-label={props.title}>
      <h2>{props.title}</h2>
      <p>{props.body}</p>
      <button type="button" className="sneak-upgrade">Upgrade</button>
      <button type="button" className="sneak-later" onClick={props.onDismiss}>Not now</button>
    </aside>,
    node,
  );
}
