import { createFileRoute } from "@tanstack/react-router";
import { terravineAnalysisResponse } from "@/lib/field/terravine-analysis.server";

export const Route = createFileRoute("/api/terravine-analysis")({
  server: {
    handlers: {
      POST: ({ request }) => terravineAnalysisResponse(request),
    },
  },
});
