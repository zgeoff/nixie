import type { FaultPointID } from '@heynixie/tasks/runner';
import { waitAtFaultPoint } from '@heynixie/tasks/runner';
import type { LoopStep } from './types';

// Call it only inside a test-build guard, so the release bundle drops the point's ID.
export function waitAtLoopPoint(loop: LoopStep, id: FaultPointID): Promise<void> {
  return waitAtFaultPoint(id, { kind: 'task', id: loop.step.input.taskID });
}
