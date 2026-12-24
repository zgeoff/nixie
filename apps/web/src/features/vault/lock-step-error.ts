// Why a change of the lock stopped before nixie was asked for it, or before you may see its code. Its
// message is for you.
export class LockStepError extends Error {
  constructor(message: string) {
    super(message);

    this.name = 'LockStepError';
  }
}
