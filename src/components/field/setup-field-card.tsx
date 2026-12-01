import { PageTitle } from "./page-title";
import { EmptySignIn } from "./no-field-card";

/** The Plan empty state. Apply and Data use this same card. The Field map card is separate. */
export function SetupFieldCard(props: { title: string; onNewField?: () => void; signedIn?: boolean }) {
  return (
    <section className="sp-page" aria-label={props.title}>
      <header className="sp-head">
        <PageTitle>{props.title}</PageTitle>
      </header>
      <article className="sp-card empty-card">
        <h2 className="empty-title">No field yet</h2>
        <p>Start by mapping your rows on the Field tab.</p>
        <button type="button" className="btn btn-primary btn-lg" onClick={props.onNewField}>Set up field</button>
        <EmptySignIn signedIn={props.signedIn} />
      </article>
    </section>
  );
}