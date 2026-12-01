import React from "react";
const stroke = "#C4A035";
export function JarIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke={stroke} strokeWidth="1.5">
      <rect x="7" y="4" width="10" height="3" rx="1" />
      <path d="M8 7v13a2 2 0 0 0 2 2h4a2 2 0 0 0 2-2V7" />
    </svg>
  );
}
export function ClockIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke={stroke} strokeWidth="1.5">
      <circle cx="12" cy="12" r="8" />
      <path d="M12 8v4l3 2" />
    </svg>
  );
}
export function DropIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke={stroke} strokeWidth="1.5">
      <path d="M12 3s6 7 6 11a6 6 0 0 1-12 0c0-4 6-11 6-11z" />
    </svg>
  );
}
export function FlaskIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke={stroke} strokeWidth="1.5">
      <path d="M9 3h6M10 3v6L5 20a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2L14 9V3" />
    </svg>
  );
}
export function BoxIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke={stroke} strokeWidth="1.5">
      <rect x="4" y="4" width="16" height="16" rx="2" />
      <path d="M4 9h16M9 9v11" />
    </svg>
  );
}
export function CameraIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke={stroke} strokeWidth="1.5">
      <path d="M4 8h3l2-2h6l2 2h3v12H4z" />
      <circle cx="12" cy="13" r="3" />
    </svg>
  );
}
export function LeafIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke={stroke} strokeWidth="1.5">
      <path d="M5 19c8 0 14-6 14-14-8 0-14 6-14 14z" />
      <path d="M5 19c4-4 8-6 14-6" />
    </svg>
  );
}
export function MeterIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke={stroke} strokeWidth="1.5">
      <rect x="4" y="6" width="16" height="12" rx="2" />
      <path d="M8 12h2M14 10v4" />
    </svg>
  );
}
export function ScaleIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke={stroke} strokeWidth="1.5">
      <path d="M12 3v18M4 8h16M6 8l-2 6h4l-2-6M18 8l-2 6h4l-2-6" />
    </svg>
  );
}
export const ICONS: Record<string, React.FC> = {
  jar: JarIcon,
  ecph: ClockIcon,
  infil: DropIcon,
  slake: FlaskIcon,
  fizz: FlaskIcon,
  kit: BoxIcon,
  worm: LeafIcon,
  color: CameraIcon,
  labtex: FlaskIcon,
  labrep: BoxIcon,
  aiphoto: CameraIcon,
  bloom: LeafIcon,
  petiole: LeafIcon,
  nitrate: MeterIcon,
  prune: LeafIcon,
  vigor: LeafIcon,
  yield: ScaleIcon,
};
