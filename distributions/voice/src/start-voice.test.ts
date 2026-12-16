import { expect, expectTypeOf, test } from 'bun:test';
import type { App } from '@heynixie/core';
import { evaluate } from '@heynixie/evaluator';
import { fixedPolicy, memoryStore } from '@heynixie/fixtures';
import { knowledge } from '@heynixie/knowledge';
import { assemblePlan, plan, start } from '@heynixie/runtime';
import { fakeSpeech } from '@heynixie/voice/fake';
import { z } from 'zod';
import { phone } from './phone.ts';
import { startVoice } from './start-voice.ts';

async function setupTest() {
  const policy = fixedPolicy(
    { 'notebook.search': 'allow', 'voice.hangUp': 'allow', 'voice.ring': 'ask' },
    'deny',
  );

  const server = startVoice({ policy, evaluate });

  const app = await server.ready;

  const notes = server.store.space('notes');

  await notes.put({ id: 'note-orchard', title: 'Prune the pear trees', tag: 'orchard' });
  await notes.put({ id: 'note-kitchen', title: 'Descale the kettle', tag: 'kitchen' });

  return {
    app,
    speech: server.speech,
    stop: () => server.stop(),
    trail: (actor: string) =>
      app.owner.activity({ actor }).map((entry) => `${entry.operation}:${entry.outcome}`),
  };
}

test('it searches the notebook on a call and hangs up its own line', async () => {
  const ctx = await setupTest();

  const program = [
    'const notes = await api.notebook.search({ tag: "orchard" })',
    'await api.voice.hangUp({})',
    'return notes.length',
  ].join('\n');

  const line = ctx.speech.ring('+15550140', [
    program,
    'return await api.notebook.search({ tag: "kitchen" })',
  ]);

  const transcript = await line.done;
  const report = await ctx.stop();

  const [search] = ctx.app.owner.activity({ actor: line.id });

  expect(transcript.end).toBe('assistant');
  expect(ctx.trail(line.id)).toStrictEqual(['notebook.search:done', 'voice.hangUp:done']);

  expect(search?.result).toStrictEqual([
    { id: 'note-orchard', title: 'Prune the pear trees', tag: 'orchard' },
  ]);

  expect(report.ok).toBe(true);
});

test('it keeps ring and save out of a call even when the program guesses them', async () => {
  const ctx = await setupTest();

  const line = ctx.speech.ring('+15550141', [
    'return await api.describe("voice")',
    'return await api.voice.ring({ to: "+15550199" })',
    'return await api.notebook.save({ title: "Call me back" })',
  ]);

  await line.done;

  await ctx.stop();

  const notes = ctx.app.owner.activity({ actor: line.id });

  expect(ctx.trail(line.id)).toStrictEqual([
    'describe:done',
    'voice.ring:failed',
    'notebook.save:failed',
  ]);

  expect(JSON.stringify(notes[0]?.result)).not.toMatch(/\bring\b/iu);
  expect(ctx.speech.dialed).toStrictEqual([]);
  expect(ctx.app.owner.pending()).toStrictEqual([]);
});

test('it refuses a program that names another call to hang up', async () => {
  const ctx = await setupTest();

  const other = ctx.speech.ring('+15550142', [
    'return await api.notebook.search({ tag: "orchard" })',
  ]);

  const line = ctx.speech.ring('+15550143', [
    `return await api.voice.hangUp({ call: "${other.id}" })`,
  ]);

  await line.done;

  const otherTranscript = await other.done;

  await ctx.stop();

  expect(ctx.trail(line.id)).toStrictEqual(['voice.hangUp:failed']);
  expect(otherTranscript.end).toBe('caller');
});

test('it serves the same notebook with no voice package assembled', async () => {
  const store = memoryStore();

  await store.open();

  await store
    .space('notes')
    .put({ id: 'note-orchard', title: 'Prune the pear trees', tag: 'orchard' });

  const app = assemblePlan(
    plan({
      store,
      policy: fixedPolicy({ 'notebook.search': 'allow' }, 'deny'),
      features: [knowledge(store)],
      evaluate,
    }),
  );

  const caller = app.forActor({ id: 'owner', role: 'owner' });

  const typed = await caller.run((api) => api.notebook.search({ tag: 'orchard' }));
  const program = await caller.execute({ code: 'return await api.voice.hangUp({})' });

  await store.close();

  expect({ typed, program }).toStrictEqual({
    typed: {
      kind: 'done',
      steps: [expect.objectContaining({ operation: 'notebook.search', outcome: 'done' })],
      result: [{ id: 'note-orchard', title: 'Prune the pear trees', tag: 'orchard' }],
    },
    program: {
      kind: 'stopped',
      steps: [expect.objectContaining({ operation: 'voice.hangUp', outcome: 'failed' })],
      reason: 'unavailable operation voice.hangUp',
    },
  });

  expect(app.owner.activity().map((entry) => `${entry.operation}:${entry.outcome}`)).toStrictEqual([
    'notebook.search:done',
    'voice.hangUp:failed',
  ]);
});

test('it fails startup when the call scope names an operation the app lacks', async () => {
  const calls = phone(fakeSpeech(), ['notebook.serch', 'voice.hangUp']);

  const planned = plan({
    store: memoryStore(),
    policy: fixedPolicy({}, 'deny'),
    features: [calls],
    evaluate,
  });

  const server = start(planned);

  const startup = await server.ready.then(() => 'started').catch(String);
  const report = await server.stop();

  expect(startup).toContain('notebook.serch');
  expect(report.cleanupErrors).toStrictEqual([]);
});

test('it opens no store when the call scope fails startup', async () => {
  const store = memoryStore();
  const calls = phone(fakeSpeech(), ['notebook.serch']);
  const server = start(plan({ store, policy: fixedPolicy({}, 'deny'), features: [calls] }));

  await server.ready.catch(String);
  await server.stop();

  expect(store.space('notes').list(z.unknown())).rejects.toThrow('store is not open');
});

type ClientOf<A> = A extends App<infer C> ? C : never;

test('it types the client with and without the phone bundle', () => {
  const store = memoryStore();
  const library = knowledge(store);
  const policy = fixedPolicy({}, 'deny');
  const calls = phone(fakeSpeech(), []);
  const withPhone = assemblePlan(plan({ store, policy, features: [library, calls] }));
  const withoutPhone = assemblePlan(plan({ store, policy, features: [library] }));

  type Full = ClientOf<typeof withPhone>;

  type Notes = ClientOf<typeof withoutPhone>;

  expectTypeOf<Parameters<Full['voice']['hangUp']>>().toEqualTypeOf<[Record<string, never>]>();
  expectTypeOf<Parameters<Notes['notebook']['search']>>().toEqualTypeOf<[{ tag: string }]>();
  expectTypeOf<Notes>().not.toHaveProperty('voice');

  expect(withoutPhone.forActor({ id: 'owner', role: 'owner' }).execute.index).toStrictEqual([
    { feature: 'notebook', summary: 'Find and save notes', operations: ['search', 'save'] },
  ]);
});
