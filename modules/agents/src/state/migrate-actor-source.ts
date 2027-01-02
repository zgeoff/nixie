import { z } from 'zod';
import { WRITTEN_KIND } from '../constants.ts';

const legacy = z.looseObject({ isOriginal: z.boolean() });

interface StoredEvent {
  readonly clear: object;
  readonly payload: object | null;
}

export const MIGRATE_ACTOR_SOURCE = {
  name: 'record-actor-source',
  kinds: [WRITTEN_KIND],
  up: (event: StoredEvent) => {
    if ('actorSource' in event.clear) {
      return event;
    }

    const { isOriginal, ...clear } = legacy.parse(event.clear);

    return {
      clear: { ...clear, actorSource: isOriginal ? 'installation' : 'registry' },
      payload: event.payload,
    };
  },
};
