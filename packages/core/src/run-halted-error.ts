// Every call in a run rejects with this once the run has halted, the call that halted it included.
export class RunHaltedError extends Error {
  constructor(reason: string) {
    super(`run halted: ${reason}`);

    this.name = 'RunHaltedError';
  }
}
