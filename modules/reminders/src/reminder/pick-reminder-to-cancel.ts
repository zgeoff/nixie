import type { ReminderState } from '../types';
import type { WrittenReminder } from './write-reminder-set';

export function pickReminderToCancel(
  found: (WrittenReminder & { readonly state: ReminderState }) | null,
) {
  if (found === null) {
    return { kind: 'not_found' } as const;
  }

  if (found.state !== 'active') {
    return { kind: 'inactive', state: found.state } as const;
  }

  return { kind: 'active', reminder: found } as const;
}
