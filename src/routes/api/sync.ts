import { createFileRoute } from "@tanstack/react-router";
import { acceptSync, type SeenRow } from "@/lib/sync/accept";
import type { AuditEntry } from "@/lib/db/audit";

const seen = new Map<string, SeenRow>();
const audit: AuditEntry[] = [];

export const Route = createFileRoute("/api/sync")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        let body: unknown;
        try {
          body = await request.json();
        } catch {
          return Response.json({ ok: false }, { status: 400 });
        }
        if (!body || typeof body !== "object") return Response.json({ ok: false }, { status: 400 });
        try {
          const result = acceptSync(body, seen, audit);
          return Response.json(result.body, { status: result.status });
        } catch {
          return Response.json({ ok: false }, { status: 500 });
        }
      },
    },
  },
});
