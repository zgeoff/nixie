import { expect, test } from 'bun:test';
import { within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { waitFor } from '@zgeoff/testing';
import { CatchUpContext } from '../live/catch-up-context.ts';
import { LiveProvider } from '../live/live-provider.tsx';
import { buildLiveStreams } from '../test-utils/build-live-streams.ts';
import { buildMockQuestion } from '../test-utils/build-mock-question.ts';
import { buildMockWireEvent } from '../test-utils/build-mock-wire-event.ts';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../test-utils/render-with-router.tsx';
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
    updateResult: stub.updateResult,
    user: userEvent.setup(),
    readAnswers: () =>
      stub.calls.filter((call) => call.operation === 'kernel.answer').map((call) => call.input),
    readChanges: () =>
      stub.calls.filter((call) => call.operation === 'rules.change').map((call) => call.input),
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

test('it shows each line of the card in full while it offers to save a rule', () => {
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
            sentence: 'Remember a memory item',
            fields: [{ label: 'Source', value: 'The spare key is with Ola.' }],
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
    />,
    { nixie: ctx.nixie },
  );

  expect(rendered.getByLabelText('Remember a permission')).toBeInTheDocument();
  expect(rendered.getByText('The spare key is with Ola.')).toBeVisible();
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
    expect(ctx.calls.filter((call) => call.clientActionID !== undefined)).toStrictEqual([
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

test('it turns every button of the card off while the page catches up', () => {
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

test('it opens a note when you press Reject, sends both on the second press, and goes back on Keep it', async () => {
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

  await ctx.user.click(rendered.getByRole('button', { name: 'Reject' }));
  await ctx.user.click(rendered.getByRole('button', { name: 'Keep it' }));

  const isBack = rendered.queryByRole('button', { name: 'Water' }) !== null;

  await ctx.user.click(rendered.getByRole('button', { name: 'Reject' }));
  await ctx.user.type(rendered.getByLabelText('Note (optional)'), 'It rained.');
  await ctx.user.click(rendered.getByRole('button', { name: 'Reject' }));

  await waitFor(() => {
    expect(ctx.readAnswers()).toHaveLength(1);
  });

  expect({ isBack, answers: ctx.readAnswers() }).toStrictEqual({
    isBack: true,
    answers: [
      {
        questionID: 'question-1',
        choice: 'reject',
        seenDescriptionVersion: 'version-1',
        note: 'It rained.',
      },
    ],
  });
});

test('it leaves a suggested rule with one press on Not now', async () => {
  const ctx = setupTest();

  const rendered = render(
    <QuestionCard
      areNamesSettled
      onSettled={() => {}}
      outcome={null}
      question={buildMockQuestion({ operation: 'rules.suggest' })}
    />,
    { nixie: ctx.nixie },
  );

  await ctx.user.click(rendered.getByRole('button', { name: 'Not now' }));

  await waitFor(() => {
    expect(ctx.readAnswers()).toStrictEqual([
      { questionID: 'question-1', choice: 'reject', seenDescriptionVersion: 'version-1' },
    ]);
  });
});

test('it keeps Reject alone on a card whose details are gone, and says so', () => {
  const ctx = setupTest();

  const rendered = render(
    <QuestionCard
      areNamesSettled
      onSettled={() => {}}
      outcome={null}
      question={buildMockQuestion({
        description: { kind: 'failed' },
        choices: [
          { choice: 'approve', label: 'Water' },
          { choice: 'reject', label: 'Reject' },
          { choice: 'later', label: 'Later' },
        ],
      })}
    />,
    { nixie: ctx.nixie },
  );

  expect({
    buttons: rendered.getAllByRole('button').map((button) => button.textContent),
    isTold: rendered.queryByText(/The details of this action are gone/u) !== null,
  }).toStrictEqual({ buttons: ['Reject'], isTold: true });
});

test('it marks a card that always asks, and says how long it has left by the clock it is given', () => {
  const ctx = setupTest();

  const rendered = render(
    <QuestionCard
      areNamesSettled
      onSettled={() => {}}
      outcome={null}
      question={buildMockQuestion({
        expiry: { atMs: 1_800_000_000_000 + 3 * 86_400_000, source: 'policy' },
      })}
    />,
    { nixie: ctx.nixie },
  );

  expect(rendered.getByRole('region')).toHaveTextContent(
    /Always asks.*Lapses in 3 days, on Jan 18/u,
  );
});

test('it lists each step from the starting message to the task that asked, by name', async () => {
  const ctx = setupTest();

  const rendered = render(
    <QuestionCard
      areNamesSettled={false}
      onSettled={() => {}}
      outcome={null}
      question={buildMockQuestion({
        cause: [
          { type: 'garden.message', id: 'message-1' },
          { type: 'garden.task', id: 'task-1' },
        ],
      })}
    />,
    {
      nixie: ctx.nixie,
      modules: [
        {
          name: 'garden',
          subjects: {
            types: ['garden.message', 'garden.task'],
            name: (subject) =>
              Promise.resolve(`the ${subject.type.replace('garden.', '')} ${subject.id}`),
          },
        },
      ],
    },
  );

  await rendered.findByText('the task task-1');

  const steps = rendered.getAllByRole('listitem', { hidden: true }).map((step) => step.textContent);

  expect(steps).toStrictEqual(['the message message-1', 'the task task-1']);
});

test('it lists no steps for a card with no cause', () => {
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

  expect(rendered.queryByText('How this came about')).toBeNull();
});

test('it runs what the card offers beside the action, then approves the card', async () => {
  const ctx = setupTest();

  ctx.updateValue('rules.end-mandate', { retired: [], kept: [] });

  const rendered = render(
    <QuestionCard
      areNamesSettled
      onSettled={() => {}}
      outcome={null}
      question={buildMockQuestion({
        reason: {
          kind: 'ruling',
          reason: {
            text: '',
            credits: [],
            detail: {
              offers: [
                {
                  label: 'Mark shop.example known',
                  operation: 'rules.end-mandate',
                  input: { mandate: 'man_4k2' },
                },
              ],
            },
          },
          sendID: null,
        },
      })}
    />,
    { nixie: ctx.nixie },
  );

  await ctx.user.click(rendered.getByRole('button', { name: 'Mark shop.example known' }));

  await waitFor(() => {
    expect(ctx.readAnswers()).toHaveLength(1);
  });

  const presses = ctx.calls.filter((call) => call.clientActionID !== undefined);

  expect(presses.map((call) => [call.operation, call.input])).toStrictEqual([
    ['rules.end-mandate', { mandate: 'man_4k2' }],
    [
      'kernel.answer',
      { questionID: 'question-1', choice: 'approve', seenDescriptionVersion: 'version-1' },
    ],
  ]);
});

test('it keeps the card open and says why when nixie refuses what the card offers', async () => {
  const ctx = setupTest();

  ctx.updateResult('rules.end-mandate', {
    kind: 'refused',
    actionID: 'action-2',
    refusal: { code: 'blocked', message: 'the place is on your blocked list' },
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
            text: '',
            credits: [],
            detail: {
              offers: [
                { label: 'Mark it known', operation: 'rules.end-mandate', input: { mandate: 'm' } },
              ],
            },
          },
          sendID: null,
        },
      })}
    />,
    { nixie: ctx.nixie },
  );

  await ctx.user.click(rendered.getByRole('button', { name: 'Mark it known' }));

  const alert = await rendered.findByRole('alert');

  expect({
    text: alert.textContent,
    answers: ctx.readAnswers(),
    canApprove: rendered.getByRole('button', { name: 'Water' }).hasAttribute('disabled'),
  }).toStrictEqual({
    text: 'That did not happen, so this still waits. nixie refused it: the place is on your blocked list.',
    answers: [],
    canApprove: false,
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

  const rendered = render(
    <QuestionCard
      areNamesSettled
      onSettled={() => {}}
      outcome={null}
      question={buildMockQuestion({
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
      })}
    />,
    { nixie: ctx.nixie },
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
    {
      rule: 'rule-1',
      item: 'item-1',
      version: 1,
      state: 'active',
      atMs: 1_800_000_000_000,
      body: { name: 'always garden.water', ruling: 'allow' },
      issues: [],
      words: { words: '**Allow** `garden.water` when the actor is `actor-assistant`.' },
      lastDecidedAtMs: null,
      mandateID: null,
    },
  ]);

  const rendered = render(
    <QuestionCard
      areNamesSettled
      onSettled={() => {}}
      outcome={null}
      question={buildMockQuestion({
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
      })}
    />,
    { nixie: ctx.nixie },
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

  const rendered = render(
    <QuestionCard
      areNamesSettled
      onSettled={() => {}}
      outcome={null}
      question={buildMockQuestion({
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
                  destinations: [
                    { kind: 'address', in: ['sam@shop.example', 'ines@shop.example'] },
                  ],
                },
              },
              alwaysWords: '**Allow** `garden.write`.',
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

test('it undoes the rules that an approved card gave a task, and names each rule that stays', async () => {
  const ctx = setupTest();

  ctx.updateValue('rules.take-back-task', { takenBack: ['rul_1'], left: ['rul_2'] });

  ctx.updateValue('rules.list', [
    {
      rule: 'rul_2',
      item: 'rule-2',
      version: 2,
      state: 'active',
      atMs: 1_800_000_000_000,
      body: { name: 'seed shops', ruling: 'allow' },
      issues: [],
      words: { words: 'Allow.' },
      lastDecidedAtMs: null,
      mandateID: null,
    },
  ]);

  const rendered = renderWithRouter(
    <QuestionCard
      areNamesSettled
      onSettled={() => {}}
      outcome={{
        kind: 'answered',
        choice: 'approve',
        answer: {
          kind: 'answered',
          result: { kind: 'done', actionID: 'action-1', value: { rules: ['rul_1', 'rul_2'] } },
        },
      }}
      question={buildMockQuestion({ operation: 'rules.grant-task' })}
    />,
    { nixie: ctx.nixie },
  );

  const undo = await rendered.findByRole('button', { name: 'Undo' });

  await ctx.user.click(undo);
  await rendered.findByText('seed shops');

  const undone = ctx.calls.filter((call) => call.operation === 'rules.take-back-task');

  expect(undone.map((call) => call.input)).toStrictEqual([{ grantActionID: 'action-1' }]);
});

test('it says that nothing was taken back when every rule of the card changed since', async () => {
  const ctx = setupTest();

  ctx.updateValue('rules.take-back-task', { takenBack: [], left: ['rul_2'] });
  ctx.updateValue('rules.list', []);

  const rendered = renderWithRouter(
    <QuestionCard
      areNamesSettled
      onSettled={() => {}}
      outcome={{
        kind: 'answered',
        choice: 'approve',
        answer: {
          kind: 'answered',
          result: { kind: 'done', actionID: 'action-1', value: { rules: ['rul_2'] } },
        },
      }}
      question={buildMockQuestion({ operation: 'rules.grant-task' })}
    />,
    { nixie: ctx.nixie },
  );

  const undo = await rendered.findByRole('button', { name: 'Undo' });

  await ctx.user.click(undo);

  await expect(rendered.findByText('Nothing was taken back.')).resolves.toBeInTheDocument();
});

test('it offers no Undo on an approved card of another action', async () => {
  const ctx = setupTest();

  const rendered = renderWithRouter(
    <QuestionCard
      areNamesSettled
      onSettled={() => {}}
      outcome={{
        kind: 'answered',
        choice: 'approve',
        answer: { kind: 'answered', result: { kind: 'done', actionID: 'action-1', value: null } },
      }}
      question={buildMockQuestion()}
    />,
    { nixie: ctx.nixie },
  );

  await rendered.findByRole('link', { name: 'See it in Activity.' });

  expect(rendered.queryByRole('button', { name: 'Undo' })).toBeNull();
});
