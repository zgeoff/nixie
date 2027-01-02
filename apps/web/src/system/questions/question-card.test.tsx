import { expect, onTestFinished, spyOn, test } from 'bun:test';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { waitFor } from '@zgeoff/testing';
import type { ReactNode } from 'react';
import { useState } from 'react';
import invariant from 'tiny-invariant';
import { CatchUpContext } from '../live/catch-up-context.ts';
import { buildMockQuestion } from '../test-utils/build-mock-question.ts';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../test-utils/render-with-router.tsx';
import { render } from '../test-utils/render.tsx';
import type { CardOutcome } from './pick-question-cards.ts';
import { QuestionCard } from './question-card.tsx';

test.each([
  ['google', 'google.connect'],
  ['mcp', 'mcp.sign-in'],
] as const)(
  'it opens a %s sign-in from the approval without caching its address',
  async (name, operation) => {
    const ctx = setupTest();
    const address = 'https://accounts.example/sign-in?state=pear';
    const leave = spyOn(globalThis.location, 'assign').mockImplementation(() => {});

    onTestFinished(() => {
      leave.mockRestore();
    });

    const queryClient = new QueryClient();

    const cache = queryClient.getMutationCache();

    const question = buildMockQuestion({
      operation,
      choices: [{ choice: 'approve', label: 'Approve' }],
    });

    ctx.updateValue('kernel.answer', {
      kind: 'answered',
      result: { kind: 'done', actionID: question.actionID, value: { authorizeURL: address } },
    });

    const page = render(
      <QueryClientProvider client={queryClient}>
        <QuestionCard areNamesSettled onSettled={() => {}} outcome={null} question={question} />
      </QueryClientProvider>,
      { nixie: ctx.nixie, modules: [{ name, signInOperations: [operation] }] },
    );

    const approve = await page.findByRole('button', { name: 'Approve' });

    await ctx.user.click(approve);

    await waitFor(() => {
      expect(cache.getAll()[0]?.state.status).toBe('success');
    });

    expect(leave.mock.calls).toStrictEqual([[address]]);

    expect(cache.getAll()[0]?.state.data).toStrictEqual({
      kind: 'answered',
      result: { kind: 'done', actionID: question.actionID, value: null },
    });
  },
);

test('it shows the sign-in code on the card even when it folds after approval', async () => {
  const ctx = setupTest();

  const question = buildMockQuestion({
    operation: 'devices.issue-code',
    choices: [{ choice: 'approve', label: 'Issue code' }],
  });

  const code = 'H7JK4-2W9M6';

  ctx.updateValue('kernel.answer', {
    kind: 'answered',
    result: {
      kind: 'done',
      actionID: question.actionID,
      value: { kind: 'issued', code, expiresAtMs: 1_800_000_900_000 },
    },
  });

  const CodeCard = (): ReactNode => {
    const [outcome, setOutcome] = useState<CardOutcome | null>(null);

    return (
      <QuestionCard
        areNamesSettled
        fold={{ isOpen: outcome === null, onToggle: () => {} }}
        onSettled={(_question, answer) => {
          if (answer.kind === 'answered') {
            setOutcome(answer);
          }
        }}
        outcome={outcome}
        question={question}
      />
    );
  };

  const page = render(<CodeCard />, {
    nixie: ctx.nixie,
    modules: [{ name: 'devices', signInCodeOperations: ['devices.issue-code'] }],
  });

  const issue = await page.findByRole('button', { name: 'Issue code' });

  await ctx.user.click(issue);

  const status = await page.findByRole('status');

  expect(status).toHaveTextContent(`Sign-in code ${code}`);
});

test.each(['expired', 'damaged'] as const)(
  'it keeps the approval reason when the result is %s and the question description fails',
  async (state) => {
    const ctx = setupTest();

    ctx.updateValue('kernel.result', {
      input: state === 'expired' ? { kind: 'present', value: {} } : { kind: 'damaged' },
      result: { kind: 'failed', actionID: 'action-1', reason: state },
    });

    ctx.updateValue('kernel.questions', [buildMockQuestion({ description: { kind: 'failed' } })]);

    const rendered = render(
      <QuestionCard
        areNamesSettled
        onSettled={() => {}}
        outcome={{
          kind: 'answered',
          choice: 'approve',
          answer: {
            kind: 'answered',
            result: { kind: 'failed', actionID: 'action-1', reason: 'the tomato bed is dry' },
          },
        }}
        question={buildMockQuestion()}
      />,
      { nixie: ctx.nixie },
    );

    await waitFor(() => {
      expect(ctx.calls.some((call) => call.operation === 'kernel.questions')).toBe(true);
      expect(ctx.calls.some((call) => call.operation === 'kernel.result')).toBe(true);
    });

    expect(rendered.getByRole('status')).toHaveTextContent(
      'Approved, but it failed when it ran: the tomato bed is dry',
    );
  },
);

function setupTest() {
  const stub = buildStubNixie({
    'kernel.actors': [{ id: 'actor-assistant', role: 'assistant', label: 'the assistant' }],
    'kernel.answer': {
      kind: 'answered',
      result: { kind: 'done', actionID: 'action-1', value: null },
    },
    'rules.change': { rule: 'rule-1', version: 1 },
  });

  const mailQuestion = buildMockQuestion({
    operation: 'gmail.send',
    choices: [
      { choice: 'approve', label: 'Send', takesEdits: true },
      { choice: 'reject', label: 'Reject' },
    ],
    description: {
      kind: 'drawn',
      value: {
        sentence: 'Send a mail to sam@example.org',
        fields: [
          { label: 'As HTML', html: '<p>Does 10 suit you?</p>' },
          {
            label: 'Text',
            value: 'Does 10 suit you?',
            edit: { path: ['text'], kind: 'text', clears: [['html']] },
          },
          { label: 'Note', value: 'Bring gloves', edit: { path: ['note'], kind: 'text' } },
        ],
      },
      version: 'version-1',
    },
  });

  const MailCard = (): ReactNode => {
    const [outcome, setOutcome] = useState<CardOutcome | null>(null);

    return (
      <QuestionCard
        areNamesSettled
        onSettled={(_question, answer) => {
          if (answer.kind === 'answered') {
            setOutcome(answer);
          }
        }}
        outcome={outcome}
        question={mailQuestion}
      />
    );
  };

  return {
    calls: stub.calls,
    nixie: stub.nixie,

    // a card of a mail with HTML, whose text and note you can edit
    mailQuestion,
    renderMailCard: () => render(<MailCard />, { nixie: stub.nixie }),
    updateValue: stub.updateValue,
    updateResult: stub.updateResult,
    user: userEvent.setup(),
    readAnswers: () =>
      stub.calls.filter((call) => call.operation === 'kernel.answer').map((call) => call.input),

    // a card that folds, of a trigger for one time, in a nixie set to the zone
    startTimeCard: (atMs: number, zone: string) => {
      stub.updateValue('kernel.result', {
        result: null,
        input: { kind: 'present', value: { name: 'Kiln', when: { at: atMs } } },
      });

      const question = buildMockQuestion({
        choices: [{ choice: 'approve', label: 'Set', takesEdits: true }],
        description: {
          kind: 'drawn',
          value: {
            sentence: 'Set the trigger Kiln',
            fields: [
              {
                label: 'When',
                value: 'once on Fri 9 May 2031',
                edit: { path: ['when', 'at'], kind: 'time' },
              },
            ],
          },
          version: 'version-1',
        },
      });

      const Card = (): ReactNode => {
        const [outcome, setOutcome] = useState<CardOutcome | null>(null);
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
            onSettled={() => {
              setOutcome({
                kind: 'answered',
                choice: 'approve',
                answer: {
                  kind: 'answered',
                  result: { kind: 'done', actionID: 'action-1', value: null },
                },
              });
            }}
            outcome={outcome}
            question={question}
          />
        );
      };

      return render(<Card />, {
        nixie: stub.nixie,
        modules: [{ name: 'time', nav: [], readZone: () => Promise.resolve(zone) }],
      });
    },
  };
}

test.each([
  ['shows while the card waits', null, true],
  ['leaves out once the card is answered', { kind: 'gone' }, false],
] as const)('it %s the time you put a card off to', async (_case, outcome, isShown) => {
  const ctx = setupTest();

  const rendered = renderWithRouter(
    <QuestionCard
      areNamesSettled
      isPutOff
      onSettled={() => {}}
      outcome={outcome}
      question={buildMockQuestion({ laterUntilMs: 1_900_000_000_000 })}
    />,
    { nixie: ctx.nixie },
  );

  await rendered.findByText('Water the tomato bed');

  expect(rendered.queryByText('Put off until') !== null).toBe(isShown);
});

test('it names a thing in an offered rule that the action holds by its full ID', async () => {
  const ctx = setupTest();
  const bedID = '4db99b0b-55c3-4491-bd9f-5315149310d7';
  const goneID = '9f0c11aa-02d4-4c1e-8a55-7b0d3e6f2c18';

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
              always: {
                name: 'always garden.water',
                ruling: 'allow',
                checks: [
                  { arg: 'bedID', op: 'eq', value: bedID },
                  { arg: 'otherID', op: 'eq', value: goneID },
                ],
                uses: [{ type: 'garden.bed', in: ['bed_4k2p'] }],
              },
              alwaysWords: `**Allow** \`garden.water\` when \`bedID\` is \`${bedID}\` and \`otherID\` is \`${goneID}\`.`,
            },
          },
          sendID: null,
        },
      })}
    />,
    {
      nixie: ctx.nixie,
      modules: [
        {
          name: 'garden',
          nav: [],
          subjects: {
            types: ['garden.bed'],
            name: (subject) => {
              const name = subject.id === bedID ? 'the bed “North”' : null;

              return Promise.resolve(name);
            },
          },
        },
      ],
    },
  );

  const named = await rendered.findByText('the bed “North”');

  expect(named.closest('p')).toHaveTextContent(
    `Allow garden.water when bedID is the bed “North” and otherID is ${goneID}.`,
  );
});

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
              always: { name: 'always garden.water', ruling: 'allow', agents: ['agn_4t9q'] },
              alwaysWords: '**Allow** `garden.water` when the agent is `Aster`.',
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
    /^Remember a permissionSaving a permission also approves this request\.Allow garden\.water when the agent is Aster\.Always allow$/u,
  );

  expect(rendered.getByText('Aster', { selector: 'code' })).toBeInTheDocument();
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

test('it disables one-time and permanent approval while you choose a time to answer', async () => {
  const ctx = setupTest();

  const rendered = render(
    <QuestionCard
      areNamesSettled
      onSettled={() => {}}
      outcome={null}
      question={buildMockQuestion({
        choices: [
          { choice: 'approve', label: 'Water' },
          { choice: 'later', label: 'Later' },
        ],
        reason: {
          kind: 'ruling',
          reason: {
            text: 'no rule allows garden.water',
            credits: [],
            detail: {
              always: { name: 'water the garden', ruling: 'allow' },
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
  await ctx.user.click(rendered.getByRole('button', { name: 'Later' }));

  expect({
    once: rendered.getByRole('button', { name: 'Water' }).hasAttribute('disabled'),
    always: rendered.getByRole('button', { name: 'Always allow' }).hasAttribute('disabled'),
  }).toStrictEqual({ once: true, always: true });
});

test('it saves the rule as it came, beside the approval', async () => {
  const ctx = setupTest();
  const rule = { name: 'always garden.water', ruling: 'allow', agents: ['agn_4t9q'] };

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
            { choice: 'approve', label: 'Water', takesEdits: true },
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
    'Always allow',
    'Edit',
    'Later',
    'Reject',
    'Water',
  ]);
});

test('it hides the HTML of a mail while your text differs, and shows it again when you put the text back', async () => {
  const ctx = setupTest();
  const rendered = ctx.renderMailCard();

  await ctx.user.click(rendered.getByRole('button', { name: 'Edit' }));
  await ctx.user.type(rendered.getByRole('textbox', { name: 'Note' }), '!');

  const isShownAfterNote = rendered.queryByTitle('As HTML') !== null;

  await ctx.user.type(rendered.getByRole('textbox', { name: 'Text' }), '!!');

  const typed = rendered.getByRole('textbox', { name: 'Text' }).textContent;
  const isShownAfterText = rendered.queryByTitle('As HTML') !== null;

  await ctx.user.keyboard('{Backspace}{Backspace}');

  expect({ typed, isShownAfterNote, isShownAfterText }).toStrictEqual({
    typed: 'Does 10 suit you?!!',
    isShownAfterNote: true,
    isShownAfterText: false,
  });

  expect(rendered.getByTitle('As HTML')).toBeInTheDocument();
});

test('it shows the HTML of a mail again when you cancel the edit', async () => {
  const ctx = setupTest();
  const rendered = ctx.renderMailCard();

  await ctx.user.click(rendered.getByRole('button', { name: 'Edit' }));
  await ctx.user.type(rendered.getByRole('textbox', { name: 'Text' }), '!');
  await ctx.user.click(rendered.getByRole('button', { name: 'Cancel edit' }));

  expect(rendered.getByTitle('As HTML')).toBeInTheDocument();
});

test('it keeps the HTML of a mail off the card once you approved your own text', async () => {
  const ctx = setupTest();
  const rendered = ctx.renderMailCard();

  await ctx.user.click(rendered.getByRole('button', { name: 'Edit' }));
  await ctx.user.type(rendered.getByRole('textbox', { name: 'Text' }), '!');
  await ctx.user.click(rendered.getByRole('button', { name: 'Send' }));
  await rendered.findByText('Approved. nixie ran it.');

  expect(
    rendered
      .getAllByRole('definition')
      .filter((line) => line.closest('dl[aria-label="Request fields"]') !== null)
      .map((line) => line.textContent),
  ).toStrictEqual(['Does 10 suit you?!', 'Bring gloves']);
});

test('it keeps the HTML of a mail off while the card shows your text after another browser answered', async () => {
  const ctx = setupTest();

  const Card = (): ReactNode => {
    const [outcome, setOutcome] = useState<CardOutcome | null>(null);

    return (
      <>
        <QuestionCard
          areNamesSettled
          onSettled={() => {}}
          outcome={outcome}
          question={ctx.mailQuestion}
        />
        <button
          onClick={() => {
            setOutcome({ kind: 'gone' });
          }}
          type="button"
        >
          Answer elsewhere
        </button>
      </>
    );
  };

  const rendered = renderWithRouter(<Card />, { nixie: ctx.nixie });

  const editButton = await rendered.findByRole('button', { name: 'Edit' });

  await ctx.user.click(editButton);
  await ctx.user.type(rendered.getByRole('textbox', { name: 'Text' }), '!');
  await ctx.user.click(rendered.getByRole('button', { name: 'Answer elsewhere' }));

  expect(rendered.getByRole('textbox', { name: 'Text' })).toHaveTextContent('Does 10 suit you?!');
  expect(rendered.queryByTitle('As HTML')).toBeNull();
});

test('it shows the HTML of a mail that you rejected after an edit', async () => {
  const ctx = setupTest();

  ctx.updateValue('kernel.answer', {
    kind: 'answered',
    result: { kind: 'rejected', actionID: 'action-1', byActorID: 'actor-owner' },
  });

  const rendered = ctx.renderMailCard();

  await ctx.user.click(rendered.getByRole('button', { name: 'Edit' }));
  await ctx.user.type(rendered.getByRole('textbox', { name: 'Text' }), '!');
  await ctx.user.click(rendered.getByRole('button', { name: 'Reject' }));
  await ctx.user.click(rendered.getByRole('button', { name: 'Reject' }));
  await rendered.findByText('Rejected. nixie did not run it.');

  expect(rendered.getByTitle('As HTML')).toBeInTheDocument();
});

test('it offers no edit on a card that asks whether a send happened, because sending again sends the same words', () => {
  const ctx = setupTest();

  const rendered = render(
    <QuestionCard
      areNamesSettled
      onSettled={() => {}}
      outcome={null}
      question={{
        ...ctx.mailQuestion,
        reason: {
          kind: 'unknown-send',
          sendID: 'send-1',
          attempts: 1,
          why: 'refused',
          probes: [],
        },
        choices: [
          { choice: 'happened', label: 'It went' },
          { choice: 'retry', label: 'Send it again' },
          { choice: 'drop', label: 'Drop it' },
        ],
      }}
    />,
    { nixie: ctx.nixie },
  );

  expect(rendered.getAllByRole('button').map((button) => button.textContent)).toStrictEqual([
    'It went',
    'Send it again',
    'Drop it',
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

test('it says that no rule was saved when nixie refuses the rule after your approval', async () => {
  const ctx = setupTest();

  ctx.updateResult('rules.change', {
    kind: 'failed',
    actionID: 'action-2',
    reason: 'the disk is full',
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

  const alert = await rendered.findByRole('alert');

  expect(alert.textContent).toBe(
    'Approved, but nixie did not save the rule. It failed when it ran: the disk is full.',
  );
});

test.each([
  ['Send it again', 'retry'],
  ['It happened', 'happened'],
  ['Drop it', 'drop'],
] as const)('it answers a send that nixie lost track of with %s', async (label, choice) => {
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
          attempts: 1,
          why: 'probe-unknown',
          probes: [],
        },
        choices: [
          { choice: 'retry', label: 'Send it again' },
          { choice: 'happened', label: 'It happened' },
          { choice: 'drop', label: 'Drop it' },
        ],
      })}
    />,
    { nixie: ctx.nixie },
  );

  await ctx.user.click(rendered.getByRole('button', { name: label }));

  await waitFor(() => {
    expect(ctx.readAnswers()).toStrictEqual([
      { questionID: 'question-1', choice, seenDescriptionVersion: 'version-1' },
    ]);
  });
});

test('it puts the words back when you cancel an edit, and approves them unchanged', async () => {
  const ctx = setupTest();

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
            sentence: 'Water the tomato bed',
            fields: [{ label: 'Note', value: 'Two cans', edit: { path: ['note'], kind: 'text' } }],
          },
          version: 'version-1',
        },
      })}
    />,
    { nixie: ctx.nixie },
  );

  await ctx.user.click(rendered.getByRole('button', { name: 'Edit' }));
  await ctx.user.type(rendered.getByRole('textbox', { name: 'Note' }), ' and a half');
  await ctx.user.click(rendered.getByRole('button', { name: 'Cancel edit' }));

  const words = rendered.queryByText('Two cans');

  await ctx.user.click(rendered.getByRole('button', { name: 'Water' }));

  await waitFor(() => {
    expect(ctx.readAnswers()).toStrictEqual([
      { questionID: 'question-1', choice: 'approve', seenDescriptionVersion: 'version-1' },
    ]);
  });

  expect(words).toBeInTheDocument();
});

test('it says why nixie refused your change, and keeps the card open with your words', async () => {
  const ctx = setupTest();

  ctx.updateValue('kernel.answer', {
    kind: 'invalid-edit',
    issues: [{ path: ['note'], message: 'a note holds one line' }],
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
            sentence: 'Water the tomato bed',
            fields: [{ label: 'Note', value: 'Two cans', edit: { path: ['note'], kind: 'text' } }],
          },
          version: 'version-1',
        },
      })}
    />,
    { nixie: ctx.nixie },
  );

  await ctx.user.click(rendered.getByRole('button', { name: 'Edit' }));
  await ctx.user.type(rendered.getByRole('textbox', { name: 'Note' }), ' and a half');
  await ctx.user.click(rendered.getByRole('button', { name: 'Water' }));

  const status = await rendered.findByText(/^nixie refused your change/u);

  expect({
    role: status.getAttribute('role'),
    text: status.textContent,
    note: rendered.getByRole('textbox', { name: 'Note' }),
    approve: rendered.getByRole('button', { name: 'Water' }),
  }).toStrictEqual({
    role: 'status',
    text: 'nixie refused your change: a note holds one line.',
    note: expect.objectContaining({ value: 'Two cans and a half' }),
    approve: expect.objectContaining({ disabled: false }),
  });
});

test('it says why an answer did not reach nixie, and lets you press again', async () => {
  const ctx = setupTest();

  ctx.updateResult('kernel.answer', { kind: 'stopped', hasBegun: false });

  const rendered = render(
    <QuestionCard
      areNamesSettled
      onSettled={() => {}}
      outcome={null}
      question={buildMockQuestion()}
    />,
    { nixie: ctx.nixie },
  );

  await ctx.user.click(rendered.getByRole('button', { name: 'Water' }));

  const alert = await rendered.findByRole('alert');

  expect({
    text: alert.textContent,
    approve: rendered.getByRole('button', { name: 'Water' }),
  }).toStrictEqual({
    text: 'nixie is stopping or has not started. Try again in a moment.',
    approve: expect.objectContaining({ disabled: false }),
  });
});

test('it sends the note you wrote beside the time you put the card off to', async () => {
  const ctx = setupTest();

  const rendered = render(
    <QuestionCard
      areNamesSettled
      onSettled={() => {}}
      outcome={null}
      question={buildMockQuestion({ choices: [{ choice: 'later', label: 'Later' }] })}
    />,
    { nixie: ctx.nixie },
  );

  await ctx.user.click(rendered.getByRole('button', { name: 'Later' }));
  await ctx.user.type(rendered.getByRole('textbox', { name: /note/iu }), 'after the rain');
  await ctx.user.click(rendered.getByRole('button', { name: 'In 1 hour' }));

  await waitFor(() => {
    expect(ctx.readAnswers()).toStrictEqual([
      {
        questionID: 'question-1',
        choice: 'later',
        seenDescriptionVersion: 'version-1',
        note: 'after the rain',
        laterUntilMs: 1_800_003_600_000,
      },
    ]);
  });
});

test.each([
  ["no time past the action's own deadline", 'operation', 0],
  ['a time past the day the card lapses', 'policy', 1],
] as const)('it offers %s when you put a card off', async (_name, source, count) => {
  const ctx = setupTest();

  const rendered = render(
    <QuestionCard
      areNamesSettled
      onSettled={() => {}}
      outcome={null}
      question={buildMockQuestion({
        choices: [{ choice: 'later', label: 'Later' }],
        expiry: { atMs: 1_800_001_800_000, source },
      })}
    />,
    { nixie: ctx.nixie },
  );

  await ctx.user.click(rendered.getByRole('button', { name: 'Later' }));

  expect(rendered.queryAllByRole('button', { name: 'In 1 hour' })).toHaveLength(count);
});

test.each(['instructions.edit', 'skills.edit'])(
  'it keeps what you type in each box of a %s card with two passages to that box',
  async (operation) => {
    const ctx = setupTest();

    const question = buildMockQuestion({
      operation,
      choices: [{ choice: 'approve', label: 'Approve', takesEdits: true }],
      description: {
        kind: 'drawn',
        value: {
          sentence: 'Replace 2 passages in the text',
          fields: [
            { label: 'Find', value: 'rain' },
            {
              label: 'Replace it with',
              value: 'mist',
              edit: { path: ['changes', 0, 'replace'], kind: 'text' },
            },
            { label: 'Find', value: 'sun' },
            {
              label: 'Replace it with',
              value: 'shade',
              edit: { path: ['changes', 1, 'replace'], kind: 'text' },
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
            if (answer.kind === 'answered') {
              setOutcome(answer);
            }
          }}
          outcome={outcome}
          question={question}
        />
      );
    };

    const rendered = render(<Card />, { nixie: ctx.nixie });

    await ctx.user.click(rendered.getByRole('button', { name: 'Edit' }));

    const [first] = rendered.getAllByRole('textbox', { name: 'Replace it with' });

    invariant(first, 'the card has a box for each passage');

    await ctx.user.type(first, 'y dew');

    const boxes = rendered
      .getAllByRole('textbox', { name: 'Replace it with' })
      .map((box) => box.textContent);

    await ctx.user.click(rendered.getByRole('button', { name: 'Approve' }));
    await rendered.findByText('Approved. nixie ran it.');

    const shown = rendered
      .getAllByRole('definition')
      .filter((line) => line.closest('dl[aria-label="Request fields"]') !== null)
      .map((line) => line.textContent);

    expect({ boxes, answers: ctx.readAnswers(), shown }).toStrictEqual({
      boxes: ['misty dew', 'shade'],
      answers: [
        {
          questionID: 'question-1',
          choice: 'approve',
          seenDescriptionVersion: 'version-1',
          edits: [{ path: ['changes', 0, 'replace'], value: 'misty dew' }],
        },
      ],
      shown: ['rain', 'misty dew', 'sun', 'shade'],
    });
  },
);

test('it lets you change a single time in the zone nixie is set to, sends it, and then shows it', async () => {
  const ctx = setupTest();
  const rendered = ctx.startTimeCard(Date.parse('2031-05-09T00:00:00Z'), 'Asia/Tokyo');

  await ctx.user.click(rendered.getByRole('button', { name: 'Edit' }));

  const picker = await rendered.findByLabelText('When, on the clock of Asia/Tokyo');

  const before = picker.getAttribute('value');

  fireEvent.change(picker, { target: { value: '2031-05-10T18:30' } });

  await ctx.user.click(rendered.getByRole('button', { name: 'Set' }));

  const said = await rendered.findByText(/\(Asia\/Tokyo\)$/u, { selector: 'dd' });

  expect({ before, said: said.textContent, answers: ctx.readAnswers() }).toStrictEqual({
    before: '2031-05-09T09:00',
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

test.each([
  ['no time', '', 'Pick a date and a time.'],
  [
    'a time that the clock skips',
    '2031-03-09T02:30',
    'The clocks in America/New_York skip that time. Pick another.',
  ],
])('it takes no approval of a card whose picker holds %s', async (_name, value, message) => {
  const ctx = setupTest();
  const rendered = ctx.startTimeCard(Date.parse('2031-03-08T17:00:00Z'), 'America/New_York');

  await ctx.user.click(rendered.getByRole('button', { name: 'Edit' }));

  const picker = await rendered.findByLabelText('When, on the clock of America/New_York');

  fireEvent.change(picker, { target: { value } });

  expect({
    said: rendered.getByRole('alert').textContent,
    isSendable: rendered.getByRole('button', { name: 'Set' }).matches(':enabled'),
  }).toStrictEqual({ said: message, isSendable: false });
});

test('it still shows the time you picked after you fold the card and open it again', async () => {
  const ctx = setupTest();
  const rendered = ctx.startTimeCard(Date.parse('2031-05-09T00:00:00Z'), 'Asia/Tokyo');

  await ctx.user.click(rendered.getByRole('button', { name: 'Edit' }));

  const picker = await rendered.findByLabelText('When, on the clock of Asia/Tokyo');

  fireEvent.change(picker, { target: { value: '2031-05-10T18:30' } });

  await ctx.user.click(rendered.getByRole('button', { name: 'Set the trigger Kiln' }));
  await ctx.user.click(rendered.getByRole('button', { name: 'Set the trigger Kiln' }));

  const reopened = await rendered.findByLabelText('When, on the clock of Asia/Tokyo');

  expect(reopened.getAttribute('value')).toBe('2031-05-10T18:30');
});

test('it still shows the JSON you wrote after you fold the card and open it again', async () => {
  const ctx = setupTest();

  ctx.updateValue('kernel.result', {
    result: null,
    input: { kind: 'present', value: { bed: { row: 1 } } },
  });

  const question = buildMockQuestion({
    choices: [{ choice: 'approve', label: 'Plant', takesEdits: true }],
    description: {
      kind: 'drawn',
      value: {
        sentence: 'Plant the bed',
        fields: [
          { label: 'Bed', value: 'Row 1', edit: { path: ['bed'], kind: 'schema', schema: {} } },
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

  const rendered = render(<FoldingCard />, { nixie: ctx.nixie });

  await ctx.user.click(rendered.getByRole('button', { name: 'Edit' }));

  const written = await rendered.findByLabelText('Bed, as JSON');

  fireEvent.change(written, { target: { value: '{ "row": 2 }' } });

  await ctx.user.click(rendered.getByRole('button', { name: 'Plant the bed' }));
  await ctx.user.click(rendered.getByRole('button', { name: 'Plant the bed' }));

  const reopened = await rendered.findByLabelText('Bed, as JSON');

  await ctx.user.click(rendered.getByRole('button', { name: 'Plant' }));

  await waitFor(() => {
    expect(ctx.readAnswers()).toHaveLength(1);
  });

  expect(reopened).toHaveValue('{\n  "row": 2\n}');

  expect(ctx.readAnswers()).toStrictEqual([
    {
      questionID: 'question-1',
      choice: 'approve',
      seenDescriptionVersion: 'version-1',
      edits: [{ path: ['bed'], value: { row: 2 } }],
    },
  ]);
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

test('it can still reject when the drawing disappears while choosing Later', async () => {
  const ctx = setupTest();

  const question = buildMockQuestion({
    choices: [
      { choice: 'approve', label: 'Water' },
      { choice: 'reject', label: 'Reject' },
      { choice: 'later', label: 'Later' },
    ],
  });

  const rendered = render(
    <QuestionCard areNamesSettled onSettled={() => {}} outcome={null} question={question} />,
    { nixie: ctx.nixie },
  );

  await ctx.user.click(rendered.getByRole('button', { name: 'Later' }));

  rendered.rerender(
    <QuestionCard
      areNamesSettled
      onSettled={() => {}}
      outcome={null}
      question={{ ...question, description: { kind: 'failed' } }}
    />,
  );

  expect(rendered.getByRole('button', { name: 'Reject' })).toBeEnabled();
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

test('it keeps the decision separate from the underlying rule, IDs and full chain', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();

  const rendered = render(
    <QuestionCard
      areNamesSettled
      onSettled={() => {}}
      outcome={null}
      question={buildMockQuestion({
        cause: [
          { type: 'garden.bed', id: 'bed-1' },
          { type: 'garden.patch', id: 'patch-2' },
        ],
        expiry: { atMs: 1_800_000_000_000 + 3 * 86_400_000, source: 'policy' },
        reason: {
          kind: 'ruling',
          reason: {
            text: 'no rule allows garden.water',
            credits: [],
            detail: { held: { by: 'no-rule' } },
          },
          sendID: null,
        },
      })}
    />,
    { nixie: ctx.nixie },
  );

  const explanation = rendered.getByText('No rule allows this action yet.');
  const details = rendered.getByText('Technical details').closest('details');
  const card = rendered.getByRole('region');

  expect(explanation.closest('details')).toBeNull();
  expect(details).not.toHaveAttribute('open');
  expect(details).toHaveTextContent('garden.water');
  expect(details).toHaveTextContent('garden.bed bed-1');
  expect(details).toHaveTextContent('garden.patch patch-2');
  expect(details).toHaveTextContent('action-1');
  expect(card.querySelectorAll('time')).toHaveLength(2);
  expect(card.querySelector('time')?.parentElement).not.toBe(explanation.parentElement);

  await user.click(rendered.getByText('Technical details'));

  expect(details).toHaveAttribute('open');
  expect(rendered.getByRole('button', { name: 'Water' })).toBeEnabled();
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

  expect(rendered.getByRole('region')).toHaveTextContent(/Always asks.*Expires in 3 daysJan 18/u);
});

test('it lists each step from the starting message to the plan that asked, by name', async () => {
  const ctx = setupTest();

  const rendered = render(
    <QuestionCard
      areNamesSettled={false}
      onSettled={() => {}}
      outcome={null}
      question={buildMockQuestion({
        cause: [
          { type: 'garden.message', id: 'message-1' },
          { type: 'garden.plan', id: 'plan-1' },
        ],
      })}
    />,
    {
      nixie: ctx.nixie,
      modules: [
        {
          name: 'garden',
          subjects: {
            types: ['garden.message', 'garden.plan'],
            name: (subject) =>
              Promise.resolve(`the ${subject.type.replace('garden.', '')} ${subject.id}`),
          },
        },
      ],
    },
  );

  await rendered.findByText('the plan plan-1');

  const steps = rendered.getAllByRole('listitem', { hidden: true }).map((step) => step.textContent);

  expect(steps).toStrictEqual([
    'the message message-1garden.message message-1',
    'the plan plan-1garden.plan plan-1',
  ]);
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

  expect(rendered.queryByText('Source records')).toBeNull();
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

test('it keeps the question description and hides the failed send reason after action erasure', async () => {
  const ctx = setupTest();

  ctx.updateValue('kernel.result', {
    result: { kind: 'failed', actionID: 'action-1', reason: 'the record was forgotten' },
    input: { kind: 'forgotten' },
  });

  const rendered = render(
    <QuestionCard
      areNamesSettled
      onSettled={() => {}}
      outcome={{
        kind: 'answered',
        choice: 'approve',
        answer: {
          kind: 'answered',
          result: {
            kind: 'sent',
            actionID: 'action-1',
            outcome: { kind: 'failed', reason: 'The shop is closed' },
          },
        },
      }}
      question={buildMockQuestion({
        description: {
          kind: 'drawn',
          value: {
            sentence: 'Send the seed order to Ola',
            approveLabel: 'Order the beans',
            fields: [{ label: 'Order', value: 'two bags of beans' }],
          },
          version: 'version-1',
        },
      })}
    />,
    { nixie: ctx.nixie },
  );

  await waitFor(() => {
    expect(rendered.getByRole('status')).toHaveTextContent(
      'Approved, but sending it failed: no reason given.',
    );
  });

  expect(rendered.getByText('Send the seed order to Ola')).toBeVisible();
  expect(rendered.getByText('two bags of beans')).toBeVisible();
  expect(rendered.container).not.toHaveTextContent('The shop is closed');
});

test('it keeps and sends the structured value you typed when a later read of the action fails', async () => {
  const ctx = setupTest();

  ctx.updateValue('kernel.result', {
    result: null,
    input: { kind: 'present', value: { beds: ['north'] } },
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
            sentence: 'Water the beds',
            fields: [
              {
                label: 'Beds',
                value: 'north',
                edit: { path: ['beds'], kind: 'schema', schema: { type: 'array' } },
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

  const box = await rendered.findByLabelText('Beds, as JSON');

  await ctx.user.clear(box);

  // a bracket typed twice stands for one
  await ctx.user.type(box, '[["south"]');

  ctx.updateResult('kernel.result', { kind: 'unreachable', operation: 'kernel.result' });
  globalThis.dispatchEvent(new Event('visibilitychange'));

  await rendered.findByText('This did not load.', { exact: false });

  const shown = rendered.queryByDisplayValue('["south"]');

  await ctx.user.click(rendered.getByRole('button', { name: 'Water' }));

  expect({ shown, answers: ctx.readAnswers() }).toStrictEqual({
    shown: box,
    answers: [
      {
        questionID: 'question-1',
        choice: 'approve',
        seenDescriptionVersion: 'version-1',
        edits: [{ path: ['beds'], value: ['south'] }],
      },
    ],
  });
});

test('it still shows the time that it sends when a later read of the action fails', async () => {
  const ctx = setupTest();
  const rendered = ctx.startTimeCard(Date.parse('2031-05-09T00:00:00Z'), 'Asia/Tokyo');

  await ctx.user.click(rendered.getByRole('button', { name: 'Edit' }));

  const picker = await rendered.findByLabelText('When, on the clock of Asia/Tokyo');

  fireEvent.change(picker, { target: { value: '2031-05-10T18:30' } });
  ctx.updateResult('kernel.result', { kind: 'unreachable', operation: 'kernel.result' });
  globalThis.dispatchEvent(new Event('visibilitychange'));

  await rendered.findByText('The time did not load.', { exact: false });

  expect(rendered.queryByDisplayValue('2031-05-10T18:30')).toBe(picker);
});
