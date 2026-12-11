import type { ModelCallUsage } from '@heynixie/wire/loop';

// A model API's error: the HTTP status when it answered with an error response, null when the
// stream failed after it began, and the error's code, or its type when it has no code.
export interface APIError {
  readonly status: number | null;
  readonly code: string | null;
  readonly message: string;
}

// What one raw event of the model API's stream says that the provider package's answer leaves out:
// that the API reported the usage, that the model refused, or the code and usage of a failure.
export type StreamEvent =
  | { readonly kind: 'usage' }
  | { readonly kind: 'refusal' }
  | { readonly kind: 'failed'; readonly error: APIError; readonly usage: ModelCallUsage | null };
