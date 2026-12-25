import { expect, test } from 'bun:test';
import { within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { waitFor } from '@zgeoff/testing';
import type { CardOutcome } from '../../system/questions/pick-question-cards.ts';
import { QuestionCard } from '../../system/questions/question-card.tsx';
import type { Question } from '../../system/questions/types.ts';
import { buildMockQuestion } from '../../system/test-utils/build-mock-question.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { render } from '../../system/test-utils/render.tsx';
import { rulesModule } from './rules-module.tsx';
import { buildMockListedRule } from './test-utils/build-mock-listed-rule.ts';

function setupTest() {
  const stub = buildStubNixie({
    'kernel.actors': [{ id: 'actor-assistant', role: 'assistant', label: 'the assistant' }],
    'kernel.answer': {
      kind: 'answered',
      result: { kind: 'done', actionID: 'action-1', value: null },
    },
    'rules.change': { rule: 'rule-1', version: 1 },
  });

  return {
    calls: stub.calls,
    updateValue: stub.updateValue,
    user: userEvent.setup(),
    renderCard: (question: Question, outcome: CardOutcome | null = null) =>
      render(
        <QuestionCard areNamesSettled onSettled={() => {}} outcome={outcome} question={question} />,
        { modules: [rulesModule], nixie: stub.nixie },
      ),

    // a card whose question ended away from this page, which links to Activity
    renderGoneCard: (question: Question) =>
      renderWithRouter(
        <QuestionCard
          areNamesSettled
          onSettled={() => {}}
          outcome={{ kind: 'gone' }}
          question={question}
        />,
        { modules: [rulesModule], nixie: stub.nixie },
      ),
    readAnswers: () =>
      stub.calls.filter((call) => call.operation === 'kernel.answer').map((call) => call.input),
    readChanges: () =>
      stub.calls.filter((call) => call.operation === 'rules.change').map((call) => call.input),
  };
}

test('it offers the times nixie is set to when you put a card off', async () => {
  const ctx = setupTest();

  ctx.updateValue('rules.read-later-times', {
    afterMinutes: 90,
    eveningAt: '19:30',
    morningAt: '07:15',
  });

  const rendered = ctx.renderCard(
    buildMockQuestion({ choices: [{ choice: 'later', label: 'Later', takesEdits: false }] }),
  );

  await ctx.user.click(rendered.getByRole('button', { name: 'Later' }));

  await expect(
    rendered.findByRole('button', { name: 'In 90 minutes' }),
  ).resolves.toBeInTheDocument();
});

test('it leaves a suggested rule with one press on Not now', async () => {
  const ctx = setupTest();
  const rendered = ctx.renderCard(buildMockQuestion({ operation: 'rules.suggest' }));

  await ctx.user.click(rendered.getByRole('button', { name: 'Not now' }));

  await waitFor(() => {
    expect(ctx.readAnswers()).toStrictEqual([
      { questionID: 'question-1', choice: 'reject', seenDescriptionVersion: 'version-1' },
    ]);
  });
});

test('it opens the form on a suggested rule, and sends the whole rule as one edit', async () => {
  const ctx = setupTest();

  ctx.updateValue('kernel.result', {
    input: {
      kind: 'present',
      value: {
        body: {
          name: 'water in the morning',
          ruling: 'allow',
          effects: ['garden.water'],
          except: [{ actors: ['actor-host'] }],
        },
      },
    },
    result: { kind: 'asked', actionID: 'action-1', questionID: 'question-1', shortID: 'q1' },
    card: null,
  });

  const rendered = ctx.renderCard(
    buildMockQuestion({
      operation: 'rules.suggest',
      choices: [{ choice: 'approve', label: 'Add the rule', takesEdits: true }],
      description: {
        kind: 'drawn',
        value: {
          sentence: 'Add a rule',
          fields: [
            {
              label: 'Rule',
              value: 'Allow garden.water.',
              edit: { kind: 'schema', path: ['body'], schema: {} },
            },
          ],
        },
        version: 'version-1',
      },
    }),
  );

  await ctx.user.click(rendered.getByRole('button', { name: 'Edit' }));

  const name = await rendered.findByLabelText('Name');

  await ctx.user.clear(name);

  const isOffWithNoName = rendered
    .getByRole('button', { name: 'Add the rule' })
    .hasAttribute('disabled');

  await ctx.user.type(name, 'water early');
  await ctx.user.click(rendered.getByRole('button', { name: 'Add the rule' }));

  await waitFor(() => {
    expect(ctx.readAnswers()).toHaveLength(1);
  });

  expect({ isOffWithNoName, answers: ctx.readAnswers() }).toStrictEqual({
    isOffWithNoName: true,
    answers: [
      {
        questionID: 'question-1',
        choice: 'approve',
        seenDescriptionVersion: 'version-1',
        edits: [
          {
            path: ['body'],
            value: {
              name: 'water early',
              ruling: 'allow',
              effects: ['garden.water'],
              except: [{ actors: ['actor-host'] }],
            },
          },
        ],
      },
    ],
  });
});

test('it says the rule it added after Always allow, with each actor by name, and takes it back on Undo', async () => {
  const ctx = setupTest();

  ctx.updateValue('rules.list', [
    buildMockListedRule({
      rule: 'rule-1',
      version: 1,
      words: { words: '**Allow** `garden.water` when the actor is `actor-assistant`.' },
    }),
  ]);

  const rendered = ctx.renderCard(
    buildMockQuestion({
      reason: {
        kind: 'ruling',
        reason: {
          text: '',
          credits: [],
          detail: {
            always: { name: 'always garden.water', ruling: 'allow' },
            alwaysWords: '**Allow** `garden.water`.',
          },
        },
        sendID: null,
      },
    }),
  );

  await ctx.user.click(rendered.getByText('Remember a permission'));
  await ctx.user.click(rendered.getByRole('button', { name: 'Always allow' }));

  const added = await rendered.findByRole('group', { name: 'Rule added' });

  await within(added).findByText('the assistant');

  const words = added.textContent;

  await ctx.user.click(within(added).getByRole('button', { name: 'Undo' }));
  await rendered.findByText('The rule is gone. nixie asks you again.');

  expect({ words, change: ctx.readChanges().at(-1) }).toStrictEqual({
    words: 'Rule added: Allow garden.water when the actor is the assistant.Undo',
    change: { kind: 'retire', rule: 'rule-1', base: 1 },
  });
});

test('it saves the added rule for the places that stay ticked, and never for none', async () => {
  const ctx = setupTest();

  const rendered = ctx.renderCard(
    buildMockQuestion({
      reason: {
        kind: 'ruling',
        reason: {
          text: '',
          credits: [],
          detail: {
            always: {
              name: 'seed mail',
              ruling: 'allow',
              impact: {
                destinations: [{ kind: 'address', in: ['sam@shop.example', 'ines@shop.example'] }],
              },
            },
            alwaysWords: '**Allow** `garden.write`.',
          },
        },
        sendID: null,
      },
    }),
  );

  await ctx.user.click(rendered.getByText('Remember a permission'));
  await ctx.user.click(rendered.getByRole('button', { name: 'Always allow' }));

  const edit = await rendered.findByRole('button', { name: 'Edit' });

  await ctx.user.click(edit);
  await ctx.user.click(rendered.getByLabelText('address sam@shop.example'));
  await ctx.user.click(rendered.getByLabelText('address ines@shop.example'));

  const isOffWithNone = rendered.getByRole('button', { name: 'Save' }).hasAttribute('disabled');

  await ctx.user.click(rendered.getByLabelText('address ines@shop.example'));
  await ctx.user.click(rendered.getByRole('button', { name: 'Save' }));

  await waitFor(() => {
    expect(ctx.readChanges()).toHaveLength(2);
  });

  expect({ isOffWithNone, change: ctx.readChanges().at(-1) }).toStrictEqual({
    isOffWithNone: true,
    change: {
      kind: 'edit',
      rule: 'rule-1',
      base: 1,
      body: {
        name: 'seed mail',
        ruling: 'allow',
        impact: { destinations: [{ kind: 'address', in: ['ines@shop.example'] }] },
      },
    },
  });
});

test('it undoes the rules that an approved card gave, and names each rule that stays', async () => {
  const ctx = setupTest();

  ctx.updateValue('rules.take-back-grant', { takenBack: ['rul_1'], left: ['rul_2'] });

  ctx.updateValue('rules.list', [
    buildMockListedRule({ rule: 'rul_2', body: { name: 'seed shops', ruling: 'allow' } }),
  ]);

  const rendered = ctx.renderCard(buildMockQuestion({ operation: 'rules.grant' }), {
    kind: 'answered',
    choice: 'approve',
    answer: {
      kind: 'answered',
      result: { kind: 'done', actionID: 'action-1', value: { rules: ['rul_1', 'rul_2'] } },
    },
  });

  await ctx.user.click(rendered.getByRole('button', { name: 'Undo' }));
  await rendered.findByText('seed shops');

  const undone = ctx.calls.filter((call) => call.operation === 'rules.take-back-grant');

  expect(undone.map((call) => call.input)).toStrictEqual([{ grantActionID: 'action-1' }]);
});

test('it says that nothing was taken back when every rule of the card changed since', async () => {
  const ctx = setupTest();

  ctx.updateValue('rules.take-back-grant', { takenBack: [], left: ['rul_2'] });
  ctx.updateValue('rules.list', []);

  const rendered = ctx.renderCard(buildMockQuestion({ operation: 'rules.grant' }), {
    kind: 'answered',
    choice: 'approve',
    answer: {
      kind: 'answered',
      result: { kind: 'done', actionID: 'action-1', value: { rules: ['rul_2'] } },
    },
  });

  await ctx.user.click(rendered.getByRole('button', { name: 'Undo' }));

  await expect(rendered.findByText('Nothing was taken back.')).resolves.toBeInTheDocument();
});

test('it undoes the rules of a card that got its yes away from this page, or before it opened', async () => {
  const ctx = setupTest();

  ctx.updateValue('kernel.result', {
    result: { kind: 'done', actionID: 'action-1', value: { rules: ['rul_1'] } },
    input: { kind: 'present', value: {} },
    card: null,
  });

  ctx.updateValue('rules.take-back-grant', { takenBack: ['rul_1'], left: [] });
  ctx.updateValue('rules.list', []);

  const rendered = ctx.renderGoneCard(buildMockQuestion({ operation: 'rules.grant' }));

  const undo = await rendered.findByRole('button', { name: 'Undo' });

  await ctx.user.click(undo);
  await rendered.findByText('The rules from this approval are taken back.');

  const undone = ctx.calls.filter((call) => call.operation === 'rules.take-back-grant');

  expect(undone.map((call) => call.input)).toStrictEqual([{ grantActionID: 'action-1' }]);
});

test('it undoes the rules when nixie says that another yes came first', () => {
  const ctx = setupTest();

  const rendered = ctx.renderCard(buildMockQuestion({ operation: 'rules.grant' }), {
    kind: 'answered',
    choice: 'approve',
    answer: {
      kind: 'closed',
      state: {
        kind: 'answered',
        byActorID: 'actor-you',
        choice: 'approve',
        atMs: 1_800_000_000_000,
        presence: null,
        answeredFrom: null,
      },
      result: { kind: 'done', actionID: 'action-1', value: { rules: ['rul_1'] } },
    },
  });

  expect(rendered.getByRole('button', { name: 'Undo' })).toBeInTheDocument();
});

test('it offers no Undo on a card that was rejected before this page opened', async () => {
  const ctx = setupTest();

  ctx.updateValue('kernel.result', {
    result: { kind: 'rejected', actionID: 'action-1', byActorID: 'actor-you' },
    input: { kind: 'present', value: {} },
    card: null,
  });

  const rendered = ctx.renderGoneCard(buildMockQuestion({ operation: 'rules.grant' }));

  await waitFor(() => {
    expect(ctx.calls.map((call) => call.operation)).toContain('kernel.result');
  });

  expect(rendered.queryByRole('button', { name: 'Undo' })).toBeNull();
});

test('it offers no Undo on an approved card of another action', () => {
  const ctx = setupTest();

  const rendered = ctx.renderCard(buildMockQuestion(), {
    kind: 'answered',
    choice: 'approve',
    answer: { kind: 'answered', result: { kind: 'done', actionID: 'action-1', value: null } },
  });

  expect(rendered.queryByRole('button', { name: 'Undo' })).toBeNull();
});
