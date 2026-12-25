import type { ServerWebSocket } from 'bun';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { buildToneBytes } from './build-tone-bytes.ts';

const text = z.string().optional();
const part = z.looseObject({ text });

const item = z.looseObject({
  type: z.string(),
  call_id: text,
  output: text,
  content: z.array(part).optional(),
});

const clientEvent = z.looseObject({
  type: z.string(),
  session: z.looseObject({ turn_detection: z.unknown() }).optional(),
  item: item.optional(),
  audio: text,
  response: z.looseObject({ instructions: text }).optional(),
});

const openingTool = z.looseObject({ name: z.string() });

const openingSession = z.looseObject({
  instructions: z.string(),
  voice: z.string(),
  tools: z.array(openingTool),
});

type ClientEvent = z.infer<typeof clientEvent>;

// What the model does next: it says something, or it asks for tools.
export type StandInReply =
  | { readonly say: string }
  | { readonly use: readonly { readonly name: string; readonly input: object }[] };

// What one session was told, for a test to read.
interface StandInSession {
  readonly model: string;
  instructions: string;
  voice: string;
  tools: readonly string[];

  // The background that nixie gave it, and what each tool returned, in order.
  readonly told: string[];
  readonly results: string[];

  // How many bytes of the microphone came.
  heardBytes: number;
}

interface SocketData {
  readonly session: StandInSession;
  isReady: boolean;

  // Whether the service finds the speech itself, or nixie says when a turn is over.
  isAutomatic: boolean;

  // The words of the user that wait for nixie to end their turn.
  pendingWords: string | null;
}

type Socket = ServerWebSocket<SocketData>;

const SPOKEN_LINE = /: (?<line>".*")$/su;
const SOUND_MS = 400;

export interface StandInGrokOptions {
  // The key it takes. Any other is refused as the real service refuses one it doesn't know.
  readonly key: string;
}

// The realtime voice service on a local port, which behaves as its documentation has it: it checks the
// key as a socket opens, finds the end of a turn itself until it is told not to, sends the sound of a
// reply ahead of its words, and confirms each result it takes. It replies from a script.
export function startStandInGrok(options: StandInGrokOptions) {
  const sessions: StandInSession[] = [];

  const sockets = new Set<Socket>();

  const replies: StandInReply[] = [];
  const state = { count: 0, isDown: false };

  const newID = (kind: string): string => {
    state.count += 1;

    return `${kind}_${String(state.count)}`;
  };

  const emit = (socket: Socket, event: object): void => {
    socket.send(JSON.stringify(event));
  };

  const reply = (socket: Socket, next: StandInReply): void => {
    const id = newID('resp');

    emit(socket, { type: 'response.created', response: { id } });

    if ('say' in next) {
      const itemID = newID('item');

      emit(socket, {
        type: 'response.output_audio.delta',
        response_id: id,
        item_id: itemID,
        delta: Buffer.from(buildToneBytes(SOUND_MS)).toString('base64'),
      });

      emit(socket, {
        type: 'response.output_audio_transcript.done',
        response_id: id,
        item_id: itemID,
        transcript: next.say,
      });
    } else {
      for (const use of next.use) {
        emit(socket, {
          type: 'response.function_call_arguments.done',
          response_id: id,
          call_id: newID('call'),
          name: use.name,
          arguments: JSON.stringify(use.input),
        });
      }
    }

    emit(socket, { type: 'response.done', response: { id, status: 'completed' } });
  };

  const replyFromScript = (socket: Socket): void => {
    reply(socket, replies.shift() ?? { say: 'Go on.' });
  };

  const hearWords = (socket: Socket, words: string): void => {
    const itemID = newID('item');

    if (socket.data.isAutomatic) {
      emit(socket, { type: 'input_audio_buffer.speech_started', item_id: itemID });
    }

    emit(socket, { type: 'input_audio_buffer.committed', item_id: itemID });

    emit(socket, {
      type: 'conversation.item.input_audio_transcription.completed',
      item_id: itemID,
      transcript: words,
    });
  };

  const answer = (socket: Socket, event: ClientEvent): void => {
    const data = socket.data;

    if (event.type === 'session.update') {
      if (event.session !== undefined && 'turn_detection' in event.session) {
        data.isAutomatic = event.session.turn_detection !== null;
      }

      if (!data.isReady) {
        const opening = openingSession.parse(event.session);

        data.isReady = true;
        data.session.instructions = opening.instructions;
        data.session.voice = opening.voice;
        data.session.tools = opening.tools.map((tool) => tool.name);
      }

      emit(socket, { type: 'session.updated' });
    } else if (event.type === 'input_audio_buffer.append') {
      data.session.heardBytes += Buffer.from(event.audio ?? '', 'base64').length;
    } else if (event.type === 'input_audio_buffer.commit') {
      hearWords(socket, data.pendingWords ?? '');

      data.pendingWords = null;
    } else if (event.type === 'input_audio_buffer.clear') {
      emit(socket, { type: 'input_audio_buffer.cleared' });
    } else if (event.type === 'conversation.item.create' && event.item !== undefined) {
      if (event.item.type === 'function_call_output') {
        data.session.results.push(event.item.output ?? '');
      } else {
        data.session.told.push(...(event.item.content ?? []).map((one) => one.text ?? ''));
      }

      emit(socket, {
        type: 'conversation.item.added',
        item: { id: newID('item'), type: event.item.type, call_id: event.item.call_id },
      });
    } else if (event.type === 'response.create') {
      const line = SPOKEN_LINE.exec(event.response?.instructions ?? '')?.groups?.['line'];

      if (line === undefined) {
        replyFromScript(socket);
      } else {
        const said: unknown = JSON.parse(line);

        reply(socket, { say: String(said) });
      }
    } else if (event.type === 'response.cancel') {
      // Each reply is sent whole, so none is left to cancel.
      emit(socket, { type: 'error', error: { code: 'response_cancel_not_active' } });
    }
  };

  const server = Bun.serve<SocketData>({
    hostname: '127.0.0.1',
    port: 0,
    fetch: (request, serving) => {
      const url = new URL(request.url);

      if (request.headers.get('authorization') !== `Bearer ${options.key}`) {
        return Response.json({ error: 'Incorrect API key provided.' }, { status: 400 });
      }

      if (url.pathname === '/v1/api-key') {
        return Response.json({ name: 'orchard' });
      }

      if (url.pathname !== '/v1/realtime' || state.isDown) {
        return new Response(null, { status: state.isDown ? 503 : 404 });
      }

      const session: StandInSession = {
        model: url.searchParams.get('model') ?? '',
        instructions: '',
        voice: '',
        tools: [],
        told: [],
        results: [],
        heardBytes: 0,
      };

      const isUpgraded = serving.upgrade(request, {
        data: { session, isReady: false, isAutomatic: true, pendingWords: null },
      });

      return isUpgraded ? undefined : new Response(null, { status: 426 });
    },
    websocket: {
      open: (socket) => {
        sockets.add(socket);
        sessions.push(socket.data.session);

        emit(socket, { type: 'session.created' });
        emit(socket, { type: 'conversation.created' });
      },
      message: (socket, message) => {
        const sent: unknown = JSON.parse(String(message));

        answer(socket, clientEvent.parse(sent));
      },
      close: (socket) => {
        sockets.delete(socket);
      },
    },
  });

  return {
    url: server.url.href,
    sessions,

    // Adds to what it replies next, after the replies already waiting.
    script: (...next: readonly StandInReply[]) => {
      replies.push(...next);
    },
    countLeft: () => replies.length,

    // The user says this on the call that is open, and it replies from the script.
    hear: (words: string): void => {
      const socket = [...sockets].at(-1);

      invariant(socket !== undefined, 'no call has a session open');
      hearWords(socket, words);
      replyFromScript(socket);
    },

    // Drops each open session. While it is down, it opens none.
    setDown: (isDown: boolean) => {
      state.isDown = isDown;

      if (isDown) {
        for (const socket of sockets) {
          socket.close();
        }
      }
    },
    stop: () => server.stop(true),
  };
}

export type StandInGrok = ReturnType<typeof startStandInGrok>;
