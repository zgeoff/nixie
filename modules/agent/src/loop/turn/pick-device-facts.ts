import type { ThreadMessage } from '../../types.ts';

export type DeviceFacts = Pick<ThreadMessage, 'zone' | 'session' | 'writtenAtMs'>;

// Where and when the owner wrote a message, which a record keeps sealed beside its words.
export function pickDeviceFacts(message: DeviceFacts) {
  return {
    ...(message.zone === undefined ? {} : { zone: message.zone }),
    ...(message.session === undefined ? {} : { session: message.session }),
    ...(message.writtenAtMs === undefined ? {} : { writtenAtMs: message.writtenAtMs }),
  };
}
