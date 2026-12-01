import { createFileRoute } from "@tanstack/react-router";
import { testSignInResponse } from "@/lib/field/test-sign-in.server";

export const Route = createFileRoute("/api/test-sign-in")({
  server: {
    handlers: {
      GET: ({ request }) => testSignInResponse(request),
      POST: ({ request }) => testSignInResponse(request),
    },
  },
});
