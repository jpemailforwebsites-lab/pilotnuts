import React from "react";
export interface ProjectCard {
  id: string;
  title: string;
  zone: string;
  status: string;
  elapsed?: string;
  progress?: string;
  onTap: () => void;
}
interface Props {
  projects: ProjectCard[];
  onPostLabor: (id: string) => void;
  onFinish: (id: string) => void;
}
export function HomeProjects({ projects, onPostLabor, onFinish }: Props) {
  if (projects.length === 0) return null;
  return (
    <section aria-label="Current projects" style={{ padding: "0 16px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
        <h2 style={{ margin: 0, fontSize: 13, letterSpacing: 1, color: "#C4A035" }}>CURRENT PROJECTS · {projects.length}</h2>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
        {projects.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={p.onTap}
            style={{ textAlign: "left", background: "#0E0D0B", border: "1px solid #2a2a28", borderRadius: 14, padding: 12, color: "inherit" }}
          >
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <strong>{p.title}</strong>
              {p.progress ? <span style={{ fontSize: 12, color: "#9caf88" }}>{p.progress}</span> : null}
              {p.elapsed ? <span style={{ fontSize: 12, color: "#9caf88" }}>{p.elapsed}</span> : null}
            </div>
            <div style={{ fontSize: 12, color: "#9caf88", marginTop: 4 }}>{p.zone}</div>
            <div style={{ fontSize: 12, color: "#9caf88" }}>{p.status}</div>
            <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
              <span onClick={(e) => { e.stopPropagation(); onPostLabor(p.id); }} style={{ fontSize: 11, border: "1px solid #C4A035", borderRadius: 10, padding: "2px 8px", color: "#C4A035" }}>+ Post labor</span>
              <span onClick={(e) => { e.stopPropagation(); onFinish(p.id); }} style={{ fontSize: 11, border: "1px solid #3D9A55", borderRadius: 10, padding: "2px 8px", color: "#3D9A55" }}>✓ Finish</span>
            </div>
          </button>
        ))}
      </div>
      <p style={{ fontSize: 11, color: "#9caf88", marginTop: 8 }}>Soil tests sit in Projects like labor — tap a card for steps. Sample data only.</p>
    </section>
  );
}
