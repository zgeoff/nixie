import { faker } from '@faker-js/faker';
import type { WriteCaller } from '../write/types';

type MockWriteCallerFields = Partial<Omit<WriteCaller, 'origin' | 'isSelfNoteOnly'>>;

export type MockWriteCallerOverrides =
  | (MockWriteCallerFields & { readonly origin?: 'conversation' })
  | (MockWriteCallerFields & {
      readonly origin: 'task';
      readonly isSelfNoteOnly?: boolean;
    });

export function buildMockWriteCaller(overrides: MockWriteCallerOverrides = {}): WriteCaller {
  const thread = overrides.thread ?? 'conversation';

  const fields = {
    thread,
    stepSources: ['owner' as const],
    taskID: 'conversation',
    runID: 'conversation',
    model: `claude-${faker.lorem.word()}-${String(faker.number.int({ min: 1, max: 9 }))}`,
    ...overrides,
  };

  return overrides.origin === 'task'
    ? {
        ...fields,
        origin: 'task',
        isSelfNoteOnly: overrides.isSelfNoteOnly ?? false,
      }
    : { ...fields, origin: 'conversation' };
}
