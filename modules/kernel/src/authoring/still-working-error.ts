interface WorkGoingOn {
  readonly lookAtMs: number;
}

// Thrown by an attempt whose service has the work and answers later. The kernel probes the send at
// lookAtMs, so a send without a probe counts as one with no answer.
export class StillWorkingError extends Error {
  readonly lookAtMs: number;

  constructor(work: WorkGoingOn) {
    super('the service is still working on it');

    this.name = 'StillWorkingError';
    this.lookAtMs = work.lookAtMs;
  }
}
