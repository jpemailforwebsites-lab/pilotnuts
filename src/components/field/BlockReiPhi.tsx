interface Props {
  reiUntil: string | null;
  phiUntil: string | null;
  now?: Date;
  /** Field-zone calendar day (YYYY-MM-DD). Falls back to the UTC date of `now`. */
  today?: string;
}

export function BlockReiPhi({ reiUntil, phiUntil, now = new Date(), today }: Props) {
  const reiActive = reiUntil ? new Date(reiUntil) > now : false;
  const day = today ?? now.toISOString().slice(0, 10);
  const phiActive = phiUntil ? phiUntil > day : false;
  if (!reiActive && !phiActive) return null;
  const reiLine = reiActive ? `REI until ${new Date(reiUntil as string).toLocaleString()}` : reiUntil ? null : "REI not set";
  const phiLine = phiActive ? `PHI clear ${phiUntil}` : phiUntil ? null : "PHI not set";
  return (
    <div className="block-flags" style={{ fontSize: 12, color: "#C4A035", display: "flex", gap: 8, flexWrap: "wrap" }}>
      {reiLine ? <span>{reiLine}</span> : null}
      {phiLine ? <span>{phiLine}</span> : null}
    </div>
  );
}
