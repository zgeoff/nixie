// refused: the program was never run. fault: it ran and broke a runtime rule. limit: a bound tripped.
export class ProgramError extends Error {
  readonly kind: 'refused' | 'fault' | 'limit';

  constructor(kind: 'refused' | 'fault' | 'limit', message: string) {
    super(message);

    this.name = 'ProgramError';
    this.kind = kind;
  }
}
