import { expect, test } from 'bun:test';
import { fireEvent } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { waitFor } from '@zgeoff/testing';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { CatchUpContext } from '../live/catch-up-context.ts';
import { LiveProvider } from '../live/live-provider.tsx';
import { buildLiveStreams } from '../test-utils/build-live-streams.ts';
import { buildMockQuestion } from '../test-utils/build-mock-question.ts';
import { buildMockWireEvent } from '../test-utils/build-mock-wire-event.ts';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../test-utils/render-with-router.tsx';
import { render } from '../test-utils/render.tsx';
import type { CardOutcome } from './pick-question-cards.ts';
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

test('it keeps a private line closed until you press, then lets you change it', async () => {
  const ctx = setupTest();

  ctx.updateValue('kernel.result', {
    result: null,
    input: { kind: 'present', value: { body: 'a surprise party' } },
    card: {
      sentence: 'Write a private note',
      fields: [
        {
          label: 'Text',
          value: 'a surprise party',
          edit: { path: ['body'], kind: 'text' },
          isPrivate: true,
        },
      ],
    },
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
          value: { sentence: 'Write a private note', fields: [{ label: 'Text', isPrivate: true }] },
          version: 'version-1',
        },
      })}
    />,
    { nixie: ctx.nixie },
  );

  const readsBefore = ctx.calls.filter((call) => call.operation === 'kernel.result');

  await ctx.user.click(rendered.getByRole('button', { name: 'Show private' }));
  await rendered.findByText('a surprise party');
  await ctx.user.click(rendered.getByRole('button', { name: 'Edit' }));

  const form = rendered.getByRole('textbox', { name: 'Text' });

  await ctx.user.clear(form);
  await ctx.user.type(form, 'a quiet dinner');

  const hide = rendered.getByRole('button', { name: 'Hide private' });
  const isKeptOpen = hide.hasAttribute('disabled');

  await ctx.user.click(rendered.getByRole('button', { name: 'Water' }));

  await waitFor(() => {
    expect(ctx.calls.map((call) => call.operation)).toContain('kernel.answer');
  });

  expect({
    isKeptOpen,
    readsBefore,
    reads: ctx.calls.filter((call) => call.operation === 'kernel.result').map((call) => call.input),
    answers: ctx.calls
      .filter((call) => call.operation === 'kernel.answer')
      .map((call) => call.input),
  }).toStrictEqual({
    isKeptOpen: true,
    readsBefore: [],
    reads: [{ actionID: 'action-1', showPrivate: true }],
    answers: [
      {
        questionID: 'question-1',
        choice: 'approve',
        seenDescriptionVersion: 'version-1',
        edits: [{ path: ['body'], value: 'a quiet dinner' }],
      },
    ],
  });
});

test('it lets you change a single time in the zone nixie is set to, sends it, and then shows it', async () => {
  const ctx = setupTest();

  ctx.updateValue('kernel.result', {
    result: null,
    input: {
      kind: 'present',
      value: { name: 'Kiln', when: { at: Date.parse('2031-05-09T00:00:00Z') } },
    },
    card: null,
  });

  const question = buildMockQuestion({
    choices: [{ choice: 'approve', label: 'Set', takesEdits: true }],
    description: {
      kind: 'drawn',
      value: {
        sentence: 'Set the reminder Kiln',
        fields: [
          {
            label: 'When',
            value: 'once on Fri 9 May 2031 at 09:00 (Asia/Tokyo)',
            edit: { path: ['when', 'at'], kind: 'time' },
          },
        ],
      },
      version: 'version-1',
    },
  });

  const Card = (): ReactNode => {
    const [outcome, setOutcome] = useState<CardOutcome | null>(null);

    return (
      <QuestionCard
        areNamesSettled
        onSettled={(_question, answer) => {
          const settled = answer.kind === 'answered' ? answer : null;

          setOutcome(settled);
        }}
        outcome={outcome}
        question={question}
      />
    );
  };

  const rendered = render(<Card />, {
    nixie: ctx.nixie,
    modules: [{ name: 'time', nav: [], readZone: () => Promise.resolve('Asia/Tokyo') }],
  });

  await ctx.user.click(rendered.getByRole('button', { name: 'Edit' }));

  const picker = await rendered.findByLabelText('When, on the clock of Asia/Tokyo');

  const before = picker.getAttribute('value');

  fireEvent.change(picker, { target: { value: '' } });

  const isEmptySendable = rendered.getByRole('button', { name: 'Set' }).matches(':enabled');

  fireEvent.change(picker, { target: { value: '2031-05-10T18:30' } });

  await ctx.user.click(rendered.getByRole('button', { name: 'Set' }));

  const said = await rendered.findByText(/\(Asia\/Tokyo\)$/u, { selector: 'dd' });

  expect({
    before,
    isEmptySendable,
    said: said.textContent,
    answers: ctx.calls
      .filter((call) => call.operation === 'kernel.answer')
      .map((call) => call.input),
  }).toStrictEqual({
    before: '2031-05-09T09:00',
    isEmptySendable: false,
    said: expect.stringMatching(/May 10, 2031.*6:30/u),
    answers: [
      {
        questionID: 'question-1',
        choice: 'approve',
        seenDescriptionVersion: 'version-1',
        edits: [{ path: ['when', 'at'], value: Date.parse('2031-05-10T09:30:00Z') }],
      },
    ],
  });
});

test('it closes the private words again on a press, and once a forget erases something', async () => {
  const ctx = setupTest();
  const streams = buildLiveStreams();

  ctx.updateValue('kernel.result', {
    result: null,
    input: { kind: 'present', value: { body: 'a surprise party' } },
    card: {
      sentence: 'Write a private note',
      fields: [{ label: 'Text', value: 'a surprise party', isPrivate: true }],
    },
  });

  const rendered = render(
    <LiveProvider onRefused={() => {}}>
      <QuestionCard
        areNamesSettled
        onSettled={() => {}}
        outcome={null}
        question={buildMockQuestion({
          description: {
            kind: 'drawn',
            value: {
              sentence: 'Write a private note',
              fields: [{ label: 'Text', isPrivate: true }],
            },
            version: 'version-1',
          },
        })}
      />
    </LiveProvider>,
    { nixie: { ...ctx.nixie, client: { ...ctx.nixie.client, follow: streams.clientFollow } } },
  );

  await ctx.user.click(rendered.getByRole('button', { name: 'Show private' }));

  const hide = await rendered.findByRole('button', { name: 'Hide private' });

  await ctx.user.click(hide);

  const afterPress = rendered.queryByText('a surprise party');

  await ctx.user.click(rendered.getByRole('button', { name: 'Show private' }));
  await rendered.findByText('a surprise party');

  streams.opened[0]?.push({
    kind: 'event',
    event: buildMockWireEvent({ eventKind: 'events.erased' }),
  });

  await waitFor(() => {
    expect(rendered.queryByText('a surprise party')).not.toBeInTheDocument();
  });

  const reads = ctx.calls.filter((call) => call.operation === 'kernel.result');

  expect({ afterPress, reads: reads.length }).toStrictEqual({ afterPress: null, reads: 2 });
});

test('it names the browser in which you answered a card that left the list', async () => {
  const ctx = setupTest();

  ctx.updateValue('kernel.questions', [
    buildMockQuestion({
      state: {
        kind: 'answered',
        byActorID: 'actor-you',
        choice: 'approve',
        atMs: 1_800_000_000_500,
        presence: null,
        answeredFrom: { type: 'devices.session', id: 'session-2' },
      },
    }),
  ]);

  const rendered = renderWithRouter(
    <QuestionCard
      areNamesSettled
      onSettled={() => {}}
      outcome={{ kind: 'gone' }}
      question={buildMockQuestion()}
    />,
    {
      nixie: ctx.nixie,
      modules: [
        {
          name: 'devices',
          subjects: {
            types: ['devices.session'],
            name: () => Promise.resolve('the browser “porch tablet”'),
          },
        },
      ],
    },
  );

  const status = await rendered.findByText(/porch tablet/u);

  expect(status).toHaveTextContent(
    'It was already answered: approved. You answered it in the browser “porch tablet”. See Activity for how it ended.',
  );
});
