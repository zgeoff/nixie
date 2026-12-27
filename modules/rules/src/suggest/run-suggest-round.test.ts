import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import type { RulesOptions } from '../create-rules.ts';
import { startDeskHost } from '../test-utils/start-desk-host.ts';
import type { RuleBody } from '../types.ts';

async function setupTest(options: Partial<RulesOptions> = {}) {
  const desk = await startDeskHost({
    suggest: { approvals: 3, windowDays: 30, quietDays: 30 },
    ...options,
  });

  const readSuggested = async () => {
    const cards = await desk.runSuggestRound();

    return cards.map((card) => {
      invariant(card.description.kind === 'drawn', 'the card was drawn');

      return card.description.value.fields.flatMap((field) =>
        'value' in field ? [`${field.label}: ${field.value}`] : [],
      );
    });
  };

  return {
    desk,
    readSuggested,
    answerIfGiven: async (questionID: string, choice: 'none' | 'approve' | 'reject') => {
      if (choice !== 'none') {
        await desk.answerCard(questionID, { choice });
      }
    },
    readEnds: () =>
      desk.testHost.read(desk.rules.feature, async (tx) => {
        const rows = await tx.db.selectFrom('rules_suggestions').selectAll().execute();

        return rows.map((row) => row.ended);
      }),
    readRuleBodies: async () => {
      const listed = await desk.you.act('rules.list', {});

      invariant(listed.kind === 'done', 'you can list the rules');

      return listed.value.map((rule) => rule.body);
    },
    retireRules: async () => {
      const listed = await desk.you.act('rules.list', {});

      invariant(listed.kind === 'done', 'you can list the rules');

      for (const rule of listed.value) {
        await desk.you.act('rules.change', {
          kind: 'retire',
          rule: rule.rule,
          base: rule.version,
        });
      }
    },
    approvePrint: async (pages: number) => {
      const asked = await desk.assistant.act('desk.print', { printer: 'hall', pages });

      await desk.answer(asked, 'approve');
    },

    approveRunIn: async (folder: string) => {
      const asked = await desk.assistant.act('desk.run', { command: 'git status', folder });

      await desk.answer(asked, 'approve');
    },

    // Kills nixie between the suggestion's own record and its card.
    crashAsItAsks: async () => {
      const crashed = Promise.withResolvers<Promise<void>>();

      desk.onJudged((operation) => {
        if (operation === 'rules.suggest') {
          desk.onJudged(() => {});
          crashed.resolve(desk.crash());
        }
      });

      void desk.testHost.runWorker('rules.suggest-round');

      await crashed.promise;
    },
    approveRuns: async () => {
      const first = await desk.answerRun('git status');

      await desk.answerRun('git status --short');
      await desk.answerRun('git status docs');

      return first;
    },
    passDays: (days: number) => {
      desk.clock.advance(days * 24 * 60 * 60 * 1000);
    },
    forget: async (type: string, id: string) => {
      const forgotten = await desk.you.act('kernel.forget', { subject: { type, id } });

      invariant(forgotten.kind === 'done', `the forget ended ${forgotten.kind}`);
    },
  };
}

test('it suggests a rule for the first words of a command after three approvals of it', async () => {
  const ctx = await setupTest();

  await ctx.approveRuns();

  const suggested = await ctx.readSuggested();

  expect(suggested).toStrictEqual([
    [
      'Rule: Allow desk.run when the actor is "the assistant" and command starts with "git status". The command can contact any site and reach anyone.',
      'With any: folder',
      'Covers: 3 approvals: 3 March',
    ],
  ]);
});

test('it names what a yes to a suggestion does on its button', async () => {
  const ctx = await setupTest();

  await ctx.approveRuns();

  const [card] = await ctx.desk.runSuggestRound();

  invariant(card?.description.kind === 'drawn', 'the suggestion is drawn');

  expect(card.description.value.approveLabel).toBe('Allow this rule');
});

test('it lets the command run, and no other command, once you approve the suggestion', async () => {
  const ctx = await setupTest();

  await ctx.approveRuns();

  const [card] = await ctx.desk.runSuggestRound();

  invariant(card !== undefined, 'a rule was suggested');

  await ctx.desk.answerCard(card.id, { choice: 'approve' });

  const covered = await ctx.desk.assistant.act('desk.run', { command: 'git status --long' });
  const other = await ctx.desk.assistant.act('desk.run', { command: 'git push' });
  const chained = await ctx.desk.assistant.act('desk.run', { command: 'git status; git push' });
  const ends = await ctx.readEnds();

  expect([covered.kind, other.kind, chained.kind, ends]).toStrictEqual([
    'done',
    'asked',
    'asked',
    ['approved'],
  ]);
});

test('it gives the note that you type on the card of a suggestion as yours', async () => {
  const ctx = await setupTest();

  await ctx.approveRuns();

  const [card] = await ctx.desk.runSuggestRound();

  invariant(card !== undefined, 'a rule was suggested');

  const body: RuleBody = {
    name: 'git by day',
    ruling: 'allow',
    effects: ['desk.run'],
    condition: 'now.getHours("UTC") > 6',
    note: 'by day',
  };

  await ctx.desk.answerCard(card.id, {
    choice: 'approve',
    edits: [{ path: ['body'], value: body }],
  });

  const listed = await ctx.desk.you.act('rules.list', {});

  expect(listed).toMatchObject({
    kind: 'done',
    value: [{ words: { condition: { note: 'by day', noteBy: 'you' } } }],
  });
});

test('it suggests a rule for one account and no other after three approvals from it', async () => {
  const ctx = await setupTest();
  const account = await ctx.desk.addAccount();
  const second = await ctx.desk.addAccount();

  await ctx.desk.answerMail(account, 'kim@mail.example');
  await ctx.desk.answerMail(account, 'kim@mail.example');
  await ctx.desk.answerMail(account, 'kim@mail.example');

  const [card] = await ctx.desk.runSuggestRound();

  invariant(card !== undefined, 'a rule was suggested');

  await ctx.desk.answerCard(card.id, { choice: 'approve' });

  const same = await ctx.desk.assistant.act('desk.mail', { from: account, to: 'kim@mail.example' });
  const other = await ctx.desk.assistant.act('desk.mail', { from: second, to: 'kim@mail.example' });

  expect([same.kind, other.kind]).toStrictEqual(['sending', 'asked']);
});

test.each([
  ['waits', 'none'],
  ['was approved', 'approve'],
  ['was rejected', 'reject'],
] as const)(
  'it keeps the words of a suggestion that %s once you forget an approval it counts',
  async (_title, choice) => {
    const ctx = await setupTest();
    const first = await ctx.approveRuns();

    invariant(first.kind === 'asked', 'the run asked');

    const [card] = await ctx.desk.runSuggestRound();

    invariant(card !== undefined, 'a rule was suggested');

    await ctx.answerIfGiven(card.id, choice);
    await ctx.forget('kernel.action', first.actionID);

    const made = await ctx.desk.testHost.readKindPayloads('rules.suggestion-made');
    const asked = await ctx.desk.testHost.readActionPayloads(card.actionID);

    expect([...made.map((one) => one.kind), asked.started.kind]).toStrictEqual([
      'present',
      'present',
    ]);
  },
);

test('it withdraws the card of a suggestion whose approval you forget, and suggests nothing more', async () => {
  const ctx = await setupTest();
  const first = await ctx.approveRuns();

  invariant(first.kind === 'asked', 'the run asked');

  await ctx.desk.runSuggestRound();
  await ctx.forget('kernel.action', first.actionID);

  const waiting = await ctx.desk.runSuggestRound();
  const ends = await ctx.readEnds();

  expect({ waiting, ends }).toStrictEqual({ waiting: [expect.anything()], ends: [null] });
});

test('it shows an argument that differs as any, and holds the rule to the others and the highest price', async () => {
  const ctx = await setupTest();

  await ctx.approvePrint(20);
  await ctx.approvePrint(5);
  await ctx.approvePrint(12);

  const suggested = await ctx.readSuggested();

  expect(suggested).toStrictEqual([
    [
      'Rule: Allow desk.print when it reaches no place outside nixie, it costs at most $2, the actor is "the assistant", printer is hall and paper is left out.',
      'With any: pages',
      'Covers: 3 approvals: 3 March',
    ],
  ]);
});

test.each([
  ['two approvals', ['git status', 'git status']],
  ['three approvals of different commands', ['git status', 'git log', 'git diff']],
])('it suggests nothing after %s', async (_title, commands) => {
  const ctx = await setupTest();

  for (const command of commands) {
    await ctx.desk.answerRun(command);
  }

  const suggested = await ctx.readSuggested();

  expect(suggested).toStrictEqual([]);
});

test('it suggests nothing while a rejection of the same command is in the window, and does for another', async () => {
  const ctx = await setupTest();

  await ctx.approveRuns();
  await ctx.desk.answerRun('git status --long', 'reject');

  const suggested = await ctx.readSuggested();

  ctx.passDays(31);

  await ctx.approveRuns();

  const later = await ctx.readSuggested();

  expect([suggested.length, later.length]).toStrictEqual([0, 1]);
});

test('it still suggests a rule for a command when you reject another command', async () => {
  const ctx = await setupTest();

  await ctx.desk.answerRun('git push', 'reject');
  await ctx.approveRuns();

  const suggested = await ctx.readSuggested();

  expect(suggested).toHaveLength(1);
});

test('it withdraws the open suggestion in the commit of a rejection of such a command', async () => {
  const ctx = await setupTest();

  await ctx.approveRuns();
  await ctx.desk.runSuggestRound();
  await ctx.desk.answerRun('git status --long', 'reject');

  const cards = await ctx.desk.readCards();
  const ends = await ctx.readEnds();

  expect({ cards, ends }).toStrictEqual({ cards: [], ends: ['withdrawn'] });
});

test('it keeps one suggestion open, however many more approvals come', async () => {
  const ctx = await setupTest();

  await ctx.approveRuns();
  await ctx.desk.runSuggestRound();
  await ctx.approveRuns();

  const suggested = await ctx.readSuggested();

  expect(suggested).toHaveLength(1);
});

test('it stays quiet for the days set after you reject a suggestion', async () => {
  const ctx = await setupTest({ suggest: { approvals: 3, windowDays: 30, quietDays: 10 } });

  await ctx.approveRuns();

  const [card] = await ctx.desk.runSuggestRound();

  invariant(card !== undefined, 'a rule was suggested');

  await ctx.desk.answerCard(card.id, { choice: 'reject' });

  ctx.passDays(10);

  const during = await ctx.readSuggested();

  ctx.passDays(1);

  const after = await ctx.readSuggested();
  const ends = await ctx.readEnds();

  expect([during.length, after.length, ends]).toStrictEqual([0, 1, ['rejected', null]]);
});

test('it stays quiet for the days set from the time a suggestion lapsed, not from the round that saw it', async () => {
  const ctx = await setupTest({ suggest: { approvals: 3, windowDays: 30, quietDays: 10 } });

  await ctx.approveRuns();
  await ctx.desk.runSuggestRound();

  // The card waits for 3 days.
  ctx.passDays(8);

  await ctx.desk.testHost.runWorker('kernel.due');

  const during = await ctx.readSuggested();

  ctx.passDays(6);

  const after = await ctx.readSuggested();

  expect([during.length, after.length]).toStrictEqual([0, 1]);
});

test('it withdraws a suggestion that a rule now covers, and suggests it again once that rule is gone', async () => {
  const ctx = await setupTest();

  await ctx.approveRuns();
  await ctx.desk.runSuggestRound();

  const written = await ctx.desk.writeRule({
    name: 'runs',
    ruling: 'allow',
    effects: ['desk.run'],
  });

  invariant(written.kind === 'done', 'the rule was written');

  const covered = await ctx.readSuggested();

  await ctx.desk.you.act('rules.change', { kind: 'retire', rule: written.value.rule, base: 1 });

  const again = await ctx.readSuggested();

  expect([covered.length, again.length]).toStrictEqual([0, 1]);
});

test('it suggests a rule you approved and then retired only after three more approvals', async () => {
  const ctx = await setupTest();

  await ctx.approveRuns();

  const [card] = await ctx.desk.runSuggestRound();

  invariant(card !== undefined, 'a rule was suggested');

  await ctx.desk.answerCard(card.id, { choice: 'approve' });

  const listed = await ctx.desk.you.act('rules.list', {});

  invariant(listed.kind === 'done' && listed.value[0] !== undefined, 'the rule is in force');

  await ctx.desk.you.act('rules.change', { kind: 'retire', rule: listed.value[0].rule, base: 1 });

  const atOnce = await ctx.readSuggested();

  ctx.passDays(1);

  await ctx.approveRuns();

  const later = await ctx.readSuggested();

  expect([atOnce.length, later.length]).toStrictEqual([0, 1]);
});

test('it writes the rule as you changed it on the card', async () => {
  const ctx = await setupTest();

  await ctx.approveRuns();

  const [card] = await ctx.desk.runSuggestRound();

  invariant(card !== undefined, 'a rule was suggested');

  const body: RuleBody = {
    name: 'status only',
    ruling: 'allow',
    effects: ['desk.run'],
    checks: [{ arg: 'command', op: 'eq', value: 'git status' }],
  };

  await ctx.desk.answerCard(card.id, {
    choice: 'approve',
    edits: [{ path: ['body'], value: body }],
  });

  const bodies = await ctx.readRuleBodies();
  const ends = await ctx.readEnds();

  expect({ bodies, ends }).toStrictEqual({ bodies: [body], ends: ['approved'] });
});

test('it refuses a changed rule whose condition fails its check, and leaves the card open', async () => {
  const ctx = await setupTest();

  await ctx.approveRuns();

  const [card] = await ctx.desk.runSuggestRound();

  invariant(card !== undefined, 'a rule was suggested');

  await ctx.desk.answerCard(card.id, {
    choice: 'approve',
    edits: [
      {
        path: ['body'],
        value: { name: 'runs', ruling: 'allow', effects: ['desk.run'], condition: 'nonsense(' },
      },
    ],
  });

  const bodies = await ctx.readRuleBodies();
  const cards = await ctx.desk.readCards();

  expect([bodies.length, cards.length]).toStrictEqual([0, 1]);
});

test('it asks once for a suggestion that a crash left with no card', async () => {
  const ctx = await setupTest();

  await ctx.approveRuns();
  await ctx.crashAsItAsks();

  const suggested = await ctx.readSuggested();
  const again = await ctx.readSuggested();

  expect([suggested.length, again.length]).toStrictEqual([1, 1]);
});

test('it asks for no suggestion that a crash left with no card once you forget an approval it counts', async () => {
  const ctx = await setupTest();
  const first = await ctx.approveRuns();

  invariant(first.kind === 'asked', 'the run asked');

  await ctx.crashAsItAsks();
  await ctx.forget('kernel.action', first.actionID);

  const suggested = await ctx.readSuggested();
  const ends = await ctx.readEnds();

  expect({ suggested, ends }).toStrictEqual({ suggested: [expect.anything()], ends: [null] });
});

test('it keeps answers in a pause, and suggests nothing until nixie resumes', async () => {
  const ctx = await setupTest();

  await ctx.desk.answerRun('git status');
  await ctx.desk.answerRun('git status');

  const asked = await ctx.desk.assistant.act('desk.run', { command: 'git status' });

  await ctx.desk.you.act('kernel.pause', {});
  await ctx.desk.answer(asked, 'approve');

  const paused = await ctx.readSuggested();

  await ctx.desk.you.act('kernel.resume', {});
  await ctx.desk.testHost.runWorker('kernel.due');

  const resumed = await ctx.readSuggested();

  expect([paused.length, resumed.length]).toStrictEqual([0, 1]);
});

test.each([
  ['reject', 'rejected'],
  ['approve', 'approved'],
] as const)(
  'it still knows which approvals a suggestion counted once you %s it and forget one of them',
  async (choice, end) => {
    const ctx = await setupTest();
    const first = await ctx.approveRuns();

    invariant(first.kind === 'asked', 'the run asked');

    const [card] = await ctx.desk.runSuggestRound();

    invariant(card !== undefined, 'a rule was suggested');

    await ctx.desk.answerCard(card.id, { choice });
    await ctx.retireRules();
    await ctx.forget('kernel.action', first.actionID);

    ctx.desk.clock.advance(1);

    await ctx.desk.answerRun('git status src');

    const suggested = await ctx.readSuggested();
    const ends = await ctx.readEnds();

    expect({ suggested, ends }).toStrictEqual({ suggested: [], ends: [end] });
  },
);

test('it asks for no suggestion that a crash left with no card once an approval it counts is too old', async () => {
  const ctx = await setupTest();

  await ctx.approveRuns();
  await ctx.crashAsItAsks();

  ctx.passDays(31);

  await ctx.desk.testHost.runWorker('rules.drop-old-answers');

  const suggested = await ctx.readSuggested();
  const ends = await ctx.readEnds();

  expect({ suggested, ends }).toStrictEqual({ suggested: [], ends: ['withdrawn'] });
});

test('it withdraws a suggestion once a rule covers each approval it counts, whatever you approved later', async () => {
  const ctx = await setupTest();

  await ctx.approvePrint(2);
  await ctx.approvePrint(2);
  await ctx.approvePrint(2);
  await ctx.desk.runSuggestRound();
  await ctx.approvePrint(3);

  await ctx.desk.writeRule({
    name: 'two pages',
    ruling: 'allow',
    effects: ['desk.print'],
    checks: [{ arg: 'pages', op: 'eq', value: 2 }],
  });

  await ctx.desk.runSuggestRound();

  const ends = await ctx.readEnds();

  expect(ends).toContain('withdrawn');
});

test('it suggests a rule for a command while another action reaches a place no rule can name', async () => {
  const ctx = await setupTest();
  const account = await ctx.desk.addAccount();

  await ctx.desk.answerMail(account, '');
  await ctx.desk.answerMail(account, '');
  await ctx.desk.answerMail(account, '');
  await ctx.approveRuns();

  const suggested = await ctx.readSuggested();

  expect(suggested).toHaveLength(1);
});

test('it names each argument that a suggested rule leaves open, also one no approval gave', async () => {
  const ctx = await setupTest();
  const account = await ctx.desk.addAccount();

  await ctx.desk.answerMail(account, 'kim@mail.example');
  await ctx.desk.answerMail(account, 'kim@mail.example');
  await ctx.desk.answerMail(account, 'kim@mail.example');

  const [suggested] = await ctx.readSuggested();

  expect(suggested).toContain('With any: from, provider, body, line');
});

test('it keeps a suggestion open when a rule covers only one exact command of those it counts', async () => {
  const ctx = await setupTest();

  await ctx.approveRuns();
  await ctx.desk.runSuggestRound();

  await ctx.desk.writeRule({
    name: 'plain status',
    ruling: 'allow',
    effects: ['desk.run'],
    checks: [{ arg: 'command', op: 'eq', value: 'git status' }],
  });

  await ctx.desk.runSuggestRound();

  const ends = await ctx.readEnds();

  expect(ends).toStrictEqual([null]);
});

test('it suggests a rule past an ask rule whose condition let each approval by', async () => {
  const ctx = await setupTest();

  await ctx.desk.writeRule({
    name: 'system folder',
    ruling: 'ask',
    effects: ['desk.run'],
    condition: 'args.folder == "/etc"',
    note: 'Ask in the system folder.',
  });

  await ctx.approveRunIn('/srv/garden');
  await ctx.approveRunIn('/srv/garden');
  await ctx.approveRunIn('/srv/garden');

  // Each is kept only because no rule decided it.
  const kept = await ctx.desk.testHost.readKindPayloads('rules.answer-kept');
  const suggested = await ctx.readSuggested();

  expect([kept.length, suggested.length]).toStrictEqual([3, 1]);
});

test.each<[string, Pick<RuleBody, 'ruling' | 'checks' | 'except' | 'condition'>]>([
  ['a deny whose condition reads it', { ruling: 'deny', condition: 'args.folder == "/etc"' }],
  ['an ask when it is left out', { ruling: 'ask', condition: '!has(args.folder)' }],
  ['an ask when no such name is given', { ruling: 'ask', condition: '!("folder" in args)' }],
  [
    'an ask anywhere but in one folder',
    { ruling: 'ask', condition: '!(has(args.folder) && args.folder == "/srv/garden")' },
  ],
  ['an ask with a check on it', { ruling: 'ask', checks: [{ arg: 'folder', op: 'left-out' }] }],
  ['an allow with a check on it', { ruling: 'allow', checks: [{ arg: 'folder', op: 'left-out' }] }],
  [
    'an ask with a block for it',
    { ruling: 'ask', except: [{ checks: [{ arg: 'folder', op: 'eq', value: '/srv/garden' }] }] },
  ],
])(
  'it suggests a rule when a kept answer lacks the argument that decides %s',
  async (_title, rule) => {
    const ctx = await setupTest();

    await ctx.desk.writeRule({
      name: 'folders',
      effects: ['desk.run'],
      note: 'Turns on the folder.',
      ...rule,
    });

    await ctx.approveRunIn('/srv/garden');
    await ctx.approveRunIn('/srv/garden');
    await ctx.approveRunIn('/srv/garden');

    const kept = await ctx.desk.testHost.readKindPayloads('rules.answer-kept');
    const suggested = await ctx.readSuggested();

    expect([kept.length, suggested.length]).toStrictEqual([3, 1]);
  },
);

test('it suggests nothing when an ask rule decides the command whatever the folder is', async () => {
  const ctx = await setupTest();

  await ctx.approveRunIn('/srv/garden');
  await ctx.approveRunIn('/srv/garden');
  await ctx.approveRunIn('/srv/garden');

  await ctx.desk.writeRule({
    name: 'git',
    ruling: 'ask',
    effects: ['desk.run'],
    condition: 'args.folder == "/etc" || args.command.startsWith("git ")',
    note: 'Ask before git.',
  });

  const suggested = await ctx.readSuggested();

  expect(suggested).toStrictEqual([]);
});

test('it suggests nothing when the condition of an ask rule reads an argument that each action left out', async () => {
  const ctx = await setupTest();

  await ctx.approvePrint(2);
  await ctx.approvePrint(2);
  await ctx.approvePrint(2);

  await ctx.desk.writeRule({
    name: 'large paper',
    ruling: 'ask',
    effects: ['desk.print'],
    condition: 'args.paper == "A3"',
    note: 'Ask for large paper.',
  });

  const suggested = await ctx.readSuggested();

  expect(suggested).toStrictEqual([]);
});

test('it still asks by a rule whose condition fails on the action itself, and keeps no answer', async () => {
  const ctx = await setupTest();

  await ctx.desk.writeRule({
    name: 'system folder',
    ruling: 'ask',
    effects: ['desk.run'],
    condition: 'args.folder == "/etc"',
    note: 'Ask in the system folder.',
  });

  await ctx.approveRuns();

  const kept = await ctx.desk.testHost.readKindPayloads('rules.answer-kept');
  const suggested = await ctx.readSuggested();

  expect([kept.length, suggested.length]).toStrictEqual([0, 0]);
});
