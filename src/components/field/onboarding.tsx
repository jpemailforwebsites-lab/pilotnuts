export function OnboardingScreen(props: {
  email: string;
  onNewField: () => void;
  onImport: () => void;
}) {
  return (
    <section className="ob-screen" aria-label="Add your first field">
      <div className="ob-body">
        {props.email ? <p className="ob-email">{props.email}</p> : null}
        <h1 className="ob-title">TerraVine</h1>
        <p className="ob-sub">Add your first field</p>
        <button type="button" className="ob-btn" onClick={props.onNewField}>New field</button>
        <button type="button" className="ob-btn" onClick={props.onImport}>Import field</button>
        <p className="ob-note">Import does not require a field first</p>
      </div>
    </section>
  );
}
