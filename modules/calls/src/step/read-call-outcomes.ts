import type { Log } from '@heynixie/log/records';
import { readThreadNewestFirst } from '@heynixie/log/records';

export async function readCallOutcomes(log: Log, taskID: string) {
  const outcomes: string[] = [];

  const ids = new Set<string>();

  for await (const entry of readThreadNewestFirst({ log }, taskID, [
    'tool_result',
    'action.outcome',
  ])) {
    const id = entry.payload['actionID'];

    if (typeof id === 'string' && !ids.has(id)) {
      ids.add(id);

      outcomes.push(
        `Action ${id}: ${JSON.stringify(entry.payload['status'] ?? entry.payload['outcome'])}`,
      );
    }

    const result = entry.erasable.status === 'readable' ? entry.erasable.fields['result'] : null;

    if (
      result !== null &&
      typeof result === 'object' &&
      'taskID' in result &&
      typeof result['taskID'] === 'string'
    ) {
      outcomes.push(`Task ${result['taskID']}`);
    }

    if (outcomes.length >= 30) {
      break;
    }
  }

  return outcomes.toReversed();
}
