import { expect, test } from 'bun:test';
import { defineFeature, done, field } from '@heynixie/kernel';
import type { Actor } from '@heynixie/kernel';
import { buildSubjectsService, startTestHost } from '@heynixie/kernel/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { files } from '../files.ts';
import { createOutsideStorage, createShed } from '../test-utils/index.ts';

async function setupTest() {
  const assistant: Actor = { id: 'assistant', label: 'the assistant' };
  const shed = createShed();
  const kit = defineFeature<object>()({ name: 'frame', subjects: {}, migrations: [] });
  const file = field.file({ types: ['image/*'], maxBytes: 64 });
  const tiny = field.file({ maxBytes: 1 });
  const link = z.url();
  const name = z.string();
  const linkOrFile = z.union([link, file]);
  const namedFiles = z.record(name, file);

  const inputs = {
    file: z.object({ cover: file }),
    link: z.object({ cover: linkOrFile }),
    record: z.object({ cover: namedFiles }),
    word: z.object({ cover: z.union([z.string().refine((text) => text !== 'fence'), file]) }),
    text: z.object({ cover: z.union([z.string(), file]) }),
    closed: z.union([z.strictObject({ cover: z.string() }), z.object({ cover: file })]),
    changed: z.object({ cover: file.transform((id) => ({ id })) }),
    keys: z.object({ cover: z.record(file, z.string()) }),
    set: z.object({ cover: z.preprocess((id) => new Set([id]), z.set(file)) }),
    loose: z.looseRecord(z.enum(['cover']), file),
    tight: z.object({ cover: file.pipe(tiny).pipe(file) }),
    kinds: z.union([
      z.object({ kind: z.literal('icon'), cover: tiny }),
      z.object({ kind: z.literal('photo'), cover: file }),
    ]),
  };

  const build = (input: z.ZodType) =>
    kit.operation({
      description: 'Frames a picture.',
      input,
      output: z.null(),
      impact: () => ({
        changesData: true,
        undoable: true,
        destinations: [],
        widensAccess: false,
      }),
      describe: () => ({ sentence: 'Frame a picture', fields: [] }),
      apply: () => done(null),
    });

  const testHost = await startTestHost({
    features: [
      shed.feature,
      kit.feature({
        operations: {
          'frame.file': build(inputs.file),
          'frame.link': build(inputs.link),
          'frame.record': build(inputs.record),
          'frame.word': build(inputs.word),
          'frame.text': build(inputs.text),
          'frame.closed': build(inputs.closed),
          'frame.changed': build(inputs.changed),
          'frame.keys': build(inputs.keys),
          'frame.set': build(inputs.set),
          'frame.loose': build(inputs.loose),
          'frame.tight': build(inputs.tight),
          'frame.kinds': build(inputs.kinds),
        },
      }),
    ],
    services: [
      files.create({
        storage: createOutsideStorage().storage,
        threadType: 'desk.thread',
        scrubBytes: (bytes) => bytes,
        uploads: [],
      }),
      buildSubjectsService('desk', ['thread']),
    ],
    actors: [{ id: 'user', label: 'you' }, assistant],
  });

  const inThread = (id: string, operation: string, input: unknown) =>
    testHost.host
      .capability(
        assistant,
        [
          'shed.paint',
          'frame.file',
          'frame.link',
          'frame.record',
          'frame.word',
          'frame.text',
          'frame.closed',
          'frame.changed',
          'frame.keys',
          'frame.set',
          'frame.loose',
          'frame.tight',
          'frame.kinds',
        ],
        { cause: [{ type: 'desk.thread', id }] },
      )
      .actByName(operation, input);

  return {
    inThread,
    writeTextFile: async (fileName: string, text: string) => {
      const staged = await shed.files.stage({
        name: fileName,
        mediaType: 'text/plain',
        bytes: new TextEncoder().encode(text),
      });

      const saved = await testHost.host.writePorts((wired) => shed.files.save(wired, staged, {}));

      return saved.id;
    },
    paint: async (id: string) => {
      const painted = await inThread(id, 'shed.paint', { subject: 'beans' });

      invariant(painted.kind === 'done', 'the shed paints');

      return z.object({ picture: z.string() }).parse(painted.value).picture;
    },
  };
}

test.each([
  ['one field', 'frame.file', (id: string) => ({ cover: id })],
  ['a choice of a link or a file', 'frame.link', (id: string) => ({ cover: id })],
  ['a record', 'frame.record', (id: string) => ({ cover: { front: id } })],
  [
    'a record under the name constructor',
    'frame.record',
    (id: string) => ({ cover: { constructor: id } }),
  ],
  ['a choice of a refined text or a file', 'frame.word', (id: string) => ({ cover: id })],
  [
    'the second of two objects, which the first refuses for a key it lacks',
    'frame.closed',
    (id: string) => ({ cover: id, more: true }),
  ],
  ['a field that a transform changes', 'frame.changed', (id: string) => ({ cover: id })],
  ['a set', 'frame.set', (id: string) => ({ cover: id })],
  ['a key of a loose record', 'frame.loose', (id: string) => ({ cover: id, note: 'front' })],
  ['one kind of several', 'frame.kinds', (id: string) => ({ kind: 'photo', cover: id })],
  ['the name of a key', 'frame.keys', (id: string) => ({ cover: { [id]: 'front' } })],
] as const)(
  'it refuses a text file where %s expects a picture',
  async (_name, operation, build) => {
    const ctx = await setupTest();
    const file = await ctx.writeTextFile('plans.txt', 'Beds and paths');
    const result = await ctx.inThread('task', operation, build(file));

    expect(result.kind).toBe('invalid');
  },
);

test.each([
  ['a link in a choice of a link or a file', 'frame.link', 'https://example.com/fence.png'],
  ['a text in a choice of a refined text or a file', 'frame.word', 'the old gate'],
  ['a text in a choice of a text or a file', 'frame.text', 'the old gate'],
] as const)('it takes %s', async (_name, operation, cover) => {
  const ctx = await setupTest();
  const framed = await ctx.inThread('home', operation, { cover });

  expect(framed.kind).toBe('done');
});

test.each([
  ['a field that takes only a file', 'frame.file'],
  ['a choice of a link or a file', 'frame.link'],
  ['a field that a transform changes', 'frame.changed'],
  ['a set', 'frame.set'],
  ['a key of a loose record', 'frame.loose'],
] as const)('it refuses a text that names no file in %s', async (_name, operation) => {
  const ctx = await setupTest();
  const framed = await ctx.inThread('home', operation, { cover: 'the old gate' });

  expect(framed.kind).toBe('invalid');
});

test('it holds a file to the tighter of two fields that take it in turn', async () => {
  const ctx = await setupTest();
  const picture = await ctx.paint('home');
  const framed = await ctx.inThread('home', 'frame.tight', { cover: picture });

  expect(framed.kind).toBe('invalid');
});
