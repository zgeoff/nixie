import type { Definitions, Log } from '@heynixie/log/records';
import { writeTaskSessionNames } from './write-task-session-names';

interface NamesContext {
  readonly log: Log;
  readonly definitions: () => Definitions;
}

interface CodingChainStep {
  readonly kind: 'coding';
  readonly label: 'Coding session';
  readonly id: string;
}

// The approval chain step of each given task that binds a coding session, by task ID, known by the
// session's short ID. A task that binds no session is left out.
export async function writeCodingChainSessions(
  context: NamesContext,
  taskIDs: readonly string[],
): Promise<ReadonlyMap<string, CodingChainStep>> {
  const names = await writeTaskSessionNames(context, taskIDs);

  return new Map(
    [...names].map(([taskID, id]) => [taskID, { kind: 'coding', label: 'Coding session', id }]),
  );
}
