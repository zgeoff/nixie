import { createToolRunner, tools, type RequestItem } from './tools';
import { createTurns, type PlaybackSignal } from './turns';

const format = { type: 'audio/pcm', rate: 24000 };
const session = {
  instructions: [
    'Speak natural English in a warm conversational voice. Give short direct replies. Wait for the caller to begin.',
    'You are in an isolated voice trial. Use only the simulated tools. Never claim real actions or access to private data.',
    'Call functions silently. Do not announce lookups or narrate work. Speak only the final answer.',
    'For a reference to trains in a text conversation, call recent_text. Wait for its result before requesting a platform using its exact code. Never read out codes.',
    'Only look up the calendar if asked. A background task is simulated. Report it as pending.',
  ].join(' '),
  voice: 'eve',
  tools,
  turn_detection: { type: 'server_vad' },
  audio: { input: { format }, output: { format } },
};

export interface Call {
  signal(event: PlaybackSignal): void;
  send(samples: Uint8Array): void;
  close(): void;
}

export function openGrok(
  key: string,
  client: { send(data: string | Uint8Array): unknown; close(): void },
): Call {
  const socket = new WebSocket('wss://api.x.ai/v1/realtime?model=grok-voice-3.0', {
    headers: { Authorization: 'Bearer ' + key },
  });
  const run = createToolRunner();
  let ready = false,
    closed = false,
    rounds = 0;
  const pending: RequestItem[] = [];
  const seen = new Set<string>();
  let settlement: ReturnType<typeof setTimeout> | undefined;
  const timer = setTimeout(() => close('Time limit reached'), 180000);
  const opening = setTimeout(() => close('Connection timed out'), 12000);
  function close(reason: string) {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    clearTimeout(settlement);
    clearTimeout(opening);
    socket.close();
    client.send(JSON.stringify({ type: 'end', reason }));
    client.close();
  }
  function send(message: object) {
    socket.send(JSON.stringify(message));
  }
  const heard = () => client.send('{"type":"heard"}');
  const turns = createTurns(send, heard);
  function recover() {
    if (closed || socket.readyState !== WebSocket.OPEN) return;
    const stage = turns.recover();
    if (!stage) return;
    clearTimeout(settlement);
    pending.length = rounds = 0;
    client.send(JSON.stringify({ type: 'retry', stage }));
  }
  socket.onopen = () => send({ type: 'session.update', session });
  socket.onclose = () => close('Speech service disconnected');
  socket.onerror = () => close('Speech service unavailable');
  socket.onmessage = ({ data }) => {
    if (closed) return;
    try {
      const event = JSON.parse(String(data));
      switch (event.type) {
        case 'session.updated':
          if (ready) break;
          clearTimeout(opening);
          ready = true;
          client.send('{"type":"ready"}');
          break;
        case 'input_audio_buffer.speech_started':
          turns.speechStarted();
          break;
        case 'input_audio_buffer.committed':
          if (turns.committed()) clearTimeout(settlement);
          break;
        case 'response.created':
          if (turns.startReply()) client.send('{"type":"response"}');
          break;
        case 'response.output_audio.delta':
          if (turns.playAudio()) client.send(Buffer.from(event.delta, 'base64'));
          break;
        case 'response.function_call_arguments.done':
          if (!turns.acceptsTools()) break;
          if (
            typeof event.call_id !== 'string' ||
            typeof event.arguments !== 'string' ||
            typeof event.name !== 'string'
          )
            return close('Incomplete request');
          if (seen.has(event.call_id)) break;
          seen.add(event.call_id);
          if (seen.size > 36) return close('Tool limit reached');
          pending.push({ id: event.call_id, name: event.name, arguments: event.arguments });
          break;
        case 'response.done': {
          if (!turns.finishReply()) {
            pending.length = 0;
            rounds = 0;
            break;
          }
          client.send('{"type":"finished"}');
          if (event.response?.status !== 'completed') {
            pending.length = 0;
            rounds = 0;
            if (event.response?.status !== 'cancelled') client.send('{"type":"retry"}');
            break;
          }
          if (!pending.length) {
            rounds = 0;
            break;
          }
          if (++rounds > 5) return close('Too many consecutive lookups');
          const batch = pending.splice(0);
          const results = run(batch);
          for (const [index, request] of batch.entries()) {
            const result = results[index];
            if (!result) return close('Incomplete result');
            client.send(
              JSON.stringify({ type: 'tool', name: result.allowed ? request.name : 'refused' }),
            );
            send({
              type: 'conversation.item.create',
              item: { type: 'function_call_output', call_id: request.id, output: result.text },
            });
          }
          turns.requestFollowup();
          break;
        }
        case 'error':
          if (ready && event.error?.code === 'response_cancel_not_active') {
            turns.cancelInactive();
            break;
          }
          if (ready && socket.readyState === WebSocket.OPEN) {
            if (turns.isInterrupted()) {
              client.send('{"type":"interruption_error"}');
              recover();
              break;
            }
            pending.length = 0;
            turns.finishReply();
            client.send('{"type":"finished"}');
            client.send('{"type":"retry"}');
            break;
          }
          close('Speech service refused the request');
      }
    } catch {
      close('Invalid speech response');
    }
  };
  return {
    signal(event) {
      if (ready && !closed && socket.readyState === WebSocket.OPEN && turns.signal(event)) {
        clearTimeout(settlement);
        settlement = setTimeout(recover, 5000);
      }
    },
    send(samples) {
      if (ready && !closed && socket.readyState === WebSocket.OPEN)
        send({ type: 'input_audio_buffer.append', audio: Buffer.from(samples).toString('base64') });
    },
    close: () => close('Call ended'),
  };
}
