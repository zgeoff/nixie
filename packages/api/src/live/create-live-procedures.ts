import type { Message } from '@heynixie/contract';
import type { Actor } from '@heynixie/core';
import { withEventMeta } from '@orpc/server';
import { apiImplementer } from '../api-implementer.ts';
import { PORT_SCHEMAS } from '../conversation/port-schemas.ts';
import { toContractMessage } from '../conversation/to-contract-message.ts';
import { requireOwner } from '../require-owner.ts';
import type { APIPorts, CallOperation } from '../types.ts';
import type { LiveHub } from './create-live-hub.ts';

const BATCH = 100;
const DEFAULT_POLL_MS = 1000;

export function createLiveProcedures(ports: APIPorts, hub: LiveHub) {
  return {
    // Joins the hub before the first read, so nothing that commits after opened is missed. Each
    // message's event ID is its message ID, so a reconnect resumes with exactly the later messages.
    follow: apiImplementer.live.follow.handler(async function* followLive(options) {
      const owner: Actor = requireOwner(options.context, options.errors.UNAUTHORIZED);
      const call = ports.callAs(owner);
      const signal = options.signal ?? new AbortController().signal;
      const subscription = hub.subscribe();

      try {
        const resumeAfter = options.lastEventId ?? options.input.after ?? null;
        let cursor = resumeAfter;

        if (cursor === null) {
          cursor = await readNewestID(call, ports);
        }

        let holdIDs = toHoldKey(ports);

        yield { kind: 'opened' as const };

        while (!signal.aborted) {
          const page = await readAfter(call, ports, cursor);

          for (const message of page) {
            cursor = message.messageID;
            yield withEventMeta({ kind: 'message' as const, message }, { id: message.messageID });
          }

          if (page.length === BATCH) {
            continue;
          }

          for (const event of subscription.take()) {
            if (event.kind !== 'delta' || options.input.deltas === true) {
              yield event.kind === 'changed' ? { ...event, topics: [...event.topics] } : event;
            }
          }

          const nowHoldIDs = toHoldKey(ports);

          if (nowHoldIDs !== holdIDs) {
            holdIDs = nowHoldIDs;
            yield { kind: 'changed' as const, topics: ['approvals' as const] };
          }

          await subscription.wait(signal, ports.pollMs ?? DEFAULT_POLL_MS, ports.clock);
        }
      } finally {
        subscription.leave();
      }
    }),
  };
}

async function readNewestID(call: CallOperation, ports: APIPorts): Promise<string | null> {
  const newest = await readMessages(call, ports, { newest: true, limit: 1 });

  return newest.at(-1)?.messageID ?? null;
}

async function readMessages(
  call: CallOperation,
  ports: APIPorts,
  input: object,
): Promise<Message[]> {
  const read = await call('conversation.read', input);

  if (read.kind !== 'done') {
    throw new Error(`the live stream could not read the conversation: ${read.kind}`);
  }

  return PORT_SCHEMAS.messages
    .parse(read.value)
    .map((message) => toContractMessage(message, ports.actors()));
}

function toHoldKey(ports: APIPorts): string {
  return ports
    .holds()
    .map((hold) => hold.holdID)
    .toSorted()
    .join(',');
}

function readAfter(
  call: CallOperation,
  ports: APIPorts,
  cursor: string | null,
): Promise<Message[]> {
  const input = cursor === null ? { limit: BATCH } : { afterMessageID: cursor, limit: BATCH };

  return readMessages(call, ports, input);
}
