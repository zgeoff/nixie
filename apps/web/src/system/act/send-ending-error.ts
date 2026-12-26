// A read that ended as a send, which gives the page no value to show: one that went through, or one
// still out. The page says which, and the query layer never retries it.
export class SendEndingError extends Error {
  readonly ending: 'sent' | 'sending';

  constructor(operation: string, ending: 'sent' | 'sending') {
    super(`${operation} ended ${ending}`);

    this.name = 'SendEndingError';
    this.ending = ending;
  }
}
