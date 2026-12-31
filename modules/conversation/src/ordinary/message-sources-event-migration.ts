import type { EventMigration } from '@heynixie/kernel';
import { ORDINARY_KINDS } from './ordinary-projection.ts';

export const MESSAGE_SOURCES_EVENT_MIGRATION: EventMigration = {
  name: 'name-message-sources',
  kinds: [ORDINARY_KINDS.posted, ORDINARY_KINDS.historyReferenced],
  up: (event) => ({
    ...event,
    clear: { sourceInboxID: null, sourceActionID: null, ...event.clear },
  }),
};
