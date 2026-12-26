import type { NetworkSocket } from '@heynixie/kernel';
import { z } from 'zod';
import { createEventStream } from '../create-event-stream.ts';

const clientEvent = z.looseObject({ type: z.string() });

type ClientEvent = z.infer<typeof clientEvent>;

export interface GrokStandInSocket extends NetworkSocket {
  readonly url: string;

  // What nixie sent, in order.
  readonly sent: ClientEvent[];

  // Sends one event as the service does.
  readonly emit: (event: object) => void;
  readonly emitText: (text: string | Uint8Array) => void;

  // Closes the socket from the service's side.
  readonly drop: () => void;
  readonly isClosed: () => boolean;
}

interface StandInOptions {
  // It takes the socket and then says nothing.
  readonly isSilent?: true;
}

// The service's end of a realtime socket, as its documentation has it. It says that a session is ready
// and that it took a result, and nothing else until it is told to.
export function createGrokStandIn(options: StandInOptions = {}) {
  const sockets: GrokStandInSocket[] = [];

  const connect = (url: string): Promise<GrokStandInSocket> => {
    const stream = createEventStream<string | Uint8Array>();
    const sent: ClientEvent[] = [];
    const state = { isClosed: false, isNew: true };

    const emit = (event: object): void => {
      stream.put(JSON.stringify(event));
    };

    const close = (): void => {
      state.isClosed = true;

      stream.end(null);
    };

    const answer = (event: ClientEvent): void => {
      const result = z
        .object({
          item: z.object({ type: z.literal('function_call_output'), call_id: z.string() }),
        })
        .safeParse(event);

      if (event.type === 'session.update' && state.isNew && options.isSilent !== true) {
        state.isNew = false;

        emit({ type: 'session.updated' });
      } else if (event.type === 'conversation.item.create' && result.success) {
        emit({ type: 'conversation.item.added', item: { call_id: result.data.item.call_id } });
      }
    };

    const socket: GrokStandInSocket = {
      url,
      sent,
      emit,
      emitText: stream.put,
      drop: () => {
        stream.end(null);
      },
      isClosed: () => state.isClosed,
      messages: stream.events,
      send: (data) => {
        const text = typeof data === 'string' ? data : new TextDecoder().decode(data);
        const event = clientEvent.parse(JSON.parse(text));

        sent.push(event);

        answer(event);
      },
      close,
      [Symbol.asyncDispose]: () => {
        close();

        return Promise.resolve();
      },
    };

    sockets.push(socket);

    return Promise.resolve(socket);
  };

  return { connect, sockets };
}
