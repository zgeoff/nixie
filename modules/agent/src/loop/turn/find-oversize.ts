import type { ModelProvider, ModelRequest } from '../../types.ts';

export interface Oversize {
  readonly bytes: number;
  readonly limitBytes: number;
}

// By how much a request passes what its provider carries, or null when it fits.
export function findOversize(
  request: ModelRequest,
  limitBytes: ModelProvider['maxRequestBytes'],
): Oversize | null {
  if (limitBytes === undefined) {
    return null;
  }

  const bytes = Buffer.byteLength(JSON.stringify(request));

  return bytes > limitBytes ? { bytes, limitBytes } : null;
}
