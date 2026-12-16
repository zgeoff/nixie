// oxlint-disable new-cap -- oRPC names a procedure's typed errors by their upper-case codes
import type { Actor, EventEnvelope } from '@heynixie/core';
import { apiImplementer } from '../api-implementer.ts';
import { requireOwner } from '../require-owner.ts';
import type { APIPorts } from '../types.ts';

const DEFAULT_LIMIT = 100;

export function createActivityProcedures(ports: APIPorts) {
  return {
    // What happened, in log order, with no words: the kind, the time, who and which record. A
    // core event also names the operation and its outcome, so a held, denied or failed call shows.
    list: apiImplementer.activity.list.handler((options) => {
      const input = options.input;
      const context = options.context;
      const errors = options.errors;

      requireOwner(context, errors.UNAUTHORIZED);

      const afterSeq = input.afterSeq ?? 0;
      const events = ports.history({ afterSeq, limit: input.limit ?? DEFAULT_LIMIT });
      const actors = ports.actors();

      return {
        entries: events.map((event) => toEntry(event, actors)),
        nextAfterSeq: events.at(-1)?.seq ?? afterSeq,
      };
    }),
  };
}

function toEntry(event: EventEnvelope, actors: readonly Actor[]) {
  return {
    seq: event.seq,
    atMs: event.atMs,
    kind: event.kind,
    actor: pickRole(event.actorID, actors),
    subject: { type: event.subject.type, id: event.subject.id },
    origin: event.origin,
    erased: event.payload.kind === 'erased',
    operation: event.kind.startsWith('core.') ? findOpenText(event, 'operation') : null,
    outcome: event.kind.startsWith('core.') ? findOpenText(event, 'outcome') : null,
  };
}

function pickRole(actorID: string, actors: readonly Actor[]) {
  if (actorID.startsWith('system/')) {
    return 'system' as const;
  }

  const role = actors.find((actor) => actor.actorID === actorID)?.role;

  return role === 'owner' || role === 'assistant' ? role : ('unknown' as const);
}

// Core keeps only structure in the clear: the operation's name and how the call ended.
function findOpenText(event: EventEnvelope, field: string): string | null {
  const value = event.open?.[field];

  return typeof value === 'string' ? value : null;
}
