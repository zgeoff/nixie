import type { FaultPointID } from '@heynixie/tasks/runner';
import { waitAtFaultPoint } from '@heynixie/tasks/runner';
import type { LoopStep } from './types';

export async function waitAtLoopPoint(loop: LoopStep, id: FaultPointID): Promise<void> {
  if (NIXIE_TEST_BUILD) {
    await waitAtFaultPoint(id, { kind: 'task', id: loop.step.input.taskID });
  }
}
