import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { startTalkHost } from '../../test-utils/start-talk-host.ts';

function setupTest() {
  return startTalkHost();
}

test('it forgets the record of a tool call and leaves the transcript of the call', async () => {
  const ctx = await setupTest();

  ctx.jobs.get('secret-bed-93').finish.resolve();

  ctx.script(
    { toolUses: [{ name: 'yard_dig', input: { bed: 'secret-bed-93' } }] },
    { text: 'Dug.' },
  );

  await ctx.post('Dig the bed we spoke of.');
  await ctx.settle();

  const [actionID] = await ctx.readActionIDs();

  invariant(actionID !== undefined, 'the dig began an action');

  ctx.script(
    { toolUses: [{ name: 'conversation_forget', input: { actionID } }] },
    { text: 'Gone.' },
  );

  await ctx.post('Forget that you dug it.');
  await ctx.settle();

  ctx.script({ text: 'Fine.' });

  await ctx.post('Thanks.');
  await ctx.settle();

  const opened = await ctx.readOpenedLog();

  const holders = opened.filter((record) => JSON.stringify(record).includes('secret-bed-93'));

  expect({
    kept: holders.map((record) => record.envelope.kind),
    isSentAgain: JSON.stringify(ctx.requests.at(-1)?.messages).includes('secret-bed-93'),
  }).toStrictEqual({ kept: ['agent.tool-use-input', 'agent.tool-use-ended'], isSentAgain: true });
});

test('it refuses your own client an action, which kernel.forget takes', async () => {
  const ctx = await setupTest();

  ctx.jobs.get('north').finish.resolve();
  ctx.script({ toolUses: [{ name: 'yard_dig', input: { bed: 'north' } }] }, { text: 'Dug.' });

  await ctx.post('Dig the north bed.');
  await ctx.settle();

  const [actionID] = await ctx.readActionIDs();
  const forgotten = await ctx.you().act('conversation.forget', { actionID: actionID ?? '' });

  expect(forgotten).toStrictEqual({
    kind: 'refused',
    actionID: expect.toBeString(),
    refusal: { kind: 'not-found' },
    sentence: 'There is nothing with that ID to forget.',
  });
});

test.each([
  ['neither ID', {}],
  ['both IDs', { messageID: 'message-1', actionID: 'action-1' }],
])('it refuses an input with %s', async (_case, input) => {
  const ctx = await setupTest();
  const forgotten = await ctx.you().actByName('conversation.forget', input);

  expect(forgotten).toStrictEqual({
    kind: 'invalid',
    issues: [
      {
        code: 'custom',
        isOwnMessage: true,
        path: [],
        message: 'give exactly one of messageID and actionID',
      },
    ],
  });
});

test('it asks you first, on a card that names the tool and the time', async () => {
  const ctx = await setupTest();

  ctx.jobs.get('north').finish.resolve();
  ctx.script({ toolUses: [{ name: 'yard_dig', input: { bed: 'north' } }] }, { text: 'Dug.' });

  await ctx.post('Dig the north bed.');
  await ctx.settle();

  const [actionID] = await ctx.readActionIDs();

  ctx.asking.add('conversation.forget');

  ctx.script(
    { toolUses: [{ name: 'conversation_forget', input: { actionID: actionID ?? '' } }] },
    { text: 'I asked you.' },
  );

  await ctx.post('Forget that you dug it.');
  await ctx.settle();

  const [question] = await ctx.readQuestions();

  expect(question?.description).toStrictEqual({
    kind: 'drawn',
    version: expect.toBeString(),
    value: {
      approveLabel: 'Forget',
      sentence: 'Forget the record and the result of a tool call',
      fields: [
        { label: 'Tool', value: 'yard_dig' },
        { label: 'Used', value: '2027-01-15T08:00:00.000Z' },
        {
          label: 'Stays',
          value:
            'What nixie wrote to make this call and the result it read, in the transcript, where nixie can still find them. What the call made stays too, such as a file.',
        },
      ],
    },
  });
});
