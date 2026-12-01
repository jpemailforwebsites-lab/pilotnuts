/** Numbered valve mark. No fill — color stays on varietals and the map overlay. */
export function ValveMarker(props: { n: number }) {
  return (
    <span className="vm" aria-hidden="true">
      <span>{props.n}</span>
      <i />
    </span>
  );
}
