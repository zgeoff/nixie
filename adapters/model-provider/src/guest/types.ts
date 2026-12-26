import type { APIError, ModelUsage } from '../types.ts';

// What one raw event of the model API's stream says that the provider package's answer leaves out:
// that the API reported the usage, that the model refused, or the code and usage of a failure.
export type StreamEvent =
  | { readonly kind: 'usage' }
  | { readonly kind: 'refusal' }
  | {
      readonly kind: 'failed';
      readonly error: APIError;
      readonly usage: ModelUsage | null;

      // Whether the event itself holds a part of an answer.
      readonly hasOutput: boolean;
    };
