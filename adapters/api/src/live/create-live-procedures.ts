// oxlint-disable new-cap -- oRPC names a procedure's typed errors by their upper-case codes
import type { Message } from '@heynixie/contract';
import type { Actor } from '@heynixie/core';
import { withEventMeta } from '@orpc/server';
import { apiImplementer } from '../api-implementer.ts';
import { PORT_SCHEMAS } from '../conversation/port-schemas.ts';
import { toContractMessage } from '../conversation/to-contract-message.ts';
import { probeSession } from '../sessions/probe-session.ts';
import { requireCaller } from '../sessions/require-caller.ts';
import type { APIPorts, CallOperation } from '../types.ts';
import type { LiveHub } from './create-live-hub.ts';

const BATCH = 100;
const DEFAULT_POLL_MS = 1000;

// How often an open stream checks its session again, as v1's stream watch did. A revoke or sign-out
// through this API ends the session's streams at once; this catches one made anywhere else.
const SESSION_RECHECK_MS = 60_000;

export function createLiveProcedures(ports: APIPorts, hub: LiveHub) {
  return {
    // Joins the hub before the first read, so nothing that commits after opened is missed. A resume
    // gets the messages after its last event ID, and first every forgotten message, which a forget
    // made while it was away has no later message to carry.
    follow: apiImplementer.live.follow.handler(async function* followLive(options) {
      const caller = requireCaller(options.context, options.errors);
      const owner: Actor = caller.actor;
      const call = ports.callAs(owner);
      let checkedAtMs = ports.clock.now();
      const signal = options.signal ?? new AbortController().signal;
      const subscription = hub.subscribe(options.input.deltas === true, caller.sessionID);

      try {
        const resumeAfter = options.lastEventId ?? options.input.after ?? null;
        let cursor = resumeAfter;

        if (cursor === null) {
          cursor = await readNewestID(call, ports);
        } else if (!(await probeMessage(call, ports, cursor))) {
          throw options.errors.NOT_FOUND();
        }

        let holdIDs = toHoldKey(ports);

        yield { kind: 'opened' as const };

        if (resumeAfter !== null) {
          yield* readForgotten(call, ports);
        }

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
            yield event.kind === 'changed' ? { ...event, topics: [...event.topics] } : event;
          }

          const nowHoldIDs = toHoldKey(ports);

          if (nowHoldIDs !== holdIDs) {
            holdIDs = nowHoldIDs;
            yield { kind: 'changed' as const, topics: ['approvals' as const] };
          }

          await subscription.wait(signal, ports.pollMs ?? DEFAULT_POLL_MS, ports.clock);

          if (subscription.isEnded()) {
            throw options.errors.UNAUTHORIZED();
          }

          if (ports.clock.now() - checkedAtMs >= SESSION_RECHECK_MS) {
            checkedAtMs = ports.clock.now();

            const checked = await probeSession(call, caller);

            if (checked.kind === 'refused') {
              throw options.errors.UNAUTHORIZED();
            }

            if (checked.kind === 'stopped') {
              throw options.errors.STOPPED();
            }
          }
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

async function probeMessage(
  call: CallOperation,
  ports: APIPorts,
  messageID: string,
): Promise<boolean> {
  const found = await readMessages(call, ports, { messageID });

  return found.length > 0;
}

function toHoldKey(ports: APIPorts): string {
  return ports
    .holds()
    .map((hold) => hold.holdID)
    .toSorted()
    .join(',');
}

async function* readForgotten(call: CallOperation, ports: APIPorts) {
  let after: string | null = null;

  for (;;) {
    const input =
      after === null
        ? { forgotten: true, limit: BATCH }
        : { forgotten: true, afterMessageID: after, limit: BATCH };

    const page = await readMessages(call, ports, input);

    for (const message of page) {
      yield { kind: 'forgotten' as const, messageID: message.messageID };
    }

    const last = page.at(-1);

    if (page.length < BATCH || last === undefined) {
      return;
    }

    after = last.messageID;
  }
}

function readAfter(
  call: CallOperation,
  ports: APIPorts,
  cursor: string | null,
): Promise<Message[]> {
  const input = cursor === null ? { limit: BATCH } : { afterMessageID: cursor, limit: BATCH };

  return readMessages(call, ports, input);
}
