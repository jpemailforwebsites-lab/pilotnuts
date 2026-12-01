export type DatabaseLive = "permanent" | "temporary";

export type HealthBody = {
  ok: boolean;
  db: "up" | "down";
  /** permanent = the configured database. temporary = the in-memory fallback. */
  database: DatabaseLive;
  sha: string;
  source: string;
  builtAt: string;
  migrations: string[];
};

/** Neon is the permanent database. PGLite is the temporary in-memory one. */
export function databaseLive(source: "neon" | "pglite"): DatabaseLive {
  return source === "neon" ? "permanent" : "temporary";
}

export function healthPayload(input: {
  db: "up" | "down";
  database: DatabaseLive;
  sha: string;
  source: string;
  builtAt: string;
  migrations: string[];
}): HealthBody {
  const sha = input.sha.trim();
  const source = input.source.trim();
  const builtAt = input.builtAt.trim();
  if (!sha || !source || !builtAt) throw new Error("Build stamp is missing");
  if (input.database !== "permanent" && input.database !== "temporary") throw new Error("Database is missing");
  return {
    ok: input.db === "up",
    db: input.db,
    database: input.database,
    sha,
    source,
    builtAt,
    migrations: [...input.migrations],
  };
}

export function signInToSaveBody(): { error: "Sign in to save" } {
  return { error: "Sign in to save" };
}

export function signInToSaveResponse(): Response {
  return new Response(JSON.stringify(signInToSaveBody()), {
    status: 401,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}
