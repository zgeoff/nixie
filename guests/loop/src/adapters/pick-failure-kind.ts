import type { ModelAnswer } from '@heynixie/wire/loop';

export type FailureKind = Exclude<
  Extract<ModelAnswer, { type: 'failed' }>['error'],
  'aborted' | 'guest'
>;

// The model API's error response, when it answered with one before any stream began
export interface ErrorResponse {
  readonly status: number;
  readonly body: string;
}

// Only an input past the context window is an overflow. A body too large in bytes, or too many
// images, is the caller's fault like any other refused request, and the host never sends it again.
const overflowPattern =
  /prompt is too long|context_length_exceeded|exceeds the context window|maximum context length/iu;

// Picks the kind of a failed request from the API's error response, or from the provider
// package's message when the stream failed after it began.
export function pickFailureKind(response: ErrorResponse | null, detail: string): FailureKind {
  if (response === null) {
    return pickStreamFailureKind(detail);
  }

  const text = `${response.body} ${detail}`;

  if (response.status === 401 || response.status === 403) {
    return 'auth';
  }

  if (response.status === 402) {
    return 'billing';
  }

  if (response.status === 404) {
    return 'model_not_found';
  }

  if (response.status === 429) {
    return /insufficient_quota|usage_limit|quota/iu.test(text) ? 'quota' : 'rate_limit';
  }

  if (response.status === 529 || /overloaded_error/iu.test(text)) {
    return 'overloaded';
  }

  if (response.status >= 500) {
    return 'server_error';
  }

  if (overflowPattern.test(text)) {
    return 'overflow';
  }

  return response.status === 400 || response.status === 413 || response.status === 422
    ? 'invalid_request'
    : 'unknown';
}

function pickStreamFailureKind(detail: string): FailureKind {
  if (/overloaded/iu.test(detail)) {
    return 'overloaded';
  }

  if (/rate_limit/iu.test(detail)) {
    return 'rate_limit';
  }

  if (overflowPattern.test(detail)) {
    return 'overflow';
  }

  return /server_error|api_error/iu.test(detail) ? 'server_error' : 'unknown';
}
