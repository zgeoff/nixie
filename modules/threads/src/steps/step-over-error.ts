// The thread's run ended or changed under a step, so what the step would keep belongs to nobody.
export class StepOverError extends Error {
  constructor(threadID: string) {
    super(`the run this step of ${threadID} began under is over, so it keeps nothing more`);

    this.name = 'StepOverError';
  }
}
