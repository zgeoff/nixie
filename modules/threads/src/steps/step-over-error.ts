// The thread finished under a step, so what the step would keep belongs to nobody.
export class StepOverError extends Error {
  constructor(threadID: string) {
    super(`the thread ${threadID} finished under this step, so the step keeps nothing more`);

    this.name = 'StepOverError';
  }
}
