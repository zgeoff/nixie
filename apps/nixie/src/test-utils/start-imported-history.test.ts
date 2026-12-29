import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { startImportedHistory } from './start-imported-history.ts';

async function setupTest(store: 'combined' | 'journey' = 'combined') {
  return {
    ...(await startImportedHistory(store)),
    photoFile: 'fle_5ypf',
    widgetFile: 'fle_785l',
  };
}

test.each([
  { store: 'combined', erasedAt: null },
  { store: 'journey', erasedAt: '2026-12-16T00:00:00.000Z' },
] as const)('it exports the known erasure details from $store', async (row) => {
  const ctx = await setupTest(row.store);
  const exported = await ctx.exportLog();

  expect(exported.eventsFor('history.owner_message', 'conversation')).toContainEqual(
    expect.objectContaining({
      payload_status: 'erased',
      payload: null,
      erased_by: null,
      erased_at: row.erasedAt,
    }),
  );
});

test('it reads an imported moment with the tool call and its result in conversation order', async () => {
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

// The import has no live task thread and the task lacks files.look. These IDs only
// check the saved sharing rules, including how they apply to a one-off run.
test('it keeps the file shared with the imported task alone and lets the user read its bytes', async () => {
  const ctx = await setupTest();
  const inTask = await ctx.readThreadFile('meterraw01', 'tasks/meterrun01');
  const inConversation = await ctx.readThreadFile('meterraw01', 'conversation');
  const text = await ctx.readFileText('meterraw01');

  expect({ inTask, inConversation, text }).toStrictEqual({
    inTask: expect.objectContaining({ name: 'raw.csv', bytes: 7 }),
    inConversation: null,
    text: '412,413',
  });
});

test('it shares a task file with a one-off run of that task alone', async () => {
  const ctx = await setupTest();
  const own = await ctx.readThreadFile('meterraw01', 'tasks/meterrun01/once000001');
  const other = await ctx.readThreadFile('meterraw01', 'tasks/otherjob01/once000001');

  expect({ own, other }).toStrictEqual({
    own: expect.objectContaining({ name: 'raw.csv', bytes: 7 }),
    other: null,
  });
});

test('it finds one run for both imported code outputs and exports the run and message payloads', async () => {
  const ctx = await setupTest();
  const runID = await ctx.readCodeRunID('meterraw01');
  const messageID = await ctx.readMessageID('SYNTH-alpha');
  const exported = await ctx.exportLog();
  const logRunID = await ctx.readCodeRunID('meterlog01');

  expect(logRunID).toBe(runID);

  expect([
    await ctx.probeCodeFile('meterraw01'),
    await ctx.probeCodeFile('meterlog01'),
    await ctx.probeCodeFile(ctx.photoFile),
  ]).toStrictEqual([true, true, false]);

  expect(exported.eventsFor('code.run-imported', runID)).toStrictEqual([
    expect.objectContaining({ payload_status: 'present' }),
  ]);

  expect(exported.eventsFor('threads.delivered', messageID)).toStrictEqual([
    expect.objectContaining({
      payload_status: 'present',
      payload: expect.stringContaining('SYNTH-alpha'),
    }),
  ]);
});

test('it forgets an imported run and still recognizes both files as code outputs', async () => {
  const ctx = await setupTest();
  const runID = await ctx.readCodeRunID('meterraw01');
  const forgotten = await ctx.forgetRun(runID);
  const exported = await ctx.exportLog();

  expect(forgotten).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    changed: runID,
    sources: [],
    value: { kind: 'forgotten', erasedEvents: 1 },
  });

  expect(exported.eventsFor('code.run-imported', runID)).toStrictEqual([
    expect.objectContaining({ payload_status: 'erased', payload: null }),
  ]);

  const logRunID = await ctx.readCodeRunID('meterlog01');

  expect(logRunID).toBe(runID);

  expect([
    await ctx.probeCodeFile('meterraw01'),
    await ctx.probeCodeFile('meterlog01'),
    await ctx.probeCodeFile(ctx.photoFile),
  ]).toStrictEqual([true, true, false]);
});

test('it keeps the imported run erased and its outputs identifiable after replay', async () => {
  const ctx = await setupTest();
  const runID = await ctx.readCodeRunID('meterraw01');
  const original = await ctx.exportLog();

  await ctx.forgetRun(runID);

  const rebuilt = await ctx.rebuild();
  const exported = await rebuilt.exportLog();

  expect([
    await rebuilt.readFileBytes('meterraw01'),
    await rebuilt.readFileBytes('meterlog01'),
  ]).toStrictEqual([new TextEncoder().encode('412,413'), new TextEncoder().encode('reading 412')]);

  const rebuiltRunID = await rebuilt.readCodeRunID('meterraw01');
  const logRunID = await rebuilt.readCodeRunID('meterlog01');

  expect([rebuiltRunID, logRunID]).toStrictEqual([runID, runID]);

  expect([
    await rebuilt.probeCodeFile('meterraw01'),
    await rebuilt.probeCodeFile('meterlog01'),
    await rebuilt.probeCodeFile(ctx.photoFile),
  ]).toStrictEqual([true, true, false]);

  expect(exported.eventsFor('code.run-imported', runID)).toStrictEqual([
    expect.objectContaining({ payload_status: 'erased', payload: null }),
  ]);

  expect(exported.archive).toStrictEqual(original.archive);

  expect(exported.eventsFor('history.tool_result', 'meterrun01')).toContainEqual(
    expect.objectContaining({
      subject_type: 'history.thread',
      payload_status: 'present',
      payload: expect.stringContaining('meterlog01'),
    }),
  );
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
  const tapped = await ctx.askReveal();
  const shown = await tapped.reveal();

  expect({ passkeyID: tapped.passkeyID, shown }).toStrictEqual({
    passkeyID: 'aaaaaaaa-0000-4000-8000-0000000000c1',
    shown: { kind: 'done', actionID: expect.any(String), value: { value: 'sow-deep-at-dawn-7' } },
  });
});

test('it refuses an imported passkey tap when the reveal names another secret', async () => {
  const ctx = await setupTest();
  const tapped = await ctx.askReveal();
  const result = await tapped.reveal({ ref: 'garden/token/1' });

  expect(result).toStrictEqual({ kind: 'tap-refused', why: 'other-purpose' });
});

test('it keeps the same revision when a widget is rewritten with the same imported picture', async () => {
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

  // A change to the picture name alone would create a revision.
  expect(written).toStrictEqual({ widgetID: 'tidewidget', revision: 3 });
});

test('it forgets the original picture and publishes the imported widget with its own copy', async () => {
  const ctx = await setupTest();
  const heron = await ctx.readImage('img_heron1');

  await ctx.actOnScreens('screens.edit-widget', {
    widgetID: 'tidewidget',
    revision: 2,
    changes: [
      { put: { path: 'index.html', text: `<img src="pictures/${heron.picture.fileID}">` } },
    ],
  });

  const before = await ctx.readPublishedRevision('tidewidget');
  const photo = await ctx.readFileBytes(ctx.photoFile);
  const listed = await ctx.listFile(ctx.photoFile);
  const photoID = await ctx.resolveFile(ctx.photoFile);
  const widgetFileID = await ctx.resolveFile(ctx.widgetFile);

  invariant(photo instanceof Uint8Array);

  const read = await ctx.forgetAndReadImage(heron.imageID);
  const opened = await ctx.openFile(photoID);
  const widgetPhoto = await ctx.readFileBytes(ctx.widgetFile);

  expect(photoID).toBe(heron.picture.fileID);
  expect(widgetFileID).not.toBe(photoID);
  expect(listed).toStrictEqual([]);

  expect(opened).toMatchObject({
    kind: 'refused',
    refusal: { kind: 'no-file' },
  });

  expect(widgetPhoto).toStrictEqual(photo);

  const published = await ctx.actOnScreens('screens.publish-widget', {
    widgetID: 'tidewidget',
    revision: 3,
  });

  const after = await ctx.readPublishedRevision('tidewidget');

  expect({ before, published, after }).toStrictEqual({
    before: 2,
    published: { instanceIDs: ['tidejetty1'], screenIDs: [] },
    after: 3,
  });

  expect(read).toMatchObject({
    kind: 'refused',
    refusal: { kind: 'forgotten', imageID: heron.imageID },
  });
});

test('it starts the imported widget at its second published revision', async () => {
  const ctx = await setupTest();
  const revision = await ctx.readPublishedRevision('tidewidget');

  expect(revision).toBe(2);
});

test('it forgets the imported message containing the photo', async () => {
  const ctx = await setupTest();
  const messageID = await ctx.readMessageID('SYNTH-alpha');

  await ctx.forgetMessage(messageID);

  const state = await ctx.readMessageState(messageID);
  const exported = await ctx.exportLog();

  expect(state).toBe('forgotten');

  expect(exported.eventsFor('threads.delivered', messageID)).toStrictEqual([
    expect.objectContaining({ payload_status: 'erased', payload: null }),
  ]);
});

test('it publishes an imported widget after you forget the message containing its photo', async () => {
  const ctx = await setupTest();
  const heron = await ctx.readImage('img_heron1');

  await ctx.actOnScreens('screens.edit-widget', {
    widgetID: 'tidewidget',
    revision: 2,
    changes: [
      { put: { path: 'index.html', text: `<img src="pictures/${heron.picture.fileID}">` } },
    ],
  });

  const messageID = await ctx.readMessageID('SYNTH-alpha');

  await ctx.forgetMessage(messageID);

  const published = await ctx.actOnScreens('screens.publish-widget', {
    widgetID: 'tidewidget',
    revision: 3,
  });

  const after = await ctx.readPublishedRevision('tidewidget');

  expect({ published, after }).toStrictEqual({
    published: { instanceIDs: ['tidejetty1'], screenIDs: [] },
    after: 3,
  });
});

test('it keeps the imported message erased and the widget published after replay', async () => {
  const ctx = await setupTest();
  const heron = await ctx.readImage('img_heron1');

  await ctx.actOnScreens('screens.edit-widget', {
    widgetID: 'tidewidget',
    revision: 2,
    changes: [
      { put: { path: 'index.html', text: `<img src="pictures/${heron.picture.fileID}">` } },
    ],
  });

  const messageID = await ctx.readMessageID('SYNTH-alpha');
  const original = await ctx.exportLog();
  const photo = await ctx.readFileBytes(ctx.photoFile);

  invariant(photo instanceof Uint8Array, 'the original photo is missing');

  await ctx.forgetMessage(messageID);
  await ctx.actOnScreens('screens.publish-widget', { widgetID: 'tidewidget', revision: 3 });

  const rebuilt = await ctx.rebuild();
  const exported = await rebuilt.exportLog();
  const state = await rebuilt.readMessageState(messageID);
  const revision = await rebuilt.readPublishedRevision('tidewidget');

  expect({ state, revision }).toStrictEqual({ state: 'forgotten', revision: 3 });

  const frame = await rebuilt.openWidget('tidejetty1');

  const picture = `pictures/${heron.picture.fileID}`;

  expect(frame.page?.body).toContain(`<img src="${picture}">`);

  const served = await frame.read(picture);

  expect(served).toStrictEqual({
    mediaType: 'image/png',
    body: photo,
  });

  expect(exported.eventsFor('threads.delivered', messageID)).toStrictEqual([
    expect.objectContaining({ payload_status: 'erased', payload: null }),
  ]);

  expect(exported.archive).toStrictEqual(original.archive);

  expect(exported.archive).toContainEqual(
    expect.objectContaining({
      subject_type: 'history.record',
      kind: 'history.project.committed',
      payload_status: 'present',
    }),
  );

  expect(exported.eventsFor('history.owner_message', 'conversation')).toContainEqual(
    expect.objectContaining({
      subject_type: 'history.thread',
      payload_status: 'present',
      payload: expect.stringContaining('SYNTH-alpha'),
    }),
  );
});

test('it reads the page text from an earlier revision of an imported widget', async () => {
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
