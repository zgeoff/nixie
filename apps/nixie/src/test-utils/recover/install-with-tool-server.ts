import { importEvents } from '@heynixie/events/test-utils';
import { createInstallation } from '@heynixie/kernel';
import type { Log } from '@heynixie/kernel';
import type { ImportInto } from '@heynixie/kernel/test-utils';
import { MCP_KINDS, buildMCPImportEvents } from '@heynixie/mcp/test-utils';
import { openNewStore } from '@heynixie/store-sqlite';
import type { Clock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { buildNixie } from '../../start/build-nixie.ts';
import { closeUnstartedSearch } from '../../start/close-unstarted-search.ts';
import { NIXIE_ROLES } from '../../start/constants.ts';
import { systemIDs } from '../../start/system-ids.ts';
import type { Actors, NixieRole } from '../../start/types.ts';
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

      // The server comes first, because old events go only into a log that holds none of its own.
      return {
        plan: nixie.plan,
        imports: [makeServerImport(actors, server, deps.clock.now()), ...nixie.imports],
      };
    },
  });

  await closeUnstartedSearch(held.nixie?.built.search ?? null);

  invariant(created.kind === 'created', () => `the install ended ${JSON.stringify(created)}`);
}

function makeServerImport(actors: Actors, server: SignedInServer, atMs: number) {
  const act = { atMs, actorID: actors.owner.id };

  const address = new URL(server.url);

  return (into: ImportInto<NixieRole>) =>
    into.write(async (tx, log) => {
      const tokenRef = `mcp/sign-in/${systemIDs.uuid()}`;

      const secret = () => ({
        ...act,
        eventID: systemIDs.uuid(),
        subject: { type: 'secrets.secret', id: systemIDs.uuid() },
      });

      const built = buildMCPImportEvents(
        [
          {
            ...act,
            serverID: systemIDs.uuid(),
            shortID: 'mcp_2222',
            name: server.name,
            url: server.url,
            within: null,
            about: server.about,
            clientID: server.clientID,
            scopes: server.scopes,
          },
        ],
        systemIDs.uuid,
      );

      const [connected] = built.records;

      invariant(connected !== undefined, 'nixie takes the server');

      const later = (kind: string, payload: Record<string, z.core.util.JSONType>) => ({
        ...act,
        eventID: systemIDs.uuid(),
        kind,
        subject: connected.subject,
        content: { kind: 'present' as const, payload },
      });

      const imported = await importEvents(tx, log, [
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
      ]);

      invariant(imported.kind === 'imported', () => JSON.stringify(imported));
    });
}
