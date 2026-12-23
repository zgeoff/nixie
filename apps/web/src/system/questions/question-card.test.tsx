import { expect, test } from 'bun:test';
import { userEvent } from '@testing-library/user-event';
import { waitFor } from '@zgeoff/testing';
import { CatchUpContext } from '../live/catch-up-context.ts';
import { buildMockQuestion } from '../test-utils/build-mock-question.ts';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { render } from '../test-utils/render.tsx';
import { QuestionCard } from './question-card.tsx';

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
    nixie: stub.nixie,
    updateValue: stub.updateValue,
    user: userEvent.setup(),
  };
}

test('it folds the rule in words under the card, with a value as code and no ID', () => {
  const ctx = setupTest();

  const rendered = render(
    <QuestionCard
      areNamesSettled
      onSettled={() => {}}
      outcome={null}
      question={buildMockQuestion({
        reason: {
          kind: 'ruling',
          reason: {
            text: 'no rule allows garden.water',
            credits: [],
            detail: {
              always: { name: 'always garden.water', ruling: 'allow', actors: ['actor-7f3e'] },
              alwaysWords: '**Allow** `garden.water` when the actor is `the assistant`.',
            },
          },
          sendID: null,
        },
      })}
    />,
    { nixie: ctx.nixie },
  );

  const offer = rendered.getByLabelText('Remember a permission');

  expect(offer).not.toHaveAttribute('open');

  expect(offer).toHaveTextContent(
    /^Remember a permissionSaving a permission also approves this request\.Allow garden\.water when the actor is the assistant\.Always allow$/u,
  );

  expect(rendered.getByText('the assistant', { selector: 'code' })).toBeInTheDocument();
});

test('it saves the rule as it came, beside the approval', async () => {
  const ctx = setupTest();
  const rule = { name: 'always garden.water', ruling: 'allow', actors: ['actor-7f3e'] };

  const rendered = render(
    <QuestionCard
      areNamesSettled
      onSettled={() => {}}
      outcome={null}
      question={buildMockQuestion({
        reason: {
          kind: 'ruling',
          reason: {
            text: 'no rule allows garden.water',
            credits: [],
            detail: { always: rule, alwaysWords: '**Allow** `garden.water`.' },
          },
          sendID: null,
        },
      })}
    />,
    { nixie: ctx.nixie },
  );

  await ctx.user.click(rendered.getByText('Remember a permission'));
  await ctx.user.click(rendered.getByRole('button', { name: 'Always allow' }));

  await waitFor(() => {
    expect(ctx.calls.filter((call) => call.operation !== 'kernel.actors')).toStrictEqual([
      {
        operation: 'kernel.answer',
        clientActionID: expect.any(String),
        input: {
          questionID: 'question-1',
          choice: 'approve',
          seenDescriptionVersion: 'version-1',
        },
      },
      {
        operation: 'rules.change',
        clientActionID: expect.any(String),
        input: { kind: 'write', body: rule },
      },
    ]);
  });
});

test("it saves no rule when you press the card's own approve", async () => {
  const ctx = setupTest();

  const rendered = render(
    <QuestionCard
      areNamesSettled
      onSettled={() => {}}
      outcome={null}
      question={buildMockQuestion({
        reason: {
          kind: 'ruling',
          reason: {
            text: 'no rule allows garden.water',
            credits: [],
            detail: {
              always: { name: 'always garden.water', ruling: 'allow' },
              alwaysWords: '**Allow** `garden.water`.',
            },
          },
          sendID: null,
        },
      })}
    />,
    { nixie: ctx.nixie },
  );

  await ctx.user.click(rendered.getByRole('button', { name: 'Water' }));

  await waitFor(() => {
    expect(ctx.calls.map((call) => call.operation)).toContain('kernel.answer');
  });

  expect(ctx.calls.map((call) => call.operation)).not.toContain('rules.change');
});

test('it saves no rule when nixie says the action changed since you saw it', async () => {
  const ctx = setupTest();

  ctx.updateValue('kernel.answer', {
    kind: 'stale',
    current: { sentence: 'Water every bed', fields: [] },
  });

  const rendered = render(
    <QuestionCard
      areNamesSettled
      onSettled={() => {}}
      outcome={null}
      question={buildMockQuestion({
        reason: {
          kind: 'ruling',
          reason: {
            text: 'no rule allows garden.water',
            credits: [],
            detail: {
              always: { name: 'always garden.water', ruling: 'allow' },
              alwaysWords: '**Allow** `garden.water`.',
            },
          },
          sendID: null,
        },
      })}
    />,
    { nixie: ctx.nixie },
  );

  await ctx.user.click(rendered.getByText('Remember a permission'));
  await ctx.user.click(rendered.getByRole('button', { name: 'Always allow' }));

  const changed = await rendered.findByRole('alert', { name: 'What changed' });

  expect({
    words: changed.textContent,
    writes: ctx.calls.filter((call) => call.operation === 'rules.change'),
  }).toStrictEqual({
    words: 'This changed after you opened it. Check it before you answer.',
    writes: [],
  });
});

test('it offers nothing to remember when the rule comes with no words', () => {
  const ctx = setupTest();

  const rendered = render(
    <QuestionCard
      areNamesSettled
      onSettled={() => {}}
      outcome={null}
      question={buildMockQuestion({
        reason: {
          kind: 'ruling',
          reason: {
            text: 'no rule allows garden.water',
            credits: [],
            detail: { always: { name: 'always garden.water', ruling: 'allow' } },
          },
          sendID: null,
        },
      })}
    />,
    { nixie: ctx.nixie },
  );

  expect(rendered.queryByLabelText('Remember a permission')).not.toBeInTheDocument();
});

test('it lists each condition that failed, with the rule and the error', () => {
  const ctx = setupTest();

  const rendered = render(
    <QuestionCard
      areNamesSettled
      onSettled={() => {}}
      outcome={null}
      question={buildMockQuestion({
        reason: {
          kind: 'ruling',
          reason: {
            text: 'no rule allows garden.water',
            credits: [],
            detail: {
              conditionErrors: [
                { rule: 'spring beds', ruling: 'allow', code: 'no_such_key', missing: 'season' },
              ],
            },
          },
          sendID: null,
        },
      })}
    />,
    { nixie: ctx.nixie },
  );

  expect(rendered.getByRole('list', { name: 'Conditions that failed' })).toHaveTextContent(
    /^The condition of the rule spring beds failed with the error no_such_key\.$/u,
  );
});

test('it lists no failed conditions when none failed', () => {
  const ctx = setupTest();

  const rendered = render(
    <QuestionCard
      areNamesSettled
      onSettled={() => {}}
      outcome={null}
      question={buildMockQuestion()}
    />,
    { nixie: ctx.nixie },
  );

  expect(rendered.queryByRole('list')).not.toBeInTheDocument();
});

test('it turns every button of the card off while the page catches up, and still takes your note', () => {
  const ctx = setupTest();

  const rendered = render(
    <CatchUpContext
      value={{ late: ['kernel.questions'], addWait: () => () => {}, isWaiting: true }}
    >
      <QuestionCard
        areNamesSettled
        onSettled={() => {}}
        outcome={null}
        question={buildMockQuestion({
          choices: [
            { choice: 'approve', label: 'Water' },
            { choice: 'reject', label: 'Reject' },
            { choice: 'later', label: 'Later' },
          ],
          description: {
            kind: 'drawn',
            value: {
              sentence: 'Water the tomato bed',
              fields: [{ label: 'Bed', value: 'Tomatoes', edit: { kind: 'text', path: ['bed'] } }],
            },
            version: 'version-1',
          },
          reason: {
            kind: 'ruling',
            reason: {
              text: 'no rule allows garden.water',
              credits: [],
              detail: {
                always: { name: 'always garden.water', ruling: 'allow' },
                alwaysWords: '**Allow** `garden.water`.',
              },
            },
            sendID: null,
          },
        })}
      />
    </CatchUpContext>,
    { nixie: ctx.nixie },
  );

  const off = rendered
    .getAllByRole('button', { hidden: true })
    .filter((button) => button.hasAttribute('disabled'));

  expect(off.map((button) => button.textContent)).toStrictEqual([
    'Water',
    'Reject',
    'Edit',
    'Later',
    'Always allow',
  ]);

  expect(rendered.getByLabelText(/^Note/u)).toBeEnabled();
});

test('it says why nixie lost track of a send, and what each check found when', () => {
  const ctx = setupTest();

  const rendered = render(
    <QuestionCard
      areNamesSettled
      onSettled={() => {}}
      outcome={null}
      question={buildMockQuestion({
        reason: {
          kind: 'unknown-send',
          sendID: 'send-1',
          attempts: 2,
          why: 'probe-unknown',
          probes: [
            { found: 'missing', atMs: 1_800_000_000_000 },
            { found: 'unknown', atMs: 1_800_000_600_000 },
          ],
        },
      })}
    />,
    { nixie: ctx.nixie },
  );

  const checks = rendered.getByRole('list', { name: 'Checks' });

  expect(rendered.container).toHaveTextContent(
    'Whether this went through is unknown after 2 tries: nixie checked, and could not tell.',
  );

  expect(checks).toHaveTextContent(
    /^nixie checked at .+: it had not gone through\.nixie checked at .+: nixie could not tell\.$/u,
  );
});
