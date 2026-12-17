// Thrown when work inside a transaction opens another one, which would wait on itself forever.
export class NestedTransactionError extends Error {
  override readonly name = 'NestedTransactionError';

  constructor() {
    super(
      'a transaction is already open in this call chain; use the transaction you hold, or withSavepoint',
    );
  }
}
