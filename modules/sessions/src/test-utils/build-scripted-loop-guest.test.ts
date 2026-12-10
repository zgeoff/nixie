import { expect, test } from 'bun:test';
import type { LoopHostFrame } from '@heynixie/wire/loop';
import { buildScriptedLoopGuest } from './build-scripted-loop-guest';

test('it gives its first guest to the first start', async () => {
  const scripted = buildScriptedLoopGuest([]);

  const started = await scripted.startGuest();

  expect(started).toBe(scripted.guest);
});

test('it answers the next scripted reply from a fresh guest started after the first one stopped', async () => {
  const scripted = buildScriptedLoopGuest([
    {
      kind: 'answer',
      answer: { type: 'failed', error: 'aborted', detail: 'aborted' },
      when: 'on_release',
    },
    { kind: 'answer', answer: { type: 'failed', error: 'overloaded', detail: 'try later' } },
  ]);

  const request: LoopHostFrame = {
    type: 'request',
    request: 4810,
    profile: {
      harness: 'loop',
      api: 'anthropic-messages',
      model: 'claude-test-1',
      baseURL: 'http://broker.test/anthropic',
      effort: 'high',
      cacheLifetime: 'short',
      credential: { kind: 'api_key' },
    },
    input: {
      cacheKey: '00000000-0000-4000-8000-000000000001',
      system: 'You keep the garden log.',
      tools: [],
      messages: [{ role: 'user', content: [{ type: 'text', text: 'How is bed 3?' }] }],
    },
  };

  const first = await scripted.startGuest();

  await first.send(request);
  await first.stop();

  const second = await scripted.startGuest();

  await second.send({ ...request, request: 4811 });
  await second.stop();

  const frames = await Array.fromAsync(second.frames);

  expect(frames).toStrictEqual([
    { request: 4811, type: 'failed', error: 'overloaded', detail: 'try later' },
  ]);
});

test('it releases the held answer of the live guest, not one a stopped guest held', async () => {
  const scripted = buildScriptedLoopGuest([
    {
      kind: 'answer',
      answer: { type: 'failed', error: 'aborted', detail: 'aborted' },
      when: 'on_release',
    },
    {
      kind: 'answer',
      answer: { type: 'failed', error: 'overloaded', detail: 'try later' },
      when: 'on_release',
    },
  ]);

  const request: LoopHostFrame = {
    type: 'request',
    request: 4810,
    profile: {
      harness: 'loop',
      api: 'anthropic-messages',
      model: 'claude-test-1',
      baseURL: 'http://broker.test/anthropic',
      effort: 'high',
      cacheLifetime: 'short',
      credential: { kind: 'api_key' },
    },
    input: {
      cacheKey: '00000000-0000-4000-8000-000000000001',
      system: 'You keep the garden log.',
      tools: [],
      messages: [{ role: 'user', content: [{ type: 'text', text: 'How is bed 3?' }] }],
    },
  };

  const first = await scripted.startGuest();

  await first.send(request);
  await first.stop();

  const second = await scripted.startGuest();

  await second.send({ ...request, request: 4811 });

  scripted.releaseAnswer();

  await second.stop();

  const frames = await Array.fromAsync(second.frames);

  expect(frames).toStrictEqual([
    { request: 4811, type: 'failed', error: 'overloaded', detail: 'try later' },
  ]);
});

test('it records every frame the host sends, in order', async () => {
  const scripted = buildScriptedLoopGuest([
    { kind: 'answer', answer: { type: 'failed', error: 'aborted', detail: 'aborted' } },
  ]);

  const request: LoopHostFrame = {
    type: 'request',
    request: 4810,
    profile: {
      harness: 'loop',
      api: 'anthropic-messages',
      model: 'claude-test-1',
      baseURL: 'http://broker.test/anthropic',
      effort: 'high',
      cacheLifetime: 'short',
      credential: { kind: 'api_key' },
    },
    input: {
      cacheKey: '00000000-0000-4000-8000-000000000001',
      system: 'You keep the garden log.',
      tools: [],
      messages: [{ role: 'user', content: [{ type: 'text', text: 'How is bed 3?' }] }],
    },
  };

  await scripted.guest.send(request);
  await scripted.guest.send({ type: 'abort', request: 4810 });

  expect(scripted.sent).toStrictEqual([request, { type: 'abort', request: 4810 }]);
});

test('it answers each request with the next scripted answer under the same request number', async () => {
  const scripted = buildScriptedLoopGuest([
    {
      kind: 'answer',
      answer: {
        type: 'answer',
        message: {
          role: 'assistant',
          content: [{ type: 'text', text: 'Bed 3 holds kale.' }],
          source: { provider: 'anthropic', api: 'anthropic-messages', model: 'claude-test-1' },
        },
        stop: 'end',
        usage: {
          uncachedInputTokens: 120,
          cacheReadTokens: 0,
          cacheWrite5mTokens: 0,
          cacheWrite1hTokens: 0,
          outputTokens: 40,
        },
      },
    },
    { kind: 'answer', answer: { type: 'failed', error: 'overloaded', detail: 'try later' } },
  ]);

  const request: LoopHostFrame = {
    type: 'request',
    request: 4810,
    profile: {
      harness: 'loop',
      api: 'anthropic-messages',
      model: 'claude-test-1',
      baseURL: 'http://broker.test/anthropic',
      effort: 'high',
      cacheLifetime: 'short',
      credential: { kind: 'api_key' },
    },
    input: {
      cacheKey: '00000000-0000-4000-8000-000000000001',
      system: 'You keep the garden log.',
      tools: [],
      messages: [{ role: 'user', content: [{ type: 'text', text: 'How is bed 3?' }] }],
    },
  };

  await scripted.guest.send(request);
  await scripted.guest.send({ ...request, request: 4815 });
  await scripted.guest.stop();

  const frames = await Array.fromAsync(scripted.guest.frames);

  expect(frames).toStrictEqual([
    {
      request: 4810,
      type: 'answer',
      message: {
        role: 'assistant',
        content: [{ type: 'text', text: 'Bed 3 holds kale.' }],
        source: { provider: 'anthropic', api: 'anthropic-messages', model: 'claude-test-1' },
      },
      stop: 'end',
      usage: {
        uncachedInputTokens: 120,
        cacheReadTokens: 0,
        cacheWrite5mTokens: 0,
        cacheWrite1hTokens: 0,
        outputTokens: 40,
      },
    },
    { request: 4815, type: 'failed', error: 'overloaded', detail: 'try later' },
  ]);
});

test('it answers a request with a reply the test added after it started', async () => {
  const scripted = buildScriptedLoopGuest([]);

  scripted.addReplies([
    { kind: 'answer', answer: { type: 'failed', error: 'overloaded', detail: 'try later' } },
  ]);

  await scripted.guest.send({
    type: 'request',
    request: 4810,
    profile: {
      harness: 'loop',
      api: 'anthropic-messages',
      model: 'claude-test-1',
      baseURL: 'http://broker.test/anthropic',
      effort: 'high',
      cacheLifetime: 'short',
      credential: { kind: 'api_key' },
    },
    input: {
      cacheKey: '00000000-0000-4000-8000-000000000001',
      system: 'You keep the garden log.',
      tools: [],
      messages: [{ role: 'user', content: [{ type: 'text', text: 'How is bed 3?' }] }],
    },
  });

  await scripted.guest.stop();

  const frames = await Array.fromAsync(scripted.guest.frames);

  expect(frames).toStrictEqual([
    { request: 4810, type: 'failed', error: 'overloaded', detail: 'try later' },
  ]);
});

test('it ends its frames with no answer when the script closes its channel', async () => {
  const scripted = buildScriptedLoopGuest([{ kind: 'close' }]);

  await scripted.guest.send({
    type: 'request',
    request: 4810,
    profile: {
      harness: 'loop',
      api: 'anthropic-messages',
      model: 'claude-test-1',
      baseURL: 'http://broker.test/anthropic',
      effort: 'high',
      cacheLifetime: 'short',
      credential: { kind: 'api_key' },
    },
    input: { cacheKey: 'cache-1', system: 'You keep the garden log.', tools: [], messages: [] },
  });

  const frames = await Array.fromAsync(scripted.guest.frames);

  expect(frames).toStrictEqual([]);
});

test('it refuses a frame sent after its channel closed', async () => {
  const scripted = buildScriptedLoopGuest([]);

  await scripted.guest.stop();

  expect(scripted.guest.send({ type: 'abort', request: 4810 })).rejects.toThrowWithMessage(
    Error,
    'the guest channel is closed',
  );
});

test('it refuses a request it has no scripted reply for', () => {
  const scripted = buildScriptedLoopGuest([]);

  expect(
    scripted.guest.send({
      type: 'request',
      request: 4810,
      profile: {
        harness: 'loop',
        api: 'anthropic-messages',
        model: 'claude-test-1',
        baseURL: 'http://broker.test/anthropic',
        effort: 'high',
        cacheLifetime: 'short',
        credential: { kind: 'api_key' },
      },
      input: { cacheKey: 'cache-1', system: 'You keep the garden log.', tools: [], messages: [] },
    }),
  ).rejects.toThrowWithMessage(Error, 'no scripted reply for request 4810');
});

test('it holds an answer scripted for a release until the test releases it', async () => {
  const scripted = buildScriptedLoopGuest([
    {
      kind: 'answer',
      answer: { type: 'failed', error: 'server_error', detail: 'the API failed' },
      when: 'on_release',
    },
  ]);

  await scripted.guest.send({
    type: 'request',
    request: 4810,
    profile: {
      harness: 'loop',
      api: 'anthropic-messages',
      model: 'claude-test-1',
      baseURL: 'http://broker.test/anthropic',
      effort: 'high',
      cacheLifetime: 'short',
      credential: { kind: 'api_key' },
    },
    input: { cacheKey: 'cache-1', system: 'You keep the garden log.', tools: [], messages: [] },
  });

  await scripted.guest.stop();

  const frames = await Array.fromAsync(scripted.guest.frames);

  expect(frames).toStrictEqual([]);
});

test('it sends a held answer once the test releases it', async () => {
  const scripted = buildScriptedLoopGuest([
    {
      kind: 'answer',
      answer: { type: 'failed', error: 'server_error', detail: 'the API failed' },
      when: 'on_release',
    },
  ]);

  await scripted.guest.send({
    type: 'request',
    request: 4810,
    profile: {
      harness: 'loop',
      api: 'anthropic-messages',
      model: 'claude-test-1',
      baseURL: 'http://broker.test/anthropic',
      effort: 'high',
      cacheLifetime: 'short',
      credential: { kind: 'api_key' },
    },
    input: { cacheKey: 'cache-1', system: 'You keep the garden log.', tools: [], messages: [] },
  });

  scripted.releaseAnswer();

  await scripted.guest.stop();

  const frames = await Array.fromAsync(scripted.guest.frames);

  expect(frames).toStrictEqual([
    { request: 4810, type: 'failed', error: 'server_error', detail: 'the API failed' },
  ]);
});

test('it delivers a released answer to a reader already waiting for a frame', async () => {
  const scripted = buildScriptedLoopGuest([
    {
      kind: 'answer',
      answer: { type: 'failed', error: 'server_error', detail: 'the API failed' },
      when: 'on_release',
    },
  ]);

  await scripted.guest.send({
    type: 'request',
    request: 4810,
    profile: {
      harness: 'loop',
      api: 'anthropic-messages',
      model: 'claude-test-1',
      baseURL: 'http://broker.test/anthropic',
      effort: 'high',
      cacheLifetime: 'short',
      credential: { kind: 'api_key' },
    },
    input: { cacheKey: 'cache-1', system: 'You keep the garden log.', tools: [], messages: [] },
  });

  const next = scripted.guest.frames[Symbol.asyncIterator]().next();

  scripted.releaseAnswer();

  const result = await next;

  expect(result).toStrictEqual({
    done: false,
    value: { request: 4810, type: 'failed', error: 'server_error', detail: 'the API failed' },
  });
});

test('it sends an answer scripted for an abort once the host aborts that request', async () => {
  const scripted = buildScriptedLoopGuest([
    {
      kind: 'answer',
      answer: { type: 'failed', error: 'aborted', detail: 'the host aborted the request' },
      when: 'on_abort',
    },
  ]);

  await scripted.guest.send({
    type: 'request',
    request: 4810,
    profile: {
      harness: 'loop',
      api: 'anthropic-messages',
      model: 'claude-test-1',
      baseURL: 'http://broker.test/anthropic',
      effort: 'high',
      cacheLifetime: 'short',
      credential: { kind: 'api_key' },
    },
    input: { cacheKey: 'cache-1', system: 'You keep the garden log.', tools: [], messages: [] },
  });

  await scripted.guest.send({ type: 'abort', request: 4810 });
  await scripted.guest.stop();

  const frames = await Array.fromAsync(scripted.guest.frames);

  expect(frames).toStrictEqual([
    { request: 4810, type: 'failed', error: 'aborted', detail: 'the host aborted the request' },
  ]);
});

test('it sends a stale frame under another request number before the answer', async () => {
  const scripted = buildScriptedLoopGuest([
    {
      kind: 'answer',
      answer: { type: 'failed', error: 'overloaded', detail: 'try later' },
      staleRequest: 4805,
    },
  ]);

  await scripted.guest.send({
    type: 'request',
    request: 4810,
    profile: {
      harness: 'loop',
      api: 'anthropic-messages',
      model: 'claude-test-1',
      baseURL: 'http://broker.test/anthropic',
      effort: 'high',
      cacheLifetime: 'short',
      credential: { kind: 'api_key' },
    },
    input: { cacheKey: 'cache-1', system: 'You keep the garden log.', tools: [], messages: [] },
  });

  await scripted.guest.stop();

  const frames = await Array.fromAsync(scripted.guest.frames);

  expect(frames).toStrictEqual([
    { request: 4805, type: 'failed', error: 'overloaded', detail: 'try later' },
    { request: 4810, type: 'failed', error: 'overloaded', detail: 'try later' },
  ]);
});

test('it ends its frames for a waiting reader when the host stops it', async () => {
  const scripted = buildScriptedLoopGuest([]);
  const next = scripted.guest.frames[Symbol.asyncIterator]().next();

  await scripted.guest.stop();

  const result = await next;

  expect(result).toStrictEqual({ done: true, value: undefined });
});

test('it starts a guest that refuses its request when the script closes it at the start', async () => {
  const scripted = buildScriptedLoopGuest([{ kind: 'close', at: 'start' }]);

  const started = await scripted.startGuest();

  expect(
    started.send({
      type: 'request',
      request: 4810,
      profile: {
        harness: 'loop',
        api: 'anthropic-messages',
        model: 'claude-test-1',
        baseURL: 'http://broker.test/anthropic',
        effort: 'high',
        cacheLifetime: 'short',
        credential: { kind: 'api_key' },
      },
      input: { cacheKey: 'cache-1', system: 'You keep the garden log.', tools: [], messages: [] },
    }),
  ).rejects.toThrowWithMessage(Error, 'the guest channel is closed');
});

test('it closes each guest that has not stopped on a kill, and counts them', async () => {
  const scripted = buildScriptedLoopGuest([]);

  const first = await scripted.startGuest();

  await first.stop();

  const second = await scripted.startGuest();

  expect(scripted.killGuests()).toBe(1);

  expect(second.send({ type: 'abort', request: 4810 })).rejects.toThrowWithMessage(
    Error,
    'the guest channel is closed',
  );
});

test('it counts the guests that have not stopped and leaves each one open', async () => {
  const scripted = buildScriptedLoopGuest([]);

  const first = await scripted.startGuest();

  await first.stop();

  const second = await scripted.startGuest();

  expect(scripted.countGuests()).toBe(1);
  expect(second.send({ type: 'abort', request: 4811 })).resolves.toBeUndefined();
});
