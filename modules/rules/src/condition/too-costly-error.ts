export class TooCostlyError extends Error {
  override readonly name = 'TooCostlyError';

  readonly code = 'condition_too_costly';
}
