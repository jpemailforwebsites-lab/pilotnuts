import { createFileRoute } from "@tanstack/react-router";
import { labReadResponse } from "@/lib/field/lab-read.server";

export const Route = createFileRoute("/api/lab-read")({
  server: {
    handlers: {
      POST: ({ request }) => labReadResponse(request),
    },
  },
});
