import { CODING_KINDS, SESSION_SUBJECT_TYPE } from '@heynixie/coding';
import type { ImportRecord } from '@heynixie/events/import';
import type { StagedStore } from '@heynixie/v1-import/extension';
import type { PlannedSession } from './types.ts';

export interface SessionIDs {
  readonly sessionID: string;
  readonly shortID: string;

  // the ID of each event, in the plan's order
  readonly eventIDs: readonly string[];
}

// The events of one session as a live nixie would have written them.
export function buildSessionRecords(
  session: Pick<PlannedSession, 'events'>,
  ids: SessionIDs,
  target: Pick<StagedStore, 'actors'>,
): readonly ImportRecord[] {
  const common = {
    subject: { type: SESSION_SUBJECT_TYPE, id: ids.sessionID },
    shortID: ids.shortID,
    references: [],
  };

  return session.events.map((event, index) => {
    const eventID = ids.eventIDs[index] ?? '';

    if (event.type === 'told') {
      return {
        ...common,
        eventID,
        atMs: event.atMs,
        actorID: target.actors.systemID,
        kind: CODING_KINDS.told,
        clear: {
          eventID: ids.eventIDs[index - 1] ?? '',
          messageRef: event.messageRef,
          threadID: event.threadID,
          rounds: null,
        },
        content: { kind: 'present', payload: {} },
      };
    }

    return {
      ...common,
      eventID,
      atMs: event.atMs,
      actorID: event.by === 'assistant' ? target.actors.assistantID : target.actors.systemID,
      kind: event.kind,
      clear: event.clear,
      content: { kind: 'present', payload: event.payload },
    };
  });
}
