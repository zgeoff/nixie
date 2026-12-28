import { seedHistory } from '@heynixie/events/test-utils';
import type { HistoryRecord } from '@heynixie/events/test-utils';
import type { Log } from '@heynixie/kernel';
import { createInstallation } from '@heynixie/kernel';
import { MCP_KINDS, buildHistoricalConnection } from '@heynixie/mcp/test-utils';
import { openNewStore } from '@heynixie/store-sqlite';
import type { Clock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { buildNixie } from '../../start/build-nixie.ts';
import { closeUnstartedSearch } from '../../start/close-unstarted-search.ts';
import { NIXIE_ROLES } from '../../start/constants.ts';
import { systemIDs } from '../../start/system-ids.ts';
import type { Actors } from '../../start/types.ts';
import type { InstalledStore } from '../write-installed-store.ts';

export const signedInServerSchema = z.object({
  name: z.string(),
  url: z.string(),
  about: z.string(),
  clientID: z.string(),
  scopes: z.array(z.string()),
  site: z.object({ issuer: z.string(), authorizeURL: z.string(), tokenURL: z.string() }),
  refreshToken: z.string(),
});

export type SignedInServer = z.output<typeof signedInServerSchema>;

interface InstallDeps {
  readonly clock: Clock;
  readonly log: Log;

  // The fault build uses the real worker. A unit test can open the file on its own thread.
  readonly openStore?: typeof openNewStore;
}

// Installs a store that a tool server is signed in to already, as if you had signed in to it in a
// browser, because the test build has no browser that trusts the site of a stand-in. The first start
// renews the token there.
export async function installWithToolServer(
  store: InstalledStore,
  server: SignedInServer,
  deps: InstallDeps,
): Promise<void> {
  const openStore = deps.openStore ?? openNewStore;

  const opened = await openStore(store, { log: deps.log });

  invariant(opened.kind !== 'refused', () => `the store did not open: ${JSON.stringify(opened)}`);

  const parts = {
    homeZone: 'UTC',
    clock: deps.clock,
    ids: systemIDs,
    log: deps.log,
    mountedSecrets: new Set(opened.rootKeyTexts),
  };

  const held: { nixie: ReturnType<typeof buildNixie> | null } = { nixie: null };

  const created = await createInstallation(opened.store, {
    keyRing: opened.keyRing,
    clock: deps.clock,
    ids: systemIDs,
    roles: NIXIE_ROLES,
    build: (actors) => {
      const nixie = buildNixie(actors, parts);

      held.nixie = nixie;

      return {
        plan: nixie.plan,
        initialize: async (act) => {
          await opened.store.withWriteTransaction((tx) =>
            seedHistory(
              tx,
              { keyRing: opened.keyRing, ids: systemIDs },
              buildServerHistory(actors, server, deps.clock.now()),
            ),
          );

          await nixie.initialize(act);
        },
      };
    },
  });

  await closeUnstartedSearch(held.nixie?.built.search ?? null);

  invariant(created.kind === 'created', () => `the install ended ${JSON.stringify(created)}`);
}

function buildServerHistory(actors: Actors, server: SignedInServer, atMs: number): HistoryRecord[] {
  const act = { atMs, actorID: actors.owner.id };

  const address = new URL(server.url);

  const tokenRef = `mcp/sign-in/${systemIDs.uuid()}`;

  const secret = () => ({
    ...act,
    eventID: systemIDs.uuid(),
    subject: { type: 'secrets.secret', id: systemIDs.uuid() },
  });

  const connected: HistoryRecord = {
    ...act,
    eventID: systemIDs.uuid(),
    kind: MCP_KINDS.connected,
    subject: { type: 'mcp.server', id: systemIDs.uuid() },
    shortID: 'mcp_2222',
    content: { kind: 'present', payload: buildHistoricalConnection(server) },
  };

  const later = (kind: string, payload: Record<string, z.core.util.JSONType>) => ({
    ...act,
    eventID: systemIDs.uuid(),
    kind,
    subject: connected.subject,
    content: { kind: 'present' as const, payload },
  });

  return [
    {
      ...secret(),
      kind: 'secrets.secret-stored',
      clear: { secret: { ref: tokenRef, version: 1, change: 'created' } },
      content: {
        kind: 'present',
        payload: { value: server.refreshToken, label: `the sign-in to ${server.name}` },
      },
    },
    {
      ...secret(),
      kind: 'secrets.sites-changed',
      clear: { ref: tokenRef },
      content: {
        kind: 'present',
        payload: {
          sites: {
            origins: [address.origin],
            paths: [address.pathname],
            methods: ['POST'],
            placement: { kind: 'header', header: 'authorization', scheme: 'bearer' },
          },
          signIn: {
            tokenURL: server.site.tokenURL,
            authorizeURL: server.site.authorizeURL,
            origins: [new URL(server.site.tokenURL).origin],
            clientID: server.clientID,
            resource: server.url,
          },
        },
      },
    },
    connected,
    later(MCP_KINDS.signInFound, { site: { ...server.site, revokeURL: null } }),
    later(MCP_KINDS.signedIn, { tokenRef, actionID: systemIDs.uuid() }),
  ];
}
