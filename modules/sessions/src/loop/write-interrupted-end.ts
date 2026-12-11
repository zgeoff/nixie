import type { LoopStep } from './types';
import { writeRequestEnd } from './write-request-end';

// A request whose step died holds no usage, because no frame ended it, and counts nothing.
export async function writeInterruptedEnd(loop: LoopStep, request: number): Promise<void> {
  await writeRequestEnd(loop, request, { outcome: 'interrupted' });
}
