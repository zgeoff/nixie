import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { startNotebookTestHost } from '../test-utils/start-notebook-test-host.ts';

function setupTest() {
  return startNotebookTestHost({ startMs: Date.parse('2031-05-02T08:00:00.000Z') });
}

test('it leaves private notes out of what the owner lists and finds', async () => {
  const ctx = await setupTest();

  const open = await ctx.asAssistant('notebook.write', {
    title: 'Paint colours',
    body: 'Sage for the hall.',
    tags: ['house'],
    isPrivate: false,
  });

  await ctx.asAssistant('notebook.write', {
    title: 'Gift ideas',
    body: 'A sage plant for the hall.',
    tags: ['house'],
    isPrivate: true,
  });

  const seen = {
    list: await ctx.asOwner('notebook.list', { include: 'all' }),
    find: await ctx.asOwner('notebook.find', { text: 'SAGE', include: 'all' }),
    tag: await ctx.asOwner('notebook.find', { tag: 'house' }),
  };

  const onlyOpen = [expect.objectContaining({ noteID: open.noteID })];

  expect(seen).toStrictEqual({ list: onlyOpen, find: onlyOpen, tag: onlyOpen });
});

test('it fails a list that would show a note whose text is damaged', async () => {
  const ctx = await setupTest();

  await ctx.asAssistant('notebook.write', {
    title: 'Seed order',
    body: 'Broad beans.',
    tags: [],
    isPrivate: false,
  });

  const history = await ctx.readHistory();

  const event = history.find((found) => found.kind === 'notebook.note-written');

  expect(event).toBeDefined();

  await ctx.damagePayload(event?.eventID ?? '');

  const result = await ctx.assistant().act('notebook.list', {});

  expect(result).toStrictEqual({
    kind: 'failed',
    actionID: expect.any(String),
    reason: expect.stringContaining('damaged'),
  });
});

test('it lists every note once across bounded pages, in the order of the whole list, ties included', async () => {
  const ctx = await setupTest();

  await ctx.asAssistant('notebook.write', {
    title: 'Hinge',
    body: 'Oil it.',
    tags: [],
    isPrivate: false,
  });

  await ctx.asAssistant('notebook.write', { title: 'Gutter', body: '', tags: [], isPrivate: true });

  await ctx.asAssistant('notebook.write', {
    title: 'Ladder',
    body: '',
    tags: [],
    isPrivate: false,
  });

  ctx.clock.advance(1000);

  const retired = await ctx.asAssistant('notebook.write', {
    title: 'Old paint',
    body: '',
    tags: [],
    isPrivate: false,
  });

  await ctx.asAssistant('notebook.write', {
    title: 'Lantern',
    body: '',
    tags: [],
    isPrivate: true,
  });

  await ctx.asAssistant('notebook.retire', { noteID: retired.noteID });

  ctx.clock.advance(1000);

  await ctx.asAssistant('notebook.write', {
    title: 'Mortar',
    body: '',
    tags: [],
    isPrivate: false,
  });

  const whole = await ctx.asAssistant('notebook.list', { include: 'all' });
  const page1 = await ctx.asAssistant('notebook.list', { include: 'all', limit: 2 });

  const [, last1] = page1;

  invariant(last1 !== undefined);

  const page2 = await ctx.asAssistant('notebook.list', {
    include: 'all',
    limit: 2,
    after: { editedAtMs: last1.editedAtMs, noteID: last1.noteID },
  });

  const [, last2] = page2;

  invariant(last2 !== undefined);

  const page3 = await ctx.asAssistant('notebook.list', {
    include: 'all',
    limit: 2,
    after: { editedAtMs: last2.editedAtMs, noteID: last2.noteID },
  });

  const [, last3] = page3;

  invariant(last3 !== undefined);

  const page4 = await ctx.asAssistant('notebook.list', {
    include: 'all',
    limit: 2,
    after: { editedAtMs: last3.editedAtMs, noteID: last3.noteID },
  });

  expect({ count: whole.length, pages: [...page1, ...page2, ...page3, ...page4] }).toStrictEqual({
    count: 6,
    pages: whole,
  });
});

test('it hides forgotten notes from the owner, even in a list of all notes', async () => {
  const ctx = await setupTest();

  const written = await ctx.asAssistant('notebook.write', {
    title: 'Draft letter',
    body: 'Dear council.',
    tags: [],
    isPrivate: false,
  });

  await ctx.asAssistant('notebook.forget', { noteID: written.noteID, version: 1 });

  const seen = {
    owner: await ctx.asOwner('notebook.list', { include: 'all' }),
    assistant: await ctx.asAssistant('notebook.list', { include: 'all' }),
  };

  expect(seen).toStrictEqual({
    owner: [],
    assistant: [
      expect.objectContaining({ noteID: written.noteID, state: 'forgotten', title: null }),
    ],
  });
});

test('it lists every note once across bounded pages, a forgotten note included', async () => {
  const ctx = await setupTest();

  const first = await ctx.asAssistant('notebook.write', {
    title: 'Hinge',
    body: 'Oil it.',
    tags: [],
    isPrivate: false,
  });

  await ctx.asAssistant('notebook.write', { title: 'Gutter', body: '', tags: [], isPrivate: true });

  await ctx.asAssistant('notebook.write', {
    title: 'Ladder',
    body: '',
    tags: [],
    isPrivate: false,
  });

  ctx.clock.advance(1000);

  const retired = await ctx.asAssistant('notebook.write', {
    title: 'Old paint',
    body: '',
    tags: [],
    isPrivate: false,
  });

  await ctx.asAssistant('notebook.write', {
    title: 'Lantern',
    body: '',
    tags: [],
    isPrivate: true,
  });

  await ctx.asAssistant('notebook.retire', { noteID: retired.noteID });

  ctx.clock.advance(1000);

  await ctx.asAssistant('notebook.write', {
    title: 'Mortar',
    body: '',
    tags: [],
    isPrivate: false,
  });

  await ctx.asAssistant('notebook.forget', { noteID: first.noteID, version: 1 });

  const whole = await ctx.asAssistant('notebook.list', { include: 'all' });
  const page1 = await ctx.asAssistant('notebook.list', { include: 'all', limit: 2 });

  const [, last1] = page1;

  invariant(last1 !== undefined);

  const page2 = await ctx.asAssistant('notebook.list', {
    include: 'all',
    limit: 2,
    after: { editedAtMs: last1.editedAtMs, noteID: last1.noteID },
  });

  const [, last2] = page2;

  invariant(last2 !== undefined);

  const page3 = await ctx.asAssistant('notebook.list', {
    include: 'all',
    limit: 2,
    after: { editedAtMs: last2.editedAtMs, noteID: last2.noteID },
  });

  const [, last3] = page3;

  invariant(last3 !== undefined);

  const page4 = await ctx.asAssistant('notebook.list', {
    include: 'all',
    limit: 2,
    after: { editedAtMs: last3.editedAtMs, noteID: last3.noteID },
  });

  expect({ count: whole.length, pages: [...page1, ...page2, ...page3, ...page4] }).toStrictEqual({
    count: 6,
    pages: whole,
  });
});
