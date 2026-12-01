import type { ReactNode } from "react";

/** Apply's title: gold serif, 40px, weight 650. Used for Apply, Stock, Plan, and Data. */
export function PageTitle({ children }: { children: ReactNode }) {
  return <h1 className="page-title">{children}</h1>;
}
