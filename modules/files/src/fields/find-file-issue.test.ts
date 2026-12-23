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
        },
      }),
    ],
    services: [
      files.create({
        storage: createOutsideStorage().storage,
        userID: 'user',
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
        ],
        { cause: [{ type: 'desk.thread', id }] },
      )
      .actByName(operation, input);

  return {
    inThread,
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
  ['the name of a key', 'frame.keys', (id: string) => ({ cover: { [id]: 'front' } })],
] as const)(
  'it refuses in %s a file that only another thread may open',
  async (_name, operation, build) => {
    const ctx = await setupTest();
    const picture = await ctx.paint('home');
    const own = await ctx.inThread('home', operation, build(picture));
    const other = await ctx.inThread('task', operation, build(picture));

    expect({ own: own.kind, other: other.kind }).toStrictEqual({ own: 'done', other: 'invalid' });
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

test('it refuses a text that names no file in a field that takes only a file', async () => {
  const ctx = await setupTest();
  const framed = await ctx.inThread('home', 'frame.file', { cover: 'the old gate' });

  expect(framed.kind).toBe('invalid');
});
