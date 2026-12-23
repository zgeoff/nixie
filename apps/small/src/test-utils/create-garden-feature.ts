import { SESSION_SUBJECT_TYPE } from '@heynixie/devices';
import type { DevicesService } from '@heynixie/devices';
import type { LiveConnection } from '@heynixie/http-surface';
import { defineFeature, done } from '@heynixie/kernel';
import type { Impact } from '@heynixie/kernel';
import { secrets } from '@heynixie/secrets';
import type { FailedSignIn } from '@heynixie/secrets';
import invariant from 'tiny-invariant';
import { z } from 'zod';

const LOOKS: Impact = {
  changesData: false,
  undoable: true,
  destinations: [],
  widensAccess: false,
};

const TICKET_MS = 60_000;
const ACCOUNTS = 'https://accounts.garden.test';

interface GardenScope {
  readonly name: 'garden';
  readonly tables: object;
  readonly subjects: never;
}

interface Ticket {
  readonly sessionID: string;
  readonly untilMs: number;
}

// A made-up feature that watches a bed over a live connection, shows a page of it in a frame, and
// signs in to a garden service in your browser.
export function createGardenFeature(signedIn: Pick<DevicesService, 'isSessionOpen'>) {
  // what it heard of each sign-in
  const signIns: { kept: number; readonly failed: FailedSignIn['reason'][] } = {
    kept: 0,
    failed: [],
  };

  const kit = defineFeature<object>()({
    name: 'garden',
    subjects: {},
    migrations: [],
    uses: {
      accounts: secrets.signIns.use<GardenScope>({
        type: 'account',
        onSignedIn: () => {
          signIns.kept += 1;

          return Promise.resolve();
        },
        onFailed: (_tx, failed) => {
          signIns.failed.push(failed.reason);

          return Promise.resolve();
        },
        onChanged: () => Promise.resolve(),
      }),
    },
  });

  // A ticket lasts a minute, so none needs to outlive a restart.
  const tickets = new Map<string, Ticket>();

  const watching = { opened: 0, closed: 0, tickets: 0 };

  const watch = kit.operation({
    description: 'Watches a bed.',
    input: z.object({ bed: z.string() }),
    output: z.object({ bed: z.string() }),
    impact: () => LOOKS,
    describe: () => ({ sentence: 'Watch a bed.', fields: [] }),
    apply: (_tx, input) => Promise.resolve(done({ bed: input.bed })),
  });

  const openPage = kit.operation({
    description: 'Opens the page of the garden.',
    input: z.object({}),
    output: z.object({ ticket: z.string() }),

    // Whoever holds the ticket reads the page, so the log keeps no copy.
    secret: { output: ['ticket'] },
    impact: () => LOOKS,
    describe: () => ({ sentence: 'Open the page of the garden.', fields: [] }),
    apply: (tx) => {
      const session = tx.action.cause.find((subject) => subject.type === SESSION_SUBJECT_TYPE);

      invariant(session !== undefined, 'only a signed-in device opens the page');

      const ticket = tx.newID();

      tx.afterCommit(() => {
        watching.tickets += 1;

        tickets.set(ticket, { sessionID: session.id, untilMs: tx.nowMs + TICKET_MS });
      });

      return Promise.resolve(done({ ticket }));
    },
  });

  const connect = kit.operation({
    description: 'Signs in to the garden service.',
    input: z.object({}),
    output: z.object({ signIn: z.string(), authorizeURL: z.string(), expiresAtMs: z.number() }),
    secret: { output: ['authorizeURL'] },
    impact: () => ({ ...LOOKS, changesData: true, contacts: [ACCOUNTS] }),
    describe: () => ({ sentence: 'Sign in to the garden service.', fields: [] }),
    apply: async (tx) => {
      const begun = await kit.uses.accounts.begin(tx, {
        provider: {
          authorizeURL: `${ACCOUNTS}/auth`,
          tokenURL: `${ACCOUNTS}/token`,
          issuer: ACCOUNTS,
        },
        client: { id: 'nixie-garden' },
        scopes: ['beds.read'],
        sites: {
          origins: ['https://beds.garden.test'],
          methods: ['GET'],
          placement: { kind: 'header', header: 'authorization', scheme: 'bearer' },
        },
        returnTo: '/garden',
      });

      return done(begun);
    },
  });

  // Uses a ticket up, and says whether it opens the page. Its session must still be signed in, in a
  // browser that is not locked.
  const takeTicket = kit.port(async (tx, ticket: string) => {
    const found = tickets.get(ticket);

    if (found === undefined || tx.nowMs >= found.untilMs) {
      return false;
    }

    const isOpen = await signedIn.isSessionOpen(tx.wired, found.sessionID);

    tx.afterCommit(() => {
      tickets.delete(ticket);
    });

    return isOpen;
  });

  const live: LiveConnection = {
    operation: 'garden.watch',
    open: (_value, socket) => {
      watching.opened += 1;

      return {
        receive: (data) => {
          // Sends until the client falls too far behind, which it does while this runs.
          if (data === 'flood') {
            let isOpen = true;

            while (isOpen) {
              isOpen = socket.send(new Uint8Array(256 * 1024));
            }

            return;
          }

          socket.send(`heard ${String(data)}`);
        },
        closed: () => {
          watching.closed += 1;
        },
      };
    },
  };

  return {
    feature: kit.feature({
      operations: {
        'garden.watch': watch,
        'garden.open-page': openPage,
        'garden.connect': connect,
      },
    }),
    live,
    takeTicket,
    watching,
    signIns,
  };
}
