import { expect, expectTypeOf, test } from 'bun:test';
import type { Client } from '@heynixie/core';
import { bundle, start } from '@heynixie/core';
import { evaluate } from '@heynixie/evaluator';
import { createMemoryStore, fixedPolicy } from '@heynixie/fixtures';
import { notebook } from '@heynixie/notebook';
import { createFakeSpeech } from '@heynixie/voice/fake';
import { phoneCalls } from './phone-calls.ts';
import { voiceAssistant } from './voice-assistant.ts';

async function setupTest() {
  const policy = fixedPolicy(
    { 'notebook.search': 'allow', 'voice.hangUp': 'allow', 'voice.ring': 'ask' },
    'deny',
  );

  const root = voiceAssistant();
  const server = start(root, { policy, evaluate });

  const app = await server.ready;

  const notes = root.exports.store.space('notes');

  await notes.put({ id: 'note-orchard', title: 'Prune the pear trees', tag: 'orchard' });
  await notes.put({ id: 'note-kitchen', title: 'Descale the kettle', tag: 'kitchen' });

  return {
    app,
    speech: root.exports.speech,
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

test('it serves the same notebook with no calls bundle in the root', async () => {
  const store = createMemoryStore();
  const notes = notebook(store.space('notes'));

  const server = start(bundle({ features: [notes], resources: [store] }), {
    policy: fixedPolicy({ 'notebook.search': 'allow' }, 'deny'),
    evaluate,
  });

  const app = await server.ready;

  const caller = app.forActor({ id: 'owner', role: 'owner' });

  await store
    .space('notes')
    .put({ id: 'note-orchard', title: 'Prune the pear trees', tag: 'orchard' });

  const typed = await caller.run((api) => api.notebook.search({ tag: 'orchard' }));
  const program = await caller.execute({ code: 'return await api.voice.hangUp({})' });

  await server.stop();

  expect({ typed: typed.kind, program: program.kind }).toStrictEqual({
    typed: 'done',
    program: 'stopped',
  });

  expect(app.owner.activity().map((entry) => `${entry.operation}:${entry.outcome}`)).toStrictEqual([
    'notebook.search:done',
    'voice.hangUp:failed',
  ]);
});

test('it fails startup and closes speech when the call scope names an operation the root lacks', async () => {
  const speech = createFakeSpeech();

  const server = start(
    bundle({ features: [phoneCalls(speech, ['notebook.serch', 'voice.hangUp'])] }),
    {
      policy: fixedPolicy({}, 'deny'),
      evaluate,
    },
  );

  const startup = await server.ready.then(() => 'started').catch(String);
  const report = await server.stop();

  const dial = await speech
    .dial('+15550100')
    .then(() => 'dialed')
    .catch(String);

  expect({ startup, cleanupErrors: report.cleanupErrors, dial }).toStrictEqual({
    startup: expect.stringContaining('notebook.serch'),
    cleanupErrors: [],
    dial: expect.stringContaining('closed'),
  });
});

test('it types the voice client with calls and a notes-only root without them', () => {
  const notes = notebook(createMemoryStore().space('notes'));
  const notesOnly = bundle({ features: [notes] });

  type WithCalls = Client<ReturnType<typeof voiceAssistant>['features']>;

  type NotesOnly = Client<(typeof notesOnly)['features']>;

  expectTypeOf<keyof WithCalls>().toEqualTypeOf<'notebook' | 'voice' | 'describe'>();
  expectTypeOf<keyof NotesOnly>().toEqualTypeOf<'notebook' | 'describe'>();
});

test('it keeps a call to the scope it started with when the caller changes the list', async () => {
  const speech = createFakeSpeech();
  const scope = ['voice.hangUp'];

  const server = start(bundle({ features: [phoneCalls(speech, scope)] }), {
    policy: fixedPolicy({ 'voice.hangUp': 'allow', 'voice.ring': 'allow' }, 'deny'),
    evaluate,
  });

  await server.ready;

  scope.push('voice.ring');

  const line = speech.ring('+15550144', ['return await api.voice.ring({ to: "+15550199" })']);

  await line.done;

  await server.stop();

  expect(speech.dialed).toStrictEqual([]);
});
