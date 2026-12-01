import React from "react";
interface Props { tab: string; children: React.ReactNode; }
interface State { error: Error | null; }
export class TabErrorBoundary extends React.Component<Props, State> {
  state: State = { error: null };
  static getDerivedStateFromError(error: Error): State {
    return { error };
  }
  componentDidCatch(error: Error) {
    const log = JSON.parse(localStorage.getItem("farm.error.log") || "[]");
    log.push({ tab: this.props.tab, message: error.message, at: new Date().toISOString() });
    localStorage.setItem("farm.error.log", JSON.stringify(log.slice(-50)));
  }
  render() {
    if (this.state.error) {
      return (
        <div className="page" style={{ padding: 16 }}>
          <h2>Something went wrong in {this.props.tab}</h2>
          <p className="t-caption">{this.state.error.message}</p>
          <button type="button" onClick={() => this.setState({ error: null })}>Retry</button>
        </div>
      );
    }
    return this.props.children;
  }
}
