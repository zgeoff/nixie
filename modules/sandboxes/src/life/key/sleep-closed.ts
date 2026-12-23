import { sleepSandbox } from '../sleep-sandbox.ts';
import type { SandboxLife } from '../types.ts';
import { writeFailure } from '../write-failure.ts';

export async function sleepClosed(life: SandboxLife, id: string): Promise<void> {
  try {
    await sleepSandbox(life, id);
  } catch (error) {
    // It stays awake, which costs only memory.
    writeFailure(life, { sandboxID: id, doing: 'sleep', error });
  } finally {
    life.live.delete(id);
  }
}
