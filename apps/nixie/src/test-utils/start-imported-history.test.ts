import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { startImportedHistory } from './start-imported-history.ts';

function setupTest() {
  return startImportedHistory();
}

test('it reads a v1 moment back whole, with the tool use that v1 only pointed at in its place', async () => {
  const ctx = await setupTest();
  const read = await ctx.readMoment('meterplan1');

  expect(read).toMatchObject({
    kind: 'done',
    value: {
      momentID: 'aaaaaaaa-0000-4000-8000-000000000081',
      title: 'Why the meter gets read by hand',
      isTitleYours: false,
      version: 3,
      state: 'active',
      threadID: 'conversation',
      note: { text: 'Ask again when the new meter comes.' },
      reflections: [
        { reflectionID: 'refl000001', model: 'brook-large', text: 'The reader broke.' },
      ],
      recordCount: 4,
      entries: [
        { who: 'user', text: 'SYNTH-alpha' },
        { who: 'user', text: null },
        {
          name: 'notebook.read',
          outcome: 'done',
          input: JSON.stringify({ noteID: 'meternote1' }),
          result: JSON.stringify({ body: 'Read it by hand.' }),
        },
        { who: 'assistant', text: 'Here is the meter log.' },
      ],
      next: null,
    },
  });
});

test('it opens no card for an imported task on start', async () => {
  const ctx = await setupTest();
  const listed = await ctx.listTasks();
  const questions = await ctx.listOpenQuestions();

  invariant(listed.kind === 'done', () => `no tasks: ${JSON.stringify(listed)}`);
  invariant(questions.kind === 'done', () => `the questions read ended ${questions.kind}`);

  expect({
    tasks: listed.value.tasks,
    asked: questions.value.map((question) => question.operation),
  }).toStrictEqual({
    tasks: [expect.objectContaining({ taskID: 'meterrun01', state: 'waiting' })],
    asked: [],
  });
});

test("it keeps a v1 task's file with its converted task, and out of the conversation", async () => {
  const ctx = await setupTest();
  const inTask = await ctx.openFile('meterraw01', 'tasks/meterrun01');
  const inConversation = await ctx.openFile('meterraw01', 'conversation');
  const text = await ctx.readFileText('meterraw01');

  expect({ inTask, inConversation, text }).toMatchObject({
    inTask: { kind: 'done', value: { name: 'raw.csv', bytes: 7 } },
    inConversation: { kind: 'refused', refusal: { kind: 'no-file' } },
    text: '412,413',
  });
});

test('it reads an imported file from the files folder after a start', async () => {
  const ctx = await setupTest();
  const inFolder = await ctx.readFileText('meterlog01');

  await ctx.removeFilesFolder();

  const withoutFolder = await ctx.readFileText('meterlog01');

  expect({ inFolder, withoutFolder }).toStrictEqual({
    inFolder: 'reading 412',
    withoutFolder: 'missing',
  });
});

test('it verifies an imported passkey and opens a locked entry with it', async () => {
  const ctx = await setupTest();
  const issued = await ctx.issueOperatorCode();

  invariant(issued.kind === 'done', 'the host issued no code');

  await ctx.enrol(issued.value.code);

  const tapped = await ctx.tapPasskey();

  invariant(tapped.kind === 'tapped', () => `the tap ended ${tapped.kind}`);

  expect(tapped.passkeyID).toBe('aaaaaaaa-0000-4000-8000-0000000000c1');

  const shown = await ctx.showPassword(tapped.passkeyID, tapped.presence);

  expect(shown).toMatchObject({ kind: 'done', value: { value: 'sow-deep-at-dawn-7' } });
});

test('it keeps the v1 name of a picture when a v1 widget is written anew', async () => {
  const ctx = await setupTest();
  const heron = await ctx.readImage('img_heron1');

  const page = { path: 'index.html', text: '<p>Ebb tide</p>' };

  await ctx.actOnScreens('screens.edit-widget', {
    widgetID: 'tidewidget',
    revision: 2,
    changes: [{ put: page }],
  });

  const written = await ctx.actOnScreens('screens.write-widget', {
    widgetID: 'tidewidget',
    revision: 3,
    name: 'Tide board',
    manifest: {
      description: 'The next high tide.',
      packages: ['leaflet@1.9.4'],
      images: [heron.picture.fileID],
    },
    put: [page],
  });

  // All else is the same, so only a picture that lost its v1 name would make a new revision.
  expect(written).toStrictEqual({ widgetID: 'tidewidget', revision: 3 });
});

test("it takes a v1 widget's copy of a picture with the picture that you forget", async () => {
  const ctx = await setupTest();
  const heron = await ctx.readImage('img_heron1');

  await ctx.forgetImage(heron.imageID);

  const published = await ctx.actOnScreens('screens.publish-widget', {
    widgetID: 'tidewidget',
    revision: 2,
  });

  expect(published).toMatchObject({
    kind: 'refused',
    refusal: {
      kind: 'bad-widget',
      problems: expect.arrayContaining(['A picture of the widget is gone. Take it out of images.']),
    },
  });
});

test("it takes a v1 widget's copy of a photo with the message that you forget", async () => {
  const ctx = await setupTest();

  await ctx.forgetMessage('SYNTH-alpha');

  const published = await ctx.actOnScreens('screens.publish-widget', {
    widgetID: 'tidewidget',
    revision: 2,
  });

  expect(published).toMatchObject({
    kind: 'refused',
    refusal: {
      kind: 'bad-widget',
      problems: expect.arrayContaining(['A picture of the widget is gone. Take it out of images.']),
    },
  });
});

test('it reads an older revision of a v1 widget, with the text of its page', async () => {
  const ctx = await setupTest();

  const page = await ctx.actOnScreens('screens.read-widget', {
    widgetID: 'tidewidget',
    revision: 1,
    path: 'index.html',
  });

  expect(page).toStrictEqual({
    kind: 'file',
    path: 'index.html',
    revision: 1,
    text: '<p>Low tide</p>',
    copiedText: null,
  });
});
