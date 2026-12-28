import type { TaskTool } from '@heynixie/tasks';
import { systemClock } from '@zgeoff/std';
import { pickNixieTaskTools } from '../../loop/pick-nixie-task-tools.ts';
import { systemIDs } from '../system-ids.ts';
import { buildMockActors } from './build-mock-actors.ts';
import { wireTestNixie } from './start-test-nixie.ts';
import type { AddToNixie } from './start-test-nixie.ts';

// The tools that a task may be given in the standard distribution with no optional part, such as a code
// runner, and with what the test adds. They come from the code that gives them to the tasks feature.
export function listNixieTaskTools(
  add?: AddToNixie,
): readonly Pick<TaskTool, 'name' | 'operation'>[] {
  const wired = wireTestNixie(
    buildMockActors(),
    { homeZone: 'UTC', clock: systemClock, ids: systemIDs, log: () => {} },
    add,
  );

  const tools = pickNixieTaskTools({
    reach: wired.reach,
    threadsOwner: wired.nixie.built.assistant.threads.owner,
    surfaces: wired.surfaces,
  });

  return tools.map((tool) => ({ name: tool.name, operation: tool.operation }));
}
