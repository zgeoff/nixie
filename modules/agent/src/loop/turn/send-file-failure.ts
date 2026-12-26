import type { StepRun } from './types.ts';

// The error's own text may quote words, so the line gives its name alone.
export function sendFileFailure(run: StepRun, fileID: string, error: unknown): void {
  const name = error instanceof Error ? error.name : typeof error;

  run.ctx.log('agent.file_failed', { fileID, error: name }, 'warn');
}
