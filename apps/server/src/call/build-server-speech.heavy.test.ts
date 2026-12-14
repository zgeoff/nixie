import { expect, onTestFinished, test } from 'bun:test';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { sessionCookieName } from '@heynixie/contract';
import { buildGrokSpeech } from '@heynixie/speech-xai';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { createTestClient } from '../test-utils/create-test-client';
import { startInProcessNixie } from '../test-utils/start-in-process-nixie';

async function setupTest() {
  const sent: string[] = [];

  const stream = new TransformStream<string, string>();

  const writer = stream.writable.getWriter();
  const emit = (event: object) => writer.write(JSON.stringify(event));

  const speech = buildGrokSpeech({
    openSocket: () =>
      Promise.resolve({
        messages: stream.readable,
        send: (text) => sent.push(text),
        close: () => {
          void writer.close();
        },
      }),
  });

  const nixie = await startInProcessNixie({
    speech,
    beforeStart: async (files) => {
      const root = join(dirname(files.dataDir), 'definitions');

      await mkdir(join(root, 'voice'));
      await writeFile(join(root, 'nixie.yaml'), 'format: 5\n');

      await writeFile(
        join(root, 'voice', 'voice.yaml'),
        'provider: grok-voice\nmodel: grok-voice-3.0\nvoice: eve\nprice_per_minute: 0.05\n',
      );
    },
    extraConfig: ['voice:', '  provider: grok-voice', '  credential: deployment:speech'],
    extraSecrets: ['connector_credentials:', '  speech: simulated-speech'],
  });

  const api = await createTestClient(nixie);

  nixie.guest.addReplies(
    { text: 'A call started.' },
    { text: 'The route was discussed.' },
    { text: 'Report received.' },
  );

  const call = await api.client.calls.start({ clientActionID: crypto.randomUUID() });

  expect(call.relay).toBeTrue();

  const connecting = api.client.calls.connect({ callID: call.callID, sdpOffer: 'relay' });

  await waitFor(() => {
    expect(sent.length).toBeGreaterThan(0);
  });

  await emit({ type: 'session.updated' });

  const answer = await connecting;

  invariant(answer.relayTicket !== undefined, 'the call needs a relay ticket');

  const url = new URL('/rpc/calls/audio', api.url);

  url.protocol = 'ws:';

  url.searchParams.set('ticket', answer.relayTicket);

  const client = new WebSocket(url, { headers: { cookie: `${sessionCookieName}=${api.token}` } });

  const received: string[] = [];

  client.addEventListener('message', (event) => {
    const message = typeof event.data === 'string' ? event.data : 'audio';

    received.push(message);
  });

  onTestFinished(() => {
    client.close();
  });

  await waitFor(() => {
    expect(received).toContain('ready');
  });

  return { sent, received, emit, client, api, call, nixie };
}

test('it relays spoken turns, runs log.read on the host and accepts a follow-up without a hand-off', async () => {
  const ctx = await setupTest();

  expect(ctx.sent[0]).toContain('call__hang_up');
  expect(ctx.sent[0]).toContain('task__start');

  ctx.client.send(new Uint8Array(960));

  await waitFor(() => {
    expect(ctx.sent.some((text) => text.includes('input_audio_buffer.append'))).toBeTrue();
  });

  await ctx.emit({
    type: 'conversation.item.input_audio_transcription.completed',
    item_id: 'u5',
    transcript: 'Which route did we mention?',
  });

  await ctx.emit({ type: 'response.created', response: { id: 'a3' } });

  const request = {
    type: 'response.function_call_arguments.done',
    response_id: 'a3',
    call_id: 'read1',
    name: 'log__read',
    arguments: JSON.stringify({ order: 'newest', limit: 1 }),
  };

  await ctx.emit(request);
  await ctx.emit(request);
  await ctx.emit({ type: 'response.done', response: { id: 'a3', status: 'completed' } });

  await waitFor(() => {
    expect(ctx.sent.filter((text) => text.includes('function_call_output'))).toHaveLength(1);
  });

  const result = ctx.sent.find((text) => text.includes('function_call_output'));

  expect(result).toContain('Which route');

  await ctx.emit({
    type: 'conversation.item.added',
    item: { type: 'function_call_output', call_id: 'read1' },
  });

  await ctx.emit({ type: 'response.created', response: { id: 'next' } });

  await ctx.emit({
    ...request,
    response_id: 'next',
    call_id: 'read2',
    arguments: JSON.stringify({ thread: 'conversation', include: ['calls'] }),
  });

  await ctx.emit({ type: 'response.done', response: { id: 'next', status: 'completed' } });

  await waitFor(() => {
    expect(ctx.sent.filter((text) => text.includes('function_call_output'))).toHaveLength(2);
  });

  const next = ctx.sent.find((text) => text.includes('read2'));

  expect(next).toContain('entries');

  await ctx.emit({
    type: 'conversation.item.added',
    item: { type: 'function_call_output', call_id: 'read2' },
  });

  await ctx.emit({ type: 'response.created', response: { id: 'a4' } });
  await ctx.emit({ type: 'response.output_audio.delta', response_id: 'a4', delta: 'AQI=' });

  await ctx.emit({
    type: 'response.output_audio_transcript.done',
    response_id: 'a4',
    transcript: 'The scenic route.',
  });

  await ctx.emit({ type: 'response.done', response: { id: 'a4', status: 'completed' } });

  await waitFor(() => {
    expect(ctx.received).toContain('finished:3');
  });

  expect(ctx.received).toContain('audio');

  ctx.client.send('drained:3');

  await waitFor(() => {
    expect(ctx.sent.at(-1)).toContain('server_vad');
  });

  const turns = () =>
    ctx.nixie.guest.received.filter(
      (entry) => entry.owner === ctx.call.thread && entry.frame.type === 'turn',
    );

  expect(turns()).toHaveLength(0);

  const end = await ctx.api.client.calls.hangUp({
    callID: ctx.call.callID,
    clientActionID: crypto.randomUUID(),
  });

  expect(end.endedBy).toBe('you');

  await waitFor(() => {
    expect(turns()).toHaveLength(1);
  });
});
