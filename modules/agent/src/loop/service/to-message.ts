import type { Message, Recent } from '@heynixie/threads';

// What a new wait just missed, as the message that would have told of it. Nothing was delivered, so
// its ID names no message.
export function toMessage(recent: Recent): Message {
  return {
    ...recent,
    id: 'recent',
    seq: 0,
    wakesAtMs: null,
    from: { kind: 'feature', name: recent.type.slice(0, recent.type.indexOf('.')) },
  };
}
