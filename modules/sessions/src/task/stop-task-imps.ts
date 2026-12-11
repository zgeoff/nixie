import type { Actor } from 'xstate';
import type { taskImpMachine } from '../sandbox/task-imp-machine';

// Stops each task's imp and its endpoint, and lets go of them all.
export async function stopTaskImps(imps: Map<string, Actor<typeof taskImpMachine>>): Promise<void> {
  const held = [...imps.values()];

  imps.clear();

  await Promise.all(
    held.map(async (imp) => {
      imp.stop();

      await imp.getSnapshot().context.endpoint?.stop();
    }),
  );
}
