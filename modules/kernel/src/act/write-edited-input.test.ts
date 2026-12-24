import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { startTestBoard } from '../questions/test-utils/start-test-board.ts';
import { waitForAbort } from './test-utils/wait-for-abort.ts';

test('it gives the edits of an approved action to its apply and to whoever reads its result', async () => {
  const ctx = await startTestBoard();
  const actionID = await ctx.pin('Water the beans');
  const answered = await ctx.approve([{ path: ['text'], value: 'Water the peas' }]);

  await ctx.testHost.runWorker('kernel.due');

  const edits = [{ path: ['text'], label: 'Text', value: 'Water the peas' }];

  const result = {
    kind: 'done' as const,
    actionID,
    value: { card: expect.any(String) },
    sources: [{ type: 'board.card', id: expect.any(String) }],
    edits,
  };

  invariant(answered.kind === 'done', answered.kind);

  const read = await ctx.readResult(actionID);

  expect({
    applied: ctx.outside.applied,
    answered: answered.value,
    read,
    told: ctx.testHost.notices.map((notice) => notice.result),
  }).toStrictEqual({
    applied: [{ text: 'Water the peas', edits }],
    answered: { kind: 'answered', result },
    read: result,
    told: [{ ...result, changed: 'Water the peas' }],
  });
});

test('it queues the card as shown when the edit equals it', async () => {
  const ctx = await startTestBoard();
  const actionID = await ctx.pin('Water the beans');

  await ctx.approve([{ path: ['text'], value: 'Water the beans' }]);

  const result = await ctx.readResult(actionID);
  const edited = await ctx.testHost.readKindPayloads('kernel.action-edited');

  expect({ applied: ctx.outside.applied, result, edited }).toStrictEqual({
    applied: [{ text: 'Water the beans', edits: [] }],
    result: {
      kind: 'done',
      actionID,
      value: { card: expect.any(String) },
      sources: [{ type: 'board.card', id: expect.any(String) }],
    },
    edited: [],
  });
});

test('it names a private line that changed, and gives its words to the apply alone', async () => {
  const ctx = await startTestBoard();
  const actionID = await ctx.pin('beans', { isPrivate: true });

  await ctx.approve([{ path: ['text'], value: 'peas' }]);

  const result = await ctx.readResult(actionID);

  expect({ applied: ctx.outside.applied, result }).toStrictEqual({
    applied: [
      { text: 'peas', edits: [{ path: ['text'], label: 'Text', value: 'peas', isPrivate: true }] },
    ],
    result: {
      kind: 'done',
      actionID,
      value: { card: expect.any(String) },
      sources: [{ type: 'board.card', id: expect.any(String) }],
      edits: [{ path: ['text'], label: 'Text', isPrivate: true }],
    },
  });
});

test('it cuts a secret nixie knows out of an edit', async () => {
  const ctx = await startTestBoard();
  const actionID = await ctx.pin('beans');

  await ctx.approve([{ path: ['text'], value: 'try violet-key' }]);

  const result = await ctx.readResult(actionID);

  expect(result).toStrictEqual({
    kind: 'done',
    actionID,
    value: { card: expect.any(String) },
    sources: [{ type: 'board.card', id: expect.any(String) }],
    edits: [{ path: ['text'], label: 'Text', value: 'try [cut]' }],
  });
});

test('it still gives the edits after the prepare of the approved action failed', async () => {
  const ctx = await startTestBoard();
  const actionID = await ctx.pin('beans');

  ctx.outside.prepare = () => Promise.reject(new Error('the board fell'));

  await ctx.approve([{ path: ['text'], value: 'peas' }]);

  const result = await ctx.readResult(actionID);

  expect(result).toStrictEqual({
    kind: 'failed',
    actionID,
    reason: 'prepare failed: the board fell',
    edits: [{ path: ['text'], label: 'Text', value: 'peas' }],
  });
});

test('it still gives the edits after a crash in the prepare of the approved action', async () => {
  const ctx = await startTestBoard();
  const actionID = await ctx.pin('beans');

  const started = Promise.withResolvers<undefined>();

  ctx.outside.prepare = () => {
    started.resolve(undefined);

    return new Promise(() => {});
  };

  void ctx.approve([{ path: ['text'], value: 'peas' }]);

  await started.promise;

  const next = await ctx.testHost.crash(ctx.rebuild());
  const read = await next.capability().act('kernel.result', { actionID });

  invariant(read.kind === 'done', read.kind);

  expect(read.value).toStrictEqual({
    result: {
      kind: 'failed',
      actionID,
      reason: expect.any(String),
      edits: [{ path: ['text'], label: 'Text', value: 'peas' }],
    },
    input: { kind: 'present', value: { text: 'peas' } },
    card: null,
  });
});

test('it still gives the edits after a rule denied the approved action in its commit', async () => {
  const ctx = await startTestBoard();
  const actionID = await ctx.pin('beans');

  ctx.outside.prepare = () => {
    ctx.outside.refused = 'peas';

    return Promise.resolve();
  };

  await ctx.approve([{ path: ['text'], value: 'peas' }]);

  const result = await ctx.readResult(actionID);

  expect(result).toStrictEqual({
    kind: 'denied',
    actionID,
    reason: { text: 'not that word', credits: [] },
    edits: [{ path: ['text'], label: 'Text', value: 'peas' }],
  });
});

test('it keeps no edit of an approval that a rule denied before the claim, and leaves the card open', async () => {
  const ctx = await startTestBoard();

  await ctx.pin('beans');

  ctx.outside.refused = 'peas';

  await ctx.approve([{ path: ['text'], value: 'peas' }]);

  const edited = await ctx.testHost.readKindPayloads('kernel.action-edited');
  const card = await ctx.readCard();

  expect({ edited, card }).toStrictEqual({
    edited: [],
    card: { questionID: expect.any(String), seenDescriptionVersion: expect.any(String) },
  });
});

test('it gives no edit once the action is forgotten', async () => {
  const ctx = await startTestBoard();
  const actionID = await ctx.pin('beans');

  await ctx.approve([{ path: ['text'], value: 'peas' }]);
  await ctx.you.act('kernel.forget', { subject: { type: 'kernel.action', id: actionID } });

  const result = await ctx.readResult(actionID);

  expect(result).toStrictEqual({
    kind: 'failed',
    actionID,
    reason: 'the record of this action was forgotten',
  });
});

test('it cuts off the prepare of an approved action that is forgotten, and keeps no word of its edit', async () => {
  const ctx = await startTestBoard();
  const actionID = await ctx.pin('beans');

  const started = Promise.withResolvers<undefined>();

  ctx.outside.prepare = (signal) => {
    started.resolve(undefined);

    return waitForAbort(signal);
  };

  const approving = ctx.approve([{ path: ['text'], value: 'peas' }]);

  await started.promise;

  await ctx.you.act('kernel.forget', { subject: { type: 'kernel.action', id: actionID } });

  const answered = await approving;
  const kept = await ctx.testHost.readKindPayloads('kernel.action-started');

  expect({
    applied: ctx.outside.applied,
    result: answered.kind === 'done' && 'result' in answered.value ? answered.value.result : null,
  }).toStrictEqual({
    applied: [],
    result: {
      kind: 'failed',
      actionID,
      reason: 'A forget came during this action, so nixie kept nothing from it.',
    },
  });

  expect(JSON.stringify(kept)).not.toInclude('peas');
});

test('it keeps the words of a private line out of why its action failed', async () => {
  const ctx = await startTestBoard();
  const actionID = await ctx.pin('beans', { isPrivate: true });

  ctx.outside.prepare = () => Promise.reject(new Error('no room for peas'));

  const answered = await ctx.approve([{ path: ['text'], value: 'peas' }]);

  await ctx.testHost.runWorker('kernel.due');

  const result = await ctx.readResult(actionID);
  const found = await ctx.you.act('kernel.activity', { query: 'peas' });

  expect({
    found: found.kind === 'done' ? found.value.records : null,
    result,
    answered: answered.kind === 'done' && 'result' in answered.value ? answered.value.result : null,
  }).toStrictEqual({
    found: [],
    result: {
      kind: 'failed',
      actionID,
      reason: 'prepare failed: no room for peas',
      isPrivate: true,
      edits: [{ path: ['text'], label: 'Text', isPrivate: true }],
    },
    answered: {
      kind: 'failed',
      actionID,
      reason: 'The reason is private.',
      isPrivate: true,
      edits: [{ path: ['text'], label: 'Text', isPrivate: true }],
    },
  });
});

test('it treats a line that turned private while its card waited as private', async () => {
  const ctx = await startTestBoard();
  const actionID = await ctx.pin('beans');

  ctx.outside.hidesText = true;

  const waiting = await ctx.you.act('kernel.result', { actionID });

  await ctx.approve([{ path: ['text'], value: 'peas' }]);

  const ended = await ctx.you.act('kernel.result', { actionID });
  const activity = await ctx.you.act('kernel.activity', { query: 'peas' });

  expect(JSON.stringify({ waiting, ended })).not.toMatch(/beans|peas/u);

  invariant(activity.kind === 'done', activity.kind);

  expect(activity.value.records).toStrictEqual([]);
});

test('it keeps a line that turned private out of every reply once its action was approved and failed', async () => {
  const ctx = await startTestBoard();
  const actionID = await ctx.pin('beans');

  ctx.outside.hidesText = true;
  ctx.outside.prepare = () => Promise.reject(new Error('no room for beans'));

  const answered = await ctx.approve();

  await ctx.testHost.runWorker('kernel.due');

  const ended = await ctx.you.act('kernel.result', { actionID });
  const activity = await ctx.you.act('kernel.activity', {});

  invariant(ended.kind === 'done', ended.kind);

  expect(ended.value.input).toStrictEqual({ kind: 'private' });
  expect(JSON.stringify({ answered, activity })).not.toInclude('beans');
});

test('it keeps a line that turned private closed once its action was rejected', async () => {
  const ctx = await startTestBoard();
  const actionID = await ctx.pin('beans');

  ctx.outside.hidesText = true;

  await ctx.reject('not today');

  const ended = await ctx.you.act('kernel.result', { actionID });

  invariant(ended.kind === 'done', ended.kind);

  expect(ended.value.input).toStrictEqual({ kind: 'private' });
});

test('it keeps the new words of a private line out of the reply and the search when the check of the edit fails', async () => {
  const ctx = await startTestBoard();

  await ctx.pin('beans', { isPrivate: true });

  ctx.outside.check = (text) => {
    throw new Error(`no room for ${text}`);
  };

  const answered = await ctx.approve([{ path: ['text'], value: 'peas' }]);
  const found = await ctx.you.act('kernel.activity', { query: 'peas' });

  invariant(found.kind === 'done', found.kind);

  expect({
    isInReply: JSON.stringify(answered).includes('peas'),
    found: found.value.records.map((record) => record.operation),
  }).toStrictEqual({ isInReply: false, found: [] });
});
