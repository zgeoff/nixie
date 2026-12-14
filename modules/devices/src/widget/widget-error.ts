import type { JSONObject } from '@heynixie/log/records';

export class WidgetError extends Error {
  override readonly name = 'WidgetError';

  readonly code: string;

  readonly details: JSONObject;

  constructor(code: string, message: string, details: JSONObject = {}) {
    super(message);

    this.code = code;
    this.details = details;
  }
}
