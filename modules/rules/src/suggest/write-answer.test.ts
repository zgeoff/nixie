import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { startDeskHost } from '../test-utils/start-desk-host.ts';

async function setupTest() {
  const desk = await startDeskHost({ suggest: { approvals: 3, windowDays: 30, quietDays: 30 } });

  return {
    desk,
    readKept: async () => {
      const kept = await desk.testHost.readKindPayloads('rules.answer-kept');

      return kept.map((payload) => payload.kind);
    },
  };
}

test('it keeps no answer that you edited', async () => {
  const ctx = await setupTest();
  const from = await ctx.desk.addAccount();
  const asked = await ctx.desk.assistant.act('desk.mail', { from, to: 'kim@mail.example' });

  invariant(asked.kind === 'asked', 'the mail asked');

  await ctx.desk.answerCard(asked.questionID, {
    choice: 'approve',
    edits: [{ path: ['body'], value: 'See you at noon.' }],
  });

  const kept = await ctx.readKept();

  expect(kept).toStrictEqual([]);
});

test('it keeps no answer to a card that an ask rule raised', async () => {
  const ctx = await setupTest();

  await ctx.desk.writeRule({ name: 'ask', ruling: 'ask', effects: ['desk.run'] });
  await ctx.desk.answerRun('git status');

  const kept = await ctx.readKept();

  expect(kept).toStrictEqual([]);
});

test('it keeps no answer to an action that gets no standing rule', async () => {
  const desk = await startDeskHost({
    suggest: { approvals: 3, windowDays: 30, quietDays: 30 },
    consent: { neverStanding: ['desk.run'] },
  });

  await desk.answerRun('git status');

  const kept = await desk.testHost.readKindPayloads('rules.answer-kept');

  expect(kept).toStrictEqual([]);
});

test('it keeps no answer to a command that no rule can name', async () => {
  const ctx = await setupTest();

  await ctx.desk.answerRun('git status; git push');

  const kept = await ctx.readKept();

  expect(kept).toStrictEqual([]);
});

test('it keeps no free text of an action', async () => {
  const ctx = await setupTest();
  const from = await ctx.desk.addAccount();

  const asked = await ctx.desk.assistant.act('desk.mail', {
    from,
    to: 'kim@mail.example',
    body: 'The heron came back.',
  });

  await ctx.desk.answer(asked, 'approve');

  const kept = await ctx.desk.testHost.readKindPayloads('rules.answer-kept');

  expect(kept).toStrictEqual([
    {
      kind: 'present',
      payload: {
        operation: 'desk.mail',
        effects: ['desk.mail'],
        actor: { id: 'assistant', label: 'the assistant' },
        causeTypes: [],
        change: { changesData: true, undoable: false, widensAccess: false },
        destinations: [{ kind: 'address', id: 'kim@mail.example' }],
        contacts: [{ kind: 'host', id: 'api.post.example' }],
        uses: [{ type: 'desk.account', id: expect.stringMatching(/^acc_/u) }],
        price: 0,
        args: { to: 'kim@mail.example' },
      },
    },
  ]);
});

test('it keeps no thing that comes and goes', async () => {
  const desk = await startDeskHost({
    suggest: { approvals: 3, windowDays: 30, quietDays: 30 },
    consent: { leftOutOfOfferedRules: ['desk.line'] },
  });

  const from = await desk.addAccount();

  const asked = await desk.assistant.act('desk.mail', {
    from,
    to: 'kim@mail.example',
    line: 'line-1',
  });

  await desk.answer(asked, 'approve');

  const [kept] = await desk.testHost.readKindPayloads('rules.answer-kept');

  expect(kept).toMatchObject({
    kind: 'present',
    payload: { uses: [{ type: 'desk.account', id: expect.stringMatching(/^acc_/u) }] },
  });
});

test('it keeps and suggests nothing when the distribution leaves suggestions out', async () => {
  const desk = await startDeskHost();

  await desk.answerRun('git status');
  await desk.answerRun('git status');
  await desk.answerRun('git status');

  const cards = await desk.runSuggestRound();
  const kept = await desk.testHost.readKindPayloads('rules.answer-kept');

  expect({ cards, kept }).toStrictEqual({ cards: [], kept: [] });
});

test('it keeps only the first words of a command', async () => {
  const ctx = await setupTest();

  await ctx.desk.answerRun('git status private-memo');

  const [kept] = await ctx.desk.testHost.readKindPayloads('rules.answer-kept');

  expect(kept).toMatchObject({ kind: 'present', payload: { args: { command: 'git status' } } });
});
