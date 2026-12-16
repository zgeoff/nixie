import type { APIHandler, CallOperation } from '@heynixie/api';
import { createAPIHandler } from '@heynixie/api';
import type { Client } from '@heynixie/core';
import { systemClock } from '@heynixie/core';
import type { NixieRunning } from '../start-nixie.ts';

export interface NixieAPIOptions {
  // The bearer token that speaks for the owner. A stand-in for device sessions: serve the handler
  // on no network until those exist.
  readonly ownerToken: string;
  readonly pollMs?: number;
}

// The thread the model loop runs the conversation on, so an interrupt ends its turn.
const CONVERSATION_THREAD_ID = 'conversation';

// The API on a running host. Every call goes through the owner's granted client, so the grants,
// the policy and its holds apply to the client as to any other caller.
export function createNixieAPI(running: NixieRunning, options: NixieAPIOptions): APIHandler {
  if (options.ownerToken.length < 32) {
    throw new Error('give createNixieAPI an owner token of at least 32 characters');
  }

  const owner = running.actors().find((actor) => actor.role === 'owner');

  if (owner === undefined) {
    throw new Error('the installation has no owner');
  }

  const expected = `Bearer ${options.ownerToken}`;

  return createAPIHandler({
    authorize: (request) => (request.headers.get('authorization') === expected ? owner : null),
    callAs: (actor) => toCallOperation(running.client(actor)),
    settle: (actor, holdID, verdict) => running.settle(actor, holdID, verdict),
    holds: () => running.holds(),
    history: (query) => running.history(query),
    actors: () => running.actors(),
    clock: systemClock,
    threadID: CONVERSATION_THREAD_ID,
    ...(options.pollMs === undefined ? {} : { pollMs: options.pollMs }),
  });
}

interface UntypedClient {
  readonly call: CallOperation;
}

// The API names an operation as plain data; core's grant and the operation's own parse judge it.
// The typed overload keeps the caller typed; the untyped one is the call core's client makes.
function toCallOperation<Ops>(client: Client<Ops>): CallOperation;

function toCallOperation(client: UntypedClient): CallOperation {
  return client.call;
}
