import { isRecord } from '@zgeoff/std';
import type { RelayFrame } from './types.ts';

const ID_TYPES = ['open', 'end', 'close'] as const;

// A frame from the guest is untrusted, so the host reads only this exact shape.
export function parseRelayFrame(value: unknown): RelayFrame | null {
  if (!isRecord(value)) {
    return null;
  }

  if (value['type'] === 'ready') {
    return { type: 'ready' };
  }

  const id = value['id'];

  if (typeof id !== 'number' || !Number.isSafeInteger(id) || id < 0) {
    return null;
  }

  if (value['type'] === 'data') {
    const data = value['data'];

    return typeof data === 'string' ? { type: 'data', id, data } : null;
  }

  const type = ID_TYPES.find((name) => name === value['type']);

  return type === undefined ? null : { type, id };
}
