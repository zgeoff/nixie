import type { NamesContext } from './types';
import { writeTaskSessionNames } from './write-task-session-names';

interface CodingChainStep {
  readonly kind: 'coding';
  readonly label: 'Coding session';
  readonly id: string;
}

export async function writeCodingChainSessions(
  context: NamesContext,
  taskIDs: readonly string[],
): Promise<ReadonlyMap<string, CodingChainStep>> {
  const names = await writeTaskSessionNames(context, taskIDs);

  return new Map(
    [...names].map(([taskID, id]) => [taskID, { kind: 'coding', label: 'Coding session', id }]),
  );
}
