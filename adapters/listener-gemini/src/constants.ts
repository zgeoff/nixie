export const GEMINI_URL = 'https://generativelanguage.googleapis.com/v1beta';
export const KEY_HEADER = 'x-goog-api-key';

// The revision of the API that the requests and the replies follow.
export const API_REVISION = '2026-05-20';

// Upper bounds from https://ai.google.dev/gemini-api/docs/pricing as of January 2027: $1.50 for a million
// tokens in, at 32 for a second of sound and one for each byte of the prompt, and $7.50 for a million
// out.
export const GEMINI_DEFAULTS = {
  model: 'gemini-3.8-flash',
  dollarsPerSecond: 0.00005,
  dollarsPerQuestion: 0.00825,
} as const;

export const MOST_ANSWER_TOKENS = 500;
export const MOST_PROMPT_BYTES = 3000;

// The most that one request may hold, its file in base64 included.
export const MOST_REQUEST_BYTES = 20 * 1024 * 1024;
export const ANSWER_LIMIT_MS = 240_000;
export const DELETE_LIMIT_MS = 10_000;
export const LOOK_EVERY_MS = 1000;
