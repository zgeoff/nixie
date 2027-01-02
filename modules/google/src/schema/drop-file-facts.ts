import type { EventMigration } from '@heynixie/kernel';
import { z } from 'zod';
import { SEEN_KIND } from '../constants.ts';

const DROPPED = new Set(['folder', 'isOwned', 'isInMyDrive', 'canTrash']);

const savedFacts = z.record(z.string(), z.json());

export const dropFileFacts: EventMigration = {
  name: 'drop-file-facts',
  kinds: [SEEN_KIND],
  up: (event) => {
    if (event.payload === null) {
      return event;
    }

    const facts = Object.entries(savedFacts.parse(event.payload['facts']));

    return {
      clear: event.clear,
      payload: {
        ...event.payload,
        facts: Object.fromEntries(facts.filter(([name]) => !DROPPED.has(name))),
      },
    };
  },
};
