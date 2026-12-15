import type { Message } from './mail.ts';

export interface Outbox {
  write: (message: Message) => void;
  readonly sent: readonly Message[];
  close: () => void;
}

// A mail server for trials: it keeps each sent message in memory and sends nothing anywhere.
export function openFakeOutbox(): Outbox {
  const sent: Message[] = [];
  let closed = false;

  return {
    write(message) {
      if (closed) {
        throw new Error('outbox is closed');
      }

      if (!sent.some((existing) => existing.id === message.id)) {
        sent.push(message);
      }
    },
    get sent() {
      return sent;
    },
    close() {
      closed = true;
    },
  };
}
