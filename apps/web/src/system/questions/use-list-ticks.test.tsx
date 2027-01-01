import { expect, test } from 'bun:test';
import { waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildMockQuestion } from '../test-utils/build-mock-question.ts';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { render } from '../test-utils/render.tsx';
import type { CardOutcome } from './pick-question-cards.ts';
import { QuestionCard } from './question-card.tsx';

function setupTest() {
  const stub = buildStubNixie({
    'kernel.actors': [],
    'kernel.answer': {
      kind: 'answered',
      result: { kind: 'done', actionID: 'action-1', value: null },
    },
  });

  return {
    ...stub,
    user: userEvent.setup(),
    readAnswers: () =>
      stub.calls.filter((call) => call.operation === 'kernel.answer').map((call) => call.input),
  };
}

test('it stops taking changes to a list once its group approval starts', async () => {
  const ctx = setupTest();

  ctx.updateValue('kernel.result', {
    result: null,
    input: { kind: 'present', value: { beds: ['squash', 'corn'] } },
  });

  const question = buildMockQuestion({
    choices: [{ choice: 'approve', label: 'Water', takesEdits: true }],
    description: {
      kind: 'drawn',
      value: {
        sentence: 'Water two beds',
        fields: [{ label: 'Beds', value: 'Squash\nCorn', edit: { kind: 'list', path: ['beds'] } }],
      },
      version: 'version-1',
    },
  });

  const rendered = render(
    <QuestionCard areNamesSettled onSettled={() => {}} outcome={null} question={question} />,
    { nixie: ctx.nixie },
  );

  const corn = await rendered.findByRole('checkbox', { name: 'Corn' });

  await waitFor(() => {
    expect(corn).toBeEnabled();
  });

  rendered.rerender(
    <QuestionCard
      areNamesSettled
      isBeingAnswered
      onSettled={() => {}}
      outcome={null}
      question={question}
    />,
  );

  expect(corn).toBeDisabled();
});

test('it approves only the items that stay ticked, in their own order', async () => {
  const ctx = setupTest();

  ctx.updateValue('kernel.result', {
    result: null,
    input: {
      kind: 'present',
      value: { beds: [{ bed: 'beans' }, { bed: 'peas' }, { bed: 'leeks' }] },
    },
  });

  const rendered = render(
    <QuestionCard
      areNamesSettled
      onSettled={() => {}}
      outcome={null}
      question={buildMockQuestion({
        choices: [
          { choice: 'approve', label: 'Water', takesEdits: true },
          { choice: 'reject', label: 'Reject' },
        ],
        description: {
          kind: 'drawn',
          value: {
            sentence: 'Water 3 beds',
            fields: [
              {
                label: 'Beds',
                value: 'Beans, twice\nPeas, once\nLeeks, once',
                edit: { kind: 'list', path: ['beds'] },
              },
            ],
          },
          version: 'version-1',
        },
      })}
    />,
    { nixie: ctx.nixie },
  );

  const peas = await rendered.findByRole('checkbox', { name: 'Peas, once', checked: true });

  await waitFor(() => {
    expect(peas).toBeEnabled();
  });

  await ctx.user.click(peas);
  await ctx.user.click(rendered.getByRole('button', { name: 'Water' }));

  await waitFor(() => {
    expect(ctx.readAnswers()).toStrictEqual([
      {
        questionID: 'question-1',
        choice: 'approve',
        seenDescriptionVersion: 'version-1',
        edits: [{ path: ['beds'], value: [{ bed: 'beans' }, { bed: 'leeks' }] }],
      },
    ]);
  });
});

test('it sends no edit when every item is ticked again', async () => {
  const ctx = setupTest();

  ctx.updateValue('kernel.result', {
    result: null,
    input: {
      kind: 'present',
      value: { beds: [{ bed: 'beans' }, { bed: 'peas' }, { bed: 'leeks' }] },
    },
  });

  const busy: boolean[] = [];

  const rendered = render(
    <QuestionCard
      areNamesSettled
      onBusy={(_question, isBusy) => {
        busy.push(isBusy);
      }}
      onSettled={() => {}}
      outcome={null}
      question={buildMockQuestion({
        choices: [
          { choice: 'approve', label: 'Water', takesEdits: true },
          { choice: 'reject', label: 'Reject' },
        ],
        description: {
          kind: 'drawn',
          value: {
            sentence: 'Water 3 beds',
            fields: [
              {
                label: 'Beds',
                value: 'Beans, twice\nPeas, once\nLeeks, once',
                edit: { kind: 'list', path: ['beds'] },
              },
            ],
          },
          version: 'version-1',
        },
      })}
    />,
    { nixie: ctx.nixie },
  );

  const peas = await rendered.findByRole('checkbox', { name: 'Peas, once' });

  await waitFor(() => {
    expect(peas).toBeEnabled();
  });

  await ctx.user.click(peas);
  await ctx.user.click(peas);

  const busyBefore = [...busy];

  await ctx.user.click(rendered.getByRole('button', { name: 'Water' }));

  await waitFor(() => {
    expect(ctx.readAnswers()).toStrictEqual([
      { questionID: 'question-1', choice: 'approve', seenDescriptionVersion: 'version-1' },
    ]);
  });

  // a card with an item out stays out of an answer to several
  expect(busyBefore).toStrictEqual([true, false]);
});

test('it takes no approval while no item is ticked, and says so', async () => {
  const ctx = setupTest();

  ctx.updateValue('kernel.result', {
    result: null,
    input: {
      kind: 'present',
      value: { beds: [{ bed: 'beans' }, { bed: 'peas' }, { bed: 'leeks' }] },
    },
  });

  const rendered = render(
    <QuestionCard
      areNamesSettled
      onSettled={() => {}}
      outcome={null}
      question={buildMockQuestion({
        choices: [
          { choice: 'approve', label: 'Water', takesEdits: true },
          { choice: 'reject', label: 'Reject' },
        ],
        description: {
          kind: 'drawn',
          value: {
            sentence: 'Water 3 beds',
            fields: [
              {
                label: 'Beds',
                value: 'Beans, twice\nPeas, once\nLeeks, once',
                edit: { kind: 'list', path: ['beds'] },
              },
            ],
          },
          version: 'version-1',
        },
      })}
    />,
    { nixie: ctx.nixie },
  );

  const peas = await rendered.findByRole('checkbox', { name: 'Peas, once' });

  await waitFor(() => {
    expect(peas).toBeEnabled();
  });

  await ctx.user.click(rendered.getByRole('checkbox', { name: 'Beans, twice' }));
  await ctx.user.click(peas);
  await ctx.user.click(rendered.getByRole('checkbox', { name: 'Leeks, once' }));

  expect(rendered.getByRole('alert')).toHaveTextContent('Tick at least one to approve.');
  expect(rendered.getByRole('button', { name: 'Water' })).toBeDisabled();
  expect(rendered.getByRole('button', { name: 'Reject' })).toBeEnabled();

  await ctx.user.click(peas);

  expect(rendered.queryByRole('alert')).toBeNull();
  expect(rendered.getByRole('button', { name: 'Water' })).toBeEnabled();
});

test.each([
  ['nixie no longer holds the input', { kind: 'forgotten' } as const],
  [
    'the input holds another number of items',
    { kind: 'present', value: { beds: [{ bed: 'beans' }] } } as const,
  ],
])('it shows the lines with no ticks when %s', async (_name, input) => {
  const ctx = setupTest();

  ctx.updateValue('kernel.result', { result: null, input });

  const rendered = render(
    <QuestionCard
      areNamesSettled
      onSettled={() => {}}
      outcome={null}
      question={buildMockQuestion({
        choices: [
          { choice: 'approve', label: 'Water', takesEdits: true },
          { choice: 'reject', label: 'Reject' },
        ],
        description: {
          kind: 'drawn',
          value: {
            sentence: 'Water 3 beds',
            fields: [
              {
                label: 'Beds',
                value: 'Beans, twice\nPeas, once\nLeeks, once',
                edit: { kind: 'list', path: ['beds'] },
              },
            ],
          },
          version: 'version-1',
        },
      })}
    />,
    { nixie: ctx.nixie },
  );

  await waitFor(() => {
    expect(rendered.queryAllByRole('checkbox').length).toBe(0);
  });

  expect(rendered.container).toHaveTextContent(/Beans, twice\s*Peas, once\s*Leeks, once/u);
  expect(rendered.getByRole('button', { name: 'Water' })).toBeEnabled();
});

test('it shows the lines with no ticks when the input does not load', async () => {
  const ctx = setupTest();

  const rendered = render(
    <QuestionCard
      areNamesSettled
      onSettled={() => {}}
      outcome={null}
      question={buildMockQuestion({
        choices: [
          { choice: 'approve', label: 'Water', takesEdits: true },
          { choice: 'reject', label: 'Reject' },
        ],
        description: {
          kind: 'drawn',
          value: {
            sentence: 'Water 3 beds',
            fields: [
              {
                label: 'Beds',
                value: 'Beans, twice\nPeas, once\nLeeks, once',
                edit: { kind: 'list', path: ['beds'] },
              },
            ],
          },
          version: 'version-1',
        },
      })}
    />,
    { nixie: ctx.nixie },
  );

  await waitFor(() => {
    expect(rendered.queryAllByRole('checkbox').length).toBe(0);
  });

  expect(rendered.container).toHaveTextContent(/Beans, twice\s*Peas, once\s*Leeks, once/u);
});

test('it shows no ticks, and reads nothing, on a card that takes no change', () => {
  const ctx = setupTest();

  const rendered = render(
    <QuestionCard
      areNamesSettled
      onSettled={() => {}}
      outcome={null}
      question={buildMockQuestion({
        description: {
          kind: 'drawn',
          value: {
            sentence: 'Water 2 beds',
            fields: [
              { label: 'Beds', value: 'Beans\nPeas', edit: { kind: 'list', path: ['beds'] } },
            ],
          },
          version: 'version-1',
        },
      })}
    />,
    { nixie: ctx.nixie },
  );

  const reads = ctx.calls.filter((call) => call.operation === 'kernel.result');

  expect({ ticks: rendered.queryAllByRole('checkbox').length, reads }).toStrictEqual({
    ticks: 0,
    reads: [],
  });
});

test('it keeps what you took out when nixie draws the card again over the same list', async () => {
  const ctx = setupTest();

  ctx.updateValue('kernel.result', {
    result: null,
    input: { kind: 'present', value: { beds: [{ bed: 'beans' }, { bed: 'peas' }] } },
  });

  const question = buildMockQuestion({
    choices: [{ choice: 'approve', label: 'Water', takesEdits: true }],
    description: {
      kind: 'drawn',
      value: {
        sentence: 'Water 2 beds',
        fields: [{ label: 'Beds', value: 'Beans\nPeas', edit: { kind: 'list', path: ['beds'] } }],
      },
      version: 'version-1',
    },
  });

  const redrawn = buildMockQuestion({
    choices: [{ choice: 'approve', label: 'Water', takesEdits: true }],
    description: {
      kind: 'drawn',
      value: {
        sentence: 'Water 2 beds in the rain',
        fields: [{ label: 'Beds', value: 'Beans\nPeas', edit: { kind: 'list', path: ['beds'] } }],
      },
      version: 'version-2',
    },
  });

  const Board = (): ReactNode => {
    const [current, setCurrent] = useState(question);

    return (
      <>
        <QuestionCard areNamesSettled onSettled={() => {}} outcome={null} question={current} />
        <button
          onClick={() => {
            setCurrent(redrawn);
          }}
          type="button"
        >
          Draw again
        </button>
      </>
    );
  };

  const rendered = render(<Board />, { nixie: ctx.nixie });

  const peas = await rendered.findByRole('checkbox', { name: 'Peas' });

  await waitFor(() => {
    expect(peas).toBeEnabled();
  });

  await ctx.user.click(peas);

  const gate = ctx.hold('kernel.result');

  await ctx.user.click(rendered.getByRole('button', { name: 'Draw again' }));
  await rendered.findByRole('alert', { name: 'What changed' });

  // nixie has not said yet which items the new drawing stands for
  const isOffMeanwhile = rendered.getByRole('button', { name: 'Water' }).hasAttribute('disabled');

  gate.resolve();

  await waitFor(() => {
    expect(rendered.getByRole('button', { name: 'Water' })).toBeEnabled();
  });

  await ctx.user.click(rendered.getByRole('button', { name: 'Water' }));

  await waitFor(() => {
    expect(ctx.readAnswers()).toStrictEqual([
      {
        questionID: 'question-1',
        choice: 'approve',
        seenDescriptionVersion: 'version-2',
        edits: [{ path: ['beds'], value: [{ bed: 'beans' }] }],
      },
    ]);
  });

  expect(isOffMeanwhile).toBeTrue();
});

test('it folds a long list under its count, and says how many items you kept', async () => {
  const ctx = setupTest();

  ctx.updateValue('kernel.result', {
    result: null,
    input: { kind: 'present', value: { beds: ['a', 'b', 'c', 'd', 'e', 'f'] } },
  });

  const rendered = render(
    <QuestionCard
      areNamesSettled
      onSettled={() => {}}
      outcome={null}
      question={buildMockQuestion({
        choices: [{ choice: 'approve', label: 'Water', takesEdits: true }],
        description: {
          kind: 'drawn',
          value: {
            sentence: 'Water 6 beds',
            fields: [
              {
                label: 'Beds',
                value: 'Beans\nPeas\nLeeks\nKale\nChard\nBeets',
                edit: { kind: 'list', path: ['beds'] },
              },
            ],
          },
          version: 'version-1',
        },
      })}
    />,
    { nixie: ctx.nixie },
  );

  await ctx.user.click(rendered.getByText('6 items'));

  const kale = rendered.getByRole('checkbox', { name: 'Kale' });

  await waitFor(() => {
    expect(kale).toBeEnabled();
  });

  await ctx.user.click(kale);

  expect(rendered.getByText('5 of 6 items ticked')).toBeInTheDocument();
});

test('it shows only the items you approved once the card is answered', async () => {
  const ctx = setupTest();

  ctx.updateValue('kernel.result', {
    result: null,
    input: { kind: 'present', value: { beds: [{ bed: 'beans' }, { bed: 'peas' }] } },
  });

  const Board = (): ReactNode => {
    const [outcome, setOutcome] = useState<CardOutcome | null>(null);

    return (
      <QuestionCard
        areNamesSettled
        onSettled={(_question, answer) => {
          const next = answer.kind === 'answered' ? answer : null;

          setOutcome(next);
        }}
        outcome={outcome}
        question={boardQuestion}
      />
    );
  };

  const boardQuestion = buildMockQuestion({
    choices: [{ choice: 'approve', label: 'Water', takesEdits: true }],
    description: {
      kind: 'drawn',
      value: {
        sentence: 'Water 2 beds',
        fields: [{ label: 'Beds', value: 'Beans\nPeas', edit: { kind: 'list', path: ['beds'] } }],
      },
      version: 'version-1',
    },
  });

  const rendered = render(<Board />, { nixie: ctx.nixie });

  const peas = await rendered.findByRole('checkbox', { name: 'Peas' });

  await waitFor(() => {
    expect(peas).toBeEnabled();
  });

  await ctx.user.click(peas);
  await ctx.user.click(rendered.getByRole('button', { name: 'Water' }));

  await waitFor(() => {
    expect(rendered.queryAllByRole('checkbox').length).toBe(0);
  });

  expect(rendered.getByText('Beans')).toBeInTheDocument();
  expect(rendered.queryByText(/Peas/u)).toBeNull();
});
