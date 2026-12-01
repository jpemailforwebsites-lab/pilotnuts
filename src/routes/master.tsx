import { createFileRoute } from "@tanstack/react-router";
import { getMasterFarms, getMasterTotals } from "@/lib/master/master-fns";
import { MasterPage } from "@/components/master/MasterPage";

export const Route = createFileRoute("/master")({
  loader: async () => {
    const totals = await getMasterTotals();
    const farms = await getMasterFarms();
    return { totals, farms };
  },
  head: () => ({ meta: [{ name: "robots", content: "noindex, nofollow" }] }),
  component: MasterRoute,
});

function MasterRoute() {
  const data = Route.useLoaderData();
  return <MasterPage totals={data.totals} farms={data.farms} />;
}
