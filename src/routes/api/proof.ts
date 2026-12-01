import { createFileRoute } from "@tanstack/react-router";
import { proofResponse } from "@/lib/field/proof.server";

export const Route = createFileRoute("/api/proof")({
  server: {
    handlers: {
      GET: ({ request }) => proofResponse(request),
    },
  },
});
