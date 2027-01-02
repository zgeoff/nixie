import type { EventMigration } from '@heynixie/kernel';
import { PAGE_KINDS } from '../constants.ts';

export const dropPageFile: EventMigration = {
  name: 'drop-page-file',
  kinds: [PAGE_KINDS.kept],
  up: (event) => {
    const { fileID: _, ...clear } = event.clear;

    return { clear, payload: event.payload };
  },
};
