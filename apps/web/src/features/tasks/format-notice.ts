import { match } from 'ts-pattern';
import type { TaskNotice } from './types.ts';

// What nixie changed about a task that starts by itself, such as: Changed: Slate prices, each Monday
export function formatNotice(notice: Pick<TaskNotice, 'kind' | 'name' | 'startsWhen'>): string {
  const lead = match(notice.kind)
    .with('scheduled', () => 'Scheduled')
    .with('changed', () => 'Changed')
    .with('removed', () => 'Stopped')
    .exhaustive();

  const when = notice.startsWhen ?? 'which nothing starts by itself now';

  return notice.kind === 'removed' ? `${lead}: ${notice.name}` : `${lead}: ${notice.name}, ${when}`;
}
