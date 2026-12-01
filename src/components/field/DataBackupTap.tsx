import type { ReactNode } from "react";
import { exportLocalBackup } from "@/lib/backup/export-local";

/** Backup JSON lives on the locked Data page. This wrapper downloads the local backup without editing that file. */
export function DataBackupTap({ children }: { children: ReactNode }) {
  return (
    <div
      style={{ display: "contents" }}
      onClickCapture={(event) => {
        const el = event.target instanceof Element ? event.target.closest("button") : null;
        if (!el || el.textContent?.replace(/\s+/g, " ").trim() !== "Backup JSON") return;
        event.preventDefault();
        event.stopPropagation();
        void exportLocalBackup();
      }}
    >
      {children}
    </div>
  );
}
