import { buildRPCLink, clientHeaderName } from '@heynixie/contract';
import type { ContractClient } from '@heynixie/contract';
import type { ActionID } from '@heynixie/kernel';
import { createORPCClient } from '@orpc/client';
import { toTagged } from '@zgeoff/std';
import { createFakeClock } from '@zgeoff/testing/clock';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { createHTTPTransport } from '../create-http-transport.ts';
import { createLiveFeeds } from '../live/create-live-feeds.ts';
import { createCapabilityStandIn } from './create-capability-stand-in.ts';
import type { StandInOperation } from './create-capability-stand-in.ts';
import { createLocksStandIn } from './create-locks-stand-in.ts';
import { createSessionStandIn } from './create-session-stand-in.ts';

const NEEDS = {
  salt: 'c2FsdA',
  copies: [{ passkeyID: 'passkey-1', copy: 'copy-1' }],
  for: 'this-call',
} as const;

interface LocksTransportOptions {
  // False for a nixie where nothing can be locked.
  readonly hasLocks: boolean;
}

// A shelf's name, which the operation reads without the space around it.
const SHELF = z.object({ shelf: z.string().trim().exactOptional() });

// A transport over stand-ins, with one browser signed in. shed.open opens the lock lock-1,
// shed.approve opens it for the action that waits on a card, shed.rekey changes the lock and opens
// nothing, and shed.sweep has to do with no lock.
export function startLocksTransport(options: LocksTransportOptions) {
  const clock = createFakeClock({ startMs: 1000 });
  const sessions = createSessionStandIn();

  const you = createCapabilityStandIn({
    'shed.open': { ...buildDone('action-open'), parse: (input) => SHELF.parse(input) },
    'shed.approve': buildDone('action-approve'),
    'shed.rekey': buildDone('action-rekey'),
    'shed.sweep': buildDone('action-sweep'),
  });

  const opens = { lockID: 'lock-1', sealedKey: 'sealed-1' };

  const locks = createLocksStandIn({
    'shed.open': { ...NEEDS, opens },
    'shed.approve': { ...NEEDS, opens, for: { actionID: toTagged<ActionID>('action-waiting') } },
    'shed.rekey': { ...NEEDS, opens: null },
  });

  const transport = createHTTPTransport({
    openCapability: sessions.openOver(you),
    listOffered: () => Promise.resolve(you.listOffered()),
    live: createLiveFeeds({ clock, ids: { uuid: () => 'feed-1' }, log: () => {} }),
    signedIn: sessions,
    ...(options.hasLocks ? { locks } : {}),
    readHeadSeq: you.readHeadSeq,
    readCurrentPreviews: () => Promise.resolve([]),
    clock,
    sessionRecheckMs: 60_000,
    files: null,
    finishSignIn: null,
    connections: [],
    framePages: [],
    origin: null,
    log: () => {},
  });

  const signIn = (sessionKind = 'app') => {
    const signedIn = sessions.signIn(sessionKind);

    const client: ContractClient = createORPCClient<ContractClient>(
      buildRPCLink({
        baseURL: 'http://nixie.test',
        fetch: (url, init) => transport.answerRequest(new Request(url, init)),
        headers: { [clientHeaderName]: 'test', authorization: `Bearer ${signedIn.token}` },
      }),
    );

    return { sessionID: signedIn.sessionID, client };
  };

  const laptop = signIn();

  return {
    sessions,
    locks,
    acts: you.acts,
    laptop,
    signIn,

    // The evidence of a tap that was asked for the act.
    tapFor: async (operation: string, input: object = {}): Promise<string> => {
      const asked = await laptop.client.session.askTap({
        purpose: { kind: 'act', operation, input },
      });

      invariant(asked.kind === 'asked', 'a passkey can answer');

      return asked.options.challenge;
    },
  };
}

const LISTING = { description: 'Works in the shed.', input: {}, output: {}, refusal: null };

function buildDone(actionID: string): StandInOperation {
  return { listing: LISTING, run: () => ({ kind: 'done', actionID, value: {} }) };
}
