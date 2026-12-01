import { createFileRoute } from "@tanstack/react-router";
import { healthResponse } from "@/lib/farm-status.server";

export const Route = createFileRoute("/api/health")({
  server: {
    handlers: {
      GET: () => healthResponse(),
    },
  },
});
