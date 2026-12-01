import { createFileRoute } from "@tanstack/react-router";
import { exportFieldResponse } from "@/lib/field/transfer.server";

export const Route = createFileRoute("/api/export")({
  server: {
    handlers: {
      GET: ({ request }) => exportFieldResponse(request),
      POST: ({ request }) => exportFieldResponse(request),
    },
  },
});
