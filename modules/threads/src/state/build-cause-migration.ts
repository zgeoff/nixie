import type { EventMigration, SubjectRef } from '@heynixie/kernel';
import { THREAD_KINDS } from '../constants.ts';
import { THREAD_SCHEMAS } from './thread-schemas.ts';

export interface CauseMigration {
  readonly name: string;

  // Given the feature that opened the thread, and what the thread's work belongs to.
  readonly convert: (feature: string, cause: readonly SubjectRef[]) => readonly SubjectRef[];
}

const opened = THREAD_SCHEMAS.opened.pick({ feature: true, cause: true });

export function buildCauseMigration(plan: CauseMigration): EventMigration {
  return {
    name: plan.name,
    kinds: [THREAD_KINDS.opened],
    up: (event) => {
      const thread = opened.parse(event.clear);

      return {
        clear: { ...event.clear, cause: plan.convert(thread.feature, thread.cause) },
        payload: event.payload,
      };
    },
  };
}
