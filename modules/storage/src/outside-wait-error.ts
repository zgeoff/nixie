// Thrown when the work of a write transaction, or of a savepoint in it, waited on something other
// than the database, such as a timer or a fetch. The write rolls back as soon as the wait is seen,
// and every later statement of the abandoned work is refused.
export class OutsideWaitError extends Error {
  constructor() {
    super(
      'the work of a write transaction waited on something outside the database, such as a timer or a fetch; do that work before the transaction or after it commits',
    );

    this.name = 'OutsideWaitError';
  }
}
