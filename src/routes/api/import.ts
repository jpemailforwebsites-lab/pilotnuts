import { createFileRoute } from "@tanstack/react-router";
import { importFieldResponse } from "@/lib/field/transfer.server";

export const Route = createFileRoute("/api/import")({
  server: {
    handlers: {
      GET: ({ request }) => importFieldResponse(request),
      POST: ({ request }) => importFieldResponse(request),
    },
  },
});
