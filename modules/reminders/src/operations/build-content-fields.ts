import type { DescriptionField } from '@heynixie/kernel';
import { formatTiming } from '@heynixie/timers';
import { formatDueTime } from '../delivery/format-due-time.ts';
import type { ReminderContent } from '../types.ts';

export interface ContentFacts {
  // The user's IANA zone.
  readonly zone: string;
  readonly nowMs: number;

  // The next time of a repeat, or null when it has none.
  readonly nextAtMs: number | null;

  // The inputs of the call that the user may change on the card.
  readonly edited: readonly (keyof ReminderContent)[];
}

// The lines of a card about a reminder. A time that comes once is its own next time, and a schedule
// shows in words only.
export function buildContentFields(
  content: ReminderContent,
  facts: ContentFacts,
): DescriptionField[] {
  const canEdit = (name: keyof ReminderContent) => facts.edited.includes(name);
  const isOnce = 'at' in content.when;

  return [
    {
      label: 'Name',
      value: content.name,
      ...(canEdit('name') ? { edit: { path: ['name'], kind: 'text' } } : {}),
    },
    {
      label: 'Note',
      value: content.note,
      ...(canEdit('note') ? { edit: { path: ['note'], kind: 'text' } } : {}),
    },
    {
      label: 'When',
      value: formatTiming(content.when, facts.zone),
      ...(canEdit('when') && isOnce ? { edit: { path: ['when', 'at'], kind: 'time' } } : {}),
    },
    ...(isOnce || facts.nextAtMs === null
      ? []
      : [
          {
            label: 'Next time',
            value: formatDueTime(facts.nextAtMs, facts.zone, facts.nowMs),
          },
        ]),
  ];
}
