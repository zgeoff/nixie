import type { V1ServerRow } from './read-v1-servers.ts';

interface PlannedServer {
  readonly name: string;
  readonly url: string;
  readonly within: string | null;
  readonly about: string | null;
  readonly clientID: string;
  readonly scopes: readonly string[];
  readonly atMs: number;
}

export interface ServerPlan {
  readonly servers: readonly PlannedServer[];

  // Each v1 row that doesn't come over, with the reason.
  readonly leftOut: readonly { readonly name: string; readonly reason: string }[];
}

interface ServerFacts {
  readonly descriptions: ReadonlyMap<string, string>;

  // Whether a part of nixie has the name, which a server can't share.
  readonly isUsedName: (name: string) => boolean;

  // When v1 last ran, for a row whose record is gone.
  readonly headAtMs: number;
}

// Sorts v1's servers into those that come over and those that don't. One that you never let v1 add,
// or that you took out of its config, has nothing to bring.
export function collectServerPlan(rows: readonly V1ServerRow[], facts: ServerFacts): ServerPlan {
  const servers: PlannedServer[] = [];
  const leftOut: { name: string; reason: string }[] = [];

  for (const row of rows) {
    const name = row.server_id;

    if (row.state !== 'added' || row.url === null || row.client_id === null) {
      leftOut.push({
        name,
        reason:
          row.state === 'removed'
            ? 'it was removed from v1'
            : 'it was never approved in v1, so connect it on the Servers page',
      });

      continue;
    }

    if (facts.isUsedName(name)) {
      leftOut.push({
        name,
        reason: 'a part of nixie has its name, so connect it on the Servers page under another one',
      });

      continue;
    }

    servers.push({
      name,
      url: row.url,
      within: row.private_range,
      about: facts.descriptions.get(name) ?? null,
      clientID: row.client_id,
      scopes: (row.scope ?? '').split(/\s+/u).filter(Boolean),
      atMs: row.changed_at ?? facts.headAtMs,
    });
  }

  return { servers, leftOut };
}
