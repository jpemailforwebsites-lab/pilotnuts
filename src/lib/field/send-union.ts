import { droppedIdSet, omitDropped } from "./doc.ts";
import type { FieldDoc, Op } from "./types.ts";

type Row = { id: string };

/** Keep every id. The same id stays one row and is never added into the other. */
export function unionSends<T extends Row>(kept: readonly T[] | undefined, extra: readonly T[] | undefined): T[] {
  const map = new Map<string, T>();
  for (const row of kept ?? []) {
    if (row?.id) map.set(row.id, row);
  }
  for (const row of extra ?? []) {
    if (!row?.id || map.has(row.id)) continue;
    map.set(row.id, row);
  }
  return [...map.values()];
}

function droppedIds(local: FieldDoc, remote: FieldDoc): Set<string> {
  return new Set<string>([...droppedIdSet(local), ...droppedIdSet(remote)]);
}

/**
 * Both devices' sends stay. prefer "remote" keeps the server row when the id
 * already exists. prefer "local" keeps an edit that has not been uploaded yet.
 * A 1 lb send and another 1 lb send stay two rows. They are not folded into 2 lb.
 */
export function mergeFieldLogs(local: FieldDoc, remote: FieldDoc, prefer: "local" | "remote" = "remote"): FieldDoc {
  const shell = prefer === "local" ? local : remote;
  const extra = prefer === "local" ? remote : local;
  const dropped = droppedIds(local, remote);
  const droppedSends = unionSends(remote.droppedSends, local.droppedSends);
  const next: FieldDoc = {
    ...shell,
    fertilizers: omitDropped(unionSends(shell.fertilizers, extra.fertilizers), dropped),
    sprays: omitDropped(unionSends(shell.sprays, extra.sprays), dropped),
  };
  if (droppedSends.length) next.droppedSends = droppedSends;
  else delete next.droppedSends;
  return next;
}

/** Local sends the server copy does not have. Stable ids so a repeat pull does not queue duplicates. */
export function sendOpsMissingOnServer(local: FieldDoc, remote: FieldDoc | null): Op[] {
  const dropped = new Set<string>([...droppedIdSet(local), ...(remote ? droppedIdSet(remote) : [])]);
  const remoteFert = new Set((remote?.fertilizers ?? []).map((row) => row.id));
  const remoteSpray = new Set((remote?.sprays ?? []).map((row) => row.id));
  const version = remote?.version ?? local.version;
  const ops: Op[] = [];
  for (const entry of local.fertilizers ?? []) {
    if (!entry?.id || dropped.has(entry.id) || remoteFert.has(entry.id)) continue;
    if (entry.eventId && dropped.has(entry.eventId)) continue;
    ops.push({
      id: `sync-fert-${entry.id}`.slice(0, 80),
      fieldId: local.id,
      type: "fert.upsert",
      entry,
      baseVersion: version,
    });
  }
  for (const spray of local.sprays ?? []) {
    if (!spray?.id || dropped.has(spray.id) || remoteSpray.has(spray.id)) continue;
    if (spray.eventId && dropped.has(spray.eventId)) continue;
    ops.push({
      id: `sync-spray-${spray.id}`.slice(0, 80),
      fieldId: local.id,
      type: "spray.upsert",
      spray,
      baseVersion: version,
    });
  }
  return ops;
}
