import { expect, test } from 'bun:test';
import { within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { waitFor } from '@zgeoff/testing';
import type { ReactNode } from 'react';
import { useState } from 'react';
import type { WebModule } from '../../system/modules/types.ts';
import type { CardOutcome } from '../../system/questions/pick-question-cards.ts';
import { QuestionCard } from '../../system/questions/question-card.tsx';
import type { Question } from '../../system/questions/types.ts';
import { buildMockQuestion } from '../../system/test-utils/build-mock-question.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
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

    // A card that folds to one line, with a rule that nixie suggests.
    renderFoldingSuggestion: (others: readonly WebModule<string>[] = []) => {
      const question = buildMockQuestion({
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
      });

      const FoldingCard = (): ReactNode => {
        const [isOpen, setOpen] = useState(true);

        return (
          <QuestionCard
            areNamesSettled
            fold={{
              isOpen,
              onToggle: () => {
                setOpen(!isOpen);
              },
            }}
            onSettled={() => {}}
            outcome={null}
            question={question}
          />
        );
      };

      return render(<FoldingCard />, { modules: [rulesModule, ...others], nixie: stub.nixie });
    },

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

test('it says the rule it added after Always allow, in its words, and takes it back on Undo', async () => {
  const ctx = setupTest();

  ctx.updateValue('rules.list', [
    buildMockListedRule({
      rule: 'rule-1',
      version: 1,
      words: { words: '**Allow** `garden.water` when the agent is `Aster`.' },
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

  const words = added.textContent;

  await ctx.user.click(within(added).getByRole('button', { name: 'Undo' }));
  await rendered.findByText('The rule is gone. nixie asks you again.');

  expect({ words, change: ctx.readChanges().at(-1) }).toStrictEqual({
    words: 'Rule added: Allow garden.water when the agent is Aster.Undo',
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

test('it shows approval of a mandate without offering to undo its rules one at a time', async () => {
  const ctx = setupTest();

  const rendered = ctx.renderCard(buildMockQuestion({ operation: 'rules.propose-mandate' }), {
    kind: 'answered',
    choice: 'approve',
    answer: {
      kind: 'answered',
      result: {
        kind: 'done',
        actionID: 'action-1',
        value: {
          mandate: 'man_21',
          expiresAtMs: 1_800_003_600_000,
          rules: [{ rule: 'rul_1', words: 'Allow finding a note.' }],
        },
      },
    },
  });

  await expect(rendered.findByText('Approved. nixie ran it.')).resolves.toBeInTheDocument();

  expect(rendered.queryByRole('button', { name: 'Undo' })).toBeNull();
});

test('it still shows your edit of a suggested rule after you fold the card and open it again', async () => {
  const ctx = setupTest();

  ctx.updateValue('kernel.result', {
    input: { kind: 'present', value: { body: { name: 'water', ruling: 'allow' } } },
    result: { kind: 'asked', actionID: 'action-1', questionID: 'question-1', shortID: 'q1' },
  });

  const rendered = ctx.renderFoldingSuggestion();

  await ctx.user.click(rendered.getByRole('button', { name: 'Edit' }));

  const name = await rendered.findByLabelText('Name');

  await ctx.user.clear(name);
  await ctx.user.type(name, 'water early');
  await ctx.user.click(rendered.getByRole('button', { name: 'Add a rule' }));
  await ctx.user.click(rendered.getByRole('button', { name: 'Add a rule' }));

  const reopened = await rendered.findByLabelText('Name');

  await ctx.user.click(rendered.getByRole('button', { name: 'Add the rule' }));

  await waitFor(() => {
    expect(ctx.readAnswers()).toHaveLength(1);
  });

  expect(reopened).toHaveValue('water early');

  expect(ctx.readAnswers()).toStrictEqual([
    {
      questionID: 'question-1',
      choice: 'approve',
      seenDescriptionVersion: 'version-1',
      edits: [{ path: ['body'], value: { name: 'water early', ruling: 'allow' } }],
    },
  ]);
});

test('it still says what is wrong with your edit of a suggested rule after you fold the card and open it again', async () => {
  const ctx = setupTest();

  ctx.updateValue('kernel.result', {
    input: { kind: 'present', value: { body: { name: 'water', ruling: 'allow' } } },
    result: { kind: 'asked', actionID: 'action-1', questionID: 'question-1', shortID: 'q1' },
  });

  const rendered = ctx.renderFoldingSuggestion();

  await ctx.user.click(rendered.getByRole('button', { name: 'Edit' }));

  const name = await rendered.findByLabelText('Name');

  await ctx.user.clear(name);
  await ctx.user.click(rendered.getByRole('button', { name: 'Add a rule' }));
  await ctx.user.click(rendered.getByRole('button', { name: 'Add a rule' }));

  const reopened = await rendered.findByLabelText('Name');

  expect({
    name: reopened.getAttribute('value'),
    said: rendered.getByRole('alert').textContent,
    isSendable: rendered.getByRole('button', { name: 'Add the rule' }).matches(':enabled'),
  }).toStrictEqual({ name: '', said: 'Give the rule a name.', isSendable: false });
});

test('it shows the agent of your edited rule as an ID when the agent retired while the card was folded', async () => {
  const ctx = setupTest();
  const aster = { agentID: 'agent-aster', shortID: 'agn_4t9q', name: 'Aster', isOriginal: true };
  const agents = [{ ...aster, state: 'active' }];

  ctx.updateValue('kernel.result', {
    input: {
      kind: 'present',
      value: { body: { name: 'water', ruling: 'allow', agents: ['agn_4t9q'] } },
    },
    result: { kind: 'asked', actionID: 'action-1', questionID: 'question-1', shortID: 'q1' },
  });

  const rendered = ctx.renderFoldingSuggestion([
    { name: 'agents', useThreadAgents: () => ({ agents, isError: false, refetch: () => {} }) },
  ]);

  await ctx.user.click(rendered.getByRole('button', { name: 'Edit' }));

  const name = await rendered.findByLabelText('Name');

  await ctx.user.type(name, ' early');
  await ctx.user.click(rendered.getByRole('button', { name: 'Add a rule' }));

  agents.splice(0, 1, { ...aster, state: 'retired' });

  await ctx.user.click(rendered.getByRole('button', { name: 'Add a rule' }));

  const rest = await rendered.findByLabelText(/^Everything else/u);

  expect(rest).toHaveValue('{\n  "agents": [\n    "agn_4t9q"\n  ]\n}');
});
