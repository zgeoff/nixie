import type { AudioDevice, OpenSpeech, SpeechEvent, SpeechRequest } from '@heynixie/calls';
import { ignoreRejection } from '@zgeoff/std';
import { z } from 'zod';
import { createTurns } from './create-turns';
import type { GrokSession, SpeechSocket } from './types';

const incoming = z.object({
  type: z.string(),
  response_id: z.string().optional(),
  item: z
    .object({
      call_id: z.string().optional(),
      id: z.string().optional(),
      type: z.string().optional(),
    })
    .optional(),
  item_id: z.string().optional(),
  response: z.object({ id: z.string(), status: z.string().optional() }).optional(),
  transcript: z.string().optional(),
  delta: z.string().optional(),
  name: z.string().optional(),
  arguments: z.string().optional(),
  call_id: z.string().optional(),
  error: z.object({ code: z.string().nullish() }).optional(),
});

const format = { type: 'audio/pcm', rate: 24_000 };

export function openGrokSession(
  socket: SpeechSocket,
  input: OpenSpeech,
  remove: () => void,
): GrokSession {
  const ready = Promise.withResolvers<boolean>();
  let output: ReadableStreamDefaultController<SpeechEvent>;

  const events = new ReadableStream<SpeechEvent>({
    start: (controller) => {
      output = controller;
    },
  });

  let device: AudioDevice | null = null;
  let closed = false;
  let connected = false;
  let responseID: string | null = null;

  const awaiting = new Set<string>();

  let receipt: ReturnType<typeof Promise.withResolvers<boolean>> | undefined;
  let resultTimer: ReturnType<typeof setTimeout> | undefined;
  let clearing = false;
  let clearTimer: ReturnType<typeof setTimeout> | undefined;
  let recovered = false;

  const fresh = new Set<string>();
  const abandoned = new Set<string>();

  const settleResults = (accepted: boolean) => {
    receipt?.resolve(accepted);
    receipt = undefined;

    awaiting.clear();

    clearTimeout(resultTimer);
  };

  let pendingID: string | null = null;
  let pending: SpeechRequest[] = [];
  let rounds = 0;
  let playback = 0;
  let followup = false;

  const outputItems = new Set<string>();

  let playing = false;
  let finished = false;
  let transcript = '';
  let notice: string | null = null;

  const seen = new Set<string>();
  const heard = new Set<string>();
  const names = new Map(input.tools?.map((tool) => [tool.name.replaceAll('.', '__'), tool]));

  const waiting = setTimeout(() => {
    close('the provider sent no session within 12 s');
  }, 12_000);

  let attachTimer: ReturnType<typeof setTimeout> | undefined;
  let settlement: ReturnType<typeof setTimeout> | undefined;

  const emit = (event: SpeechEvent) => {
    if (!closed) {
      output.enqueue(event);
    }
  };

  // a reason marks a close that nobody asked for, which drops the call
  const close = (dropReason: string | null = null) => {
    if (closed) {
      return;
    }

    if (playing) {
      recordSpeech(true);
    }

    if (dropReason !== null) {
      emit({ kind: 'dropped', reason: dropReason });
    }

    closed = true;

    settleResults(false);
    clearTimeout(clearTimer);
    remove();

    ready.resolve(false);

    clearTimeout(waiting);
    clearTimeout(attachTimer);
    clearTimeout(settlement);

    socket.close();
    device?.close();
    output.close();
  };

  const send = (event: object) => {
    if (closed) {
      return;
    }

    try {
      socket.send(JSON.stringify(event));
    } catch (error) {
      close(`a send failed: ${getMessage(error)}`);
    }
  };

  const recordSpeech = (cut: boolean) => {
    if (playing && transcript === '') {
      transcript = '[Transcript unavailable]';
    }

    if (transcript !== '') {
      emit({
        kind: 'spoke',
        text: transcript,
        heardChars: cut ? 0 : transcript.length,
        ...(cut ? { playbackUnknown: true as const } : {}),
      });
    }

    transcript = '';
  };

  const turns = createTurns(send, () => {
    settleResults(false);

    followup = false;

    if (playing) {
      recordSpeech(true);

      for (const itemID of outputItems) {
        send({ type: 'conversation.item.delete', item_id: itemID });
      }

      outputItems.clear();
    }

    playing = false;
    finished = false;
    pendingID = null;
    pending = [];
    rounds = 0;
    device?.send('heard');
    emit({ kind: 'started' });
  });

  const recover = () => {
    if (closed) {
      return;
    }

    const stage = turns.recover();

    if (stage === null) {
      return;
    }

    clearTimeout(settlement);

    pending = [];
    pendingID = null;
    responseID = null;
    clearing = true;
    recovered = true;

    fresh.clear();

    clearTimer = setTimeout(() => {
      close('the provider did not clear its audio within 5 s');
    }, 5000);

    device?.send(`retry:${stage}`);
  };

  const receive = (data: Uint8Array | string) => {
    if (closed) {
      return;
    }

    if (typeof data !== 'string') {
      if (data.length !== 960) {
        close('the device sent an audio frame of the wrong size');

        return;
      }

      send({ type: 'input_audio_buffer.append', audio: Buffer.from(data).toString('base64') });

      return;
    }

    if (data.startsWith('drained:')) {
      if (data !== `drained:${String(playback)}` || !finished) {
        return;
      }

      turns.signal('drained');

      finished = false;
      playing = false;

      recordSpeech(false);

      outputItems.clear();

      if (pendingID === null && !followup && !receipt) {
        emit({ kind: 'played' });
      }
    } else if (data === 'overlap' || data === 'quiet') {
      if (turns.signal(data)) {
        clearTimeout(settlement);

        settlement = setTimeout(recover, 5000);
      }
    } else {
      close('the device sent an unknown signal');
    }
  };

  const inform = (text: string) => {
    send({
      type: 'conversation.item.create',
      item: { type: 'message', role: 'user', content: [{ type: 'input_text', text }] },
    });
  };

  const say = (text: string) => {
    if (!device) {
      notice = text;

      return;
    }

    send({
      type: 'response.create',
      response: { instructions: `Speak this notice verbatim: ${JSON.stringify(text)}` },
    });
  };

  const readEvent = (event: z.infer<typeof incoming>) => {
    if (!connected) {
      if (event.type === 'error') {
        close('the provider refused the session');

        return;
      }

      if (event.type === 'session.updated') {
        connected = true;

        clearTimeout(waiting);

        attachTimer = setTimeout(() => {
          close('no device attached within 15 s');
        }, 15_000);

        ready.resolve(true);
      }

      return;
    }

    if (clearing) {
      if (event.type === 'input_audio_buffer.cleared') {
        clearTimeout(clearTimer);

        clearing = false;
      }

      if (event.item_id !== undefined) {
        abandoned.add(event.item_id);
      }

      return;
    }

    if (event.type === 'conversation.item.added' || event.type === 'conversation.item.created') {
      const callID = event.item?.call_id;

      if (callID !== undefined && awaiting.delete(callID) && awaiting.size === 0) {
        settleResults(true);

        followup = true;

        turns.requestFollowup();
      }

      return;
    }

    if (event.response_id !== undefined && event.response_id !== responseID) {
      return;
    }

    if (event.type === 'input_audio_buffer.speech_started') {
      turns.speechStarted();

      if (recovered && event.item_id !== undefined && turns.acceptsTranscript()) {
        fresh.add(event.item_id);
      }

      return;
    }

    if (event.type === 'input_audio_buffer.committed') {
      if (recovered && event.item_id !== undefined && turns.acceptsTranscript()) {
        fresh.add(event.item_id);
      }

      if (!turns.acceptsTranscript() && event.item_id !== undefined) {
        abandoned.add(event.item_id);
      }

      if (turns.committed()) {
        clearTimeout(settlement);
      }

      return;
    }

    if (event.type === 'conversation.item.input_audio_transcription.completed') {
      if (
        !turns.acceptsTranscript() ||
        (event.item_id !== undefined && abandoned.has(event.item_id))
      ) {
        return;
      }

      if (recovered && (event.item_id === undefined || !fresh.delete(event.item_id))) {
        return;
      }

      if (event.item_id !== undefined && heard.has(event.item_id)) {
        return;
      }

      if (event.item_id !== undefined) {
        heard.add(event.item_id);
      }

      if (event.transcript !== undefined && event.transcript.trim() !== '') {
        emit({ kind: 'heard', text: event.transcript, startedAtMs: 0, endedAtMs: 0 });
      }

      return;
    }

    if (event.type === 'response.created') {
      if (!event.response || !turns.startReply()) {
        return;
      }

      followup = false;
      playback++;
      responseID = event.response.id;
      pending = [];
      finished = false;
      device?.send(`response:${String(playback)}`);

      return;
    }

    if (event.type === 'error') {
      if (event.error?.code === 'response_cancel_not_active') {
        turns.cancelInactive();

        return;
      }

      if (turns.isInterrupted()) {
        recover();
      } else {
        close(describeProviderError(event.error?.code));
      }

      return;
    }

    if (responseID === null) {
      return;
    }

    if (
      event.type === 'response.output_audio.delta' &&
      event.delta !== undefined &&
      turns.playAudio()
    ) {
      if (event.item_id !== undefined) {
        outputItems.add(event.item_id);
      }

      playing = true;
      device?.send(new Uint8Array(Buffer.from(event.delta, 'base64')));
    }

    if (
      event.type === 'response.output_audio_transcript.done' &&
      event.transcript !== undefined &&
      turns.acceptsTools()
    ) {
      transcript += event.transcript;
    }

    if (event.type === 'response.function_call_arguments.done' && turns.acceptsTools()) {
      if (
        event.name === undefined ||
        event.call_id === undefined ||
        event.arguments === undefined ||
        seen.has(event.call_id)
      ) {
        return;
      }

      const tool = names.get(event.name);

      if (!tool || pending.length >= 16) {
        close('the model asked for an unknown tool, or for too many at once');

        return;
      }

      seen.add(event.call_id);
      pending.push({ id: event.call_id, name: tool.name, arguments: event.arguments });
    }

    if (event.type !== 'response.done' || event.response?.id !== responseID) {
      return;
    }

    const completed = responseID;

    responseID = null;

    if (!turns.finishReply()) {
      return;
    }

    if (event.response.status !== 'completed') {
      pending = [];
      device?.send('retry');
    }

    if (pending.length > 0) {
      if (++rounds > 5) {
        close('the model asked for tools in more than 5 rounds in a row');

        return;
      }

      pendingID = completed;

      emit({ kind: 'requests', responseID: completed, requests: pending });
    } else {
      rounds = 0;
    }

    if (playing) {
      finished = true;
      device?.send(`finished:${String(playback)}`);
    } else if (pendingID === null && !receipt && !followup) {
      emit({ kind: 'silent' });
    }
  };

  const read = async () => {
    try {
      for await (const text of socket.messages) {
        if (closed) {
          return;
        }

        readEvent(incoming.parse(JSON.parse(text)));
      }
    } catch (error) {
      close(describeReadFailure(error));
    } finally {
      close('the provider closed the socket');
    }
  };

  send({
    type: 'session.update',
    session: {
      resumption: { enabled: false },
      instructions: input.instructions,
      voice: input.voice,
      turn_detection: { type: 'server_vad' },
      audio: { input: { format }, output: { format } },
      tools: Array.from(names, ([name, tool]) => ({
        type: 'function',
        name,
        description: tool.description,
        parameters: tool.inputSchema,
      })),
    },
  });

  ignoreRejection(read(), 'a failed read closes the session with its reason');

  return {
    events,
    ready: ready.promise,
    attach: (client) => {
      if (device || closed) {
        return null;
      }

      clearTimeout(attachTimer);

      device = client;

      if (notice !== null) {
        say(notice);
      }

      return {
        receive,
        end: () => {
          close('the device closed the audio');
        },
      };
    },
    say,
    inform,
    results: (id, results) => {
      if (id !== pendingID || closed || receipt) {
        return Promise.resolve(false);
      }

      if (
        results.length !== pending.length ||
        results.some((result, index) => result.id !== pending[index]?.id)
      ) {
        close('the tool results do not match the requests');

        return Promise.resolve(false);
      }

      const batch = Promise.withResolvers<boolean>();

      receipt = batch;

      resultTimer = setTimeout(() => {
        close('the provider did not take the tool results within 5 s');
      }, 5000);

      pendingID = null;
      pending = [];

      for (const result of results) {
        awaiting.add(result.id);

        send({
          type: 'conversation.item.create',
          item: { type: 'function_call_output', call_id: result.id, output: result.text },
        });
      }

      return batch.promise;
    },
    close: () => {
      close();
    },
  };
}

function getMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);

  return message.slice(0, 200);
}

// The reason goes to the log, so it holds a code only when it looks like one.
function describeProviderError(code: string | null | undefined): string {
  return code !== null && code !== undefined && /^[\w.-]{1,64}$/u.test(code)
    ? `the provider sent the error ${code}`
    : 'the provider sent an error with no readable code';
}

// The message of a parse error can quote what the provider sent, so the reason never holds it.
function describeReadFailure(error: unknown): string {
  if (error instanceof SyntaxError) {
    return 'the provider sent text that is not JSON';
  }

  if (error instanceof z.ZodError) {
    const fields = error.issues.map((issue) => issue.path.join('.')).filter((path) => path !== '');

    return fields.length === 0
      ? 'the provider sent JSON that is not an event'
      : `the provider sent an event with an unreadable ${fields.join(', ')}`;
  }

  return `an event failed: ${getMessage(error)}`;
}
