// A press that nixie never answered, however often it went out. nixie may have done it.
export class NoAnswerError extends Error {
  constructor(operation: string) {
    super(`${operation} got no answer`);

    this.name = 'NoAnswerError';
  }
}
