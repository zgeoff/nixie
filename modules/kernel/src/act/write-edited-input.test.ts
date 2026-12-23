import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { startTestBoard } from '../questions/test-utils/start-test-board.ts';

test('it gives the edits of an approved action to its apply and to whoever reads its result', async () => {
  const ctx = await startTestBoard();
  const actionID = await ctx.pin('Water the beans');
  const answered = await ctx.approve([{ path: ['text'], value: 'Water the peas' }]);

  await ctx.testHost.runWorker('kernel.due');

  const edits = [{ path: ['text'], label: 'Text', value: 'Water the peas' }];

  const result = {
    kind: 'done',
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
  }).toMatchObject({
    applied: [{ text: 'Water the peas', edits }],
    answered: { kind: 'answered', result },
    read: result,
    told: [result],
  });
});

test('it queues the card as shown when the edit equals it', async () => {
  const ctx = await startTestBoard();
  const actionID = await ctx.pin('Water the beans');

  await ctx.approve([{ path: ['text'], value: 'Water the beans' }]);

  const result = await ctx.readResult(actionID);
  const edited = await ctx.testHost.readKindPayloads('kernel.action-edited');

  expect({
    applied: ctx.outside.applied,
    isEdited: 'edits' in (result ?? {}),
    edited,
  }).toStrictEqual({
    applied: [{ text: 'Water the beans', edits: [] }],
    isEdited: false,
    edited: [],
  });
});

test('it names a private line that changed, and gives its words to the apply alone', async () => {
  const ctx = await startTestBoard();
  const actionID = await ctx.pin('beans', { isPrivate: true });

  await ctx.approve([{ path: ['text'], value: 'peas' }]);

  const result = await ctx.readResult(actionID);

  expect({ applied: ctx.outside.applied, result }).toMatchObject({
    applied: [
      { text: 'peas', edits: [{ path: ['text'], label: 'Text', value: 'peas', isPrivate: true }] },
    ],
    result: { edits: [{ path: ['text'], label: 'Text', isPrivate: true }] },
  });

  expect(JSON.stringify(result)).not.toInclude('peas');
});

test('it cuts a secret nixie knows out of an edit', async () => {
  const ctx = await startTestBoard();
  const actionID = await ctx.pin('beans');

  await ctx.approve([{ path: ['text'], value: 'try violet-key' }]);

  const result = await ctx.readResult(actionID);

  expect(result).toMatchObject({ edits: [{ path: ['text'], label: 'Text', value: 'try [cut]' }] });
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

  expect(read).toMatchObject({
    value: {
      result: { kind: 'failed', edits: [{ path: ['text'], label: 'Text', value: 'peas' }] },
      input: { kind: 'present', value: { text: 'peas' } },
    },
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
