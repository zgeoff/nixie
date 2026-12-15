export class WidgetRollbackError extends Error {
  override readonly name = 'WidgetRollbackError';

  readonly code: string;

  constructor(code: string, message: string) {
    super(message);

    this.code = code;
  }
}
