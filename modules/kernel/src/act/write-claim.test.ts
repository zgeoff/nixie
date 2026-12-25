import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { done } from '../authoring/done.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';
import { waitForQuiet } from '../test-utils/wait-for-quiet.ts';
import type { Edit, Ruling } from '../types.ts';
import { waitForAbort } from './test-utils/wait-for-abort.ts';

type Prepare = (signal: AbortSignal) => Promise<void>;

async function setupTest() {
  const begun = Promise.withResolvers<undefined>();

  const outside: { prepare: Prepare; prepares: number } = {
    prepare: () => Promise.resolve(),
    prepares: 0,
  };

  // What the tide rule says of each new dredge, survey or tow, then of each check of its answer in
  // turn. It allows any other answer, and each attempt.
  const rule: {
    says: Ruling['kind'];
    answers: ('allow' | 'deny')[];
    canRetry: boolean;
    onAsked: () => void;
    onAnswerAsked: () => void;
  } = {
    says: 'allow',
    answers: [],
    canRetry: false,
    onAsked: () => {},
    onAnswerAsked: () => {},
  };

  const beginPrepare = (signal: AbortSignal): Promise<void> => {
    outside.prepares += 1;

    begun.resolve(undefined);

    return outside.prepare(signal);
  };

  // Each call defines the feature again, as a new process does.
  const buildHarbour = () => {
    const kit = defineFeature<object>()({
      name: 'harbour',
      subjects: { pier: { shortIDPrefix: 'pir', forget: 'plain' } },
      migrations: [],
    });

    const build = kit.operation({
      description: 'Builds a pier.',
      input: z.object({ site: z.string() }),
      output: z.object({ pierID: z.string(), eventID: z.string() }),
      impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
      describe: () => ({ sentence: 'Build a pier.', fields: [] }),
      apply: async (tx, input) => {
        const subject = tx.newSubject('harbour.pier');

        const built = await tx.append({
          kind: 'harbour.built',
          subject,
          copies: [],
          payload: { site: input.site },
        });

        return done({ pierID: subject.id, eventID: built.eventID });
      },
    });

    // Contacts the site of the pier, so the ruling copies the pier's words.
    const dredge = kit.operation({
      description: 'Dredges beside a pier.',
      input: z.object({ eventID: z.string(), depth: z.string() }),
      output: z.null(),
      impact: async (input, tx) => {
        const read = await tx.readPayload(input.eventID);

        return {
          changesData: true,
          undoable: true,
          destinations: [],
          widensAccess: false,
          contacts: read.kind === 'present' ? [z.string().parse(read.payload['site'])] : [],
        };
      },
      describe: (input) => ({
        sentence: 'Dredge the harbour.',
        fields: [
          { label: 'Depth', value: input.depth, edit: { path: ['depth'], kind: 'text' as const } },
          {
            label: 'Pier',
            value: input.eventID,
            edit: { path: ['eventID'], kind: 'text' as const },
          },
        ],
      }),
      prepare: (_input, context) => beginPrepare(context.signal),
      apply: () => Promise.resolve(done(null)),
    });

    // Contacts the site of the pier and the buoy its input names, with no prepare.
    const survey = kit.operation({
      description: 'Surveys the water between a pier and a buoy.',
      input: z.object({ eventID: z.string(), buoy: z.string() }),
      output: z.null(),
      impact: async (input, tx) => {
        const read = await tx.readPayload(input.eventID);

        return {
          changesData: true,
          undoable: true,
          destinations: [],
          widensAccess: false,
          contacts: [
            input.buoy,
            ...(read.kind === 'present' ? [z.string().parse(read.payload['site'])] : []),
          ],
        };
      },
      describe: (input) => ({
        sentence: 'Survey the harbour.',
        fields: [
          {
            label: 'Pier',
            value: input.eventID,
            edit: { path: ['eventID'], kind: 'text' as const },
          },
        ],
      }),
      apply: () => Promise.resolve(done(null)),
    });

    const tow = kit.operation({
      description: 'Asks a tug to tow a boat.',
      input: z.object({}),
      output: z.null(),
      impact: () => ({
        changesData: true,
        undoable: false,
        destinations: [{ kind: 'service', id: 'tug' }],
        widensAccess: false,
        uses: [],
        price: 0,
      }),
      describe: () => ({ sentence: 'Tow a boat.', fields: [] }),
      prepare: (_input, context) => beginPrepare(context.signal),
      apply: (tx) => tx.send({}),
      send: {
        intent: z.object({}),
        retry: { kind: 'never' },
        waitMs: 0,
        attempt: () => Promise.resolve(null),
        record: () => Promise.resolve(),
      },
    });

    return kit.feature({
      operations: {
        'harbour.build': build,
        'harbour.dredge': dredge,
        'harbour.survey': survey,
        'harbour.tow': tow,
      },

      // A feature may append only a kind that something reads.
      inMemory: [
        {
          name: 'harbour.piers',
          kinds: ['harbour.built'],
          apply: () => {},
          forget: () => {},
          clear: () => {},
        },
      ],
    });
  };

  const harbour = buildHarbour();

  const testHost = await startTestHost({
    features: [harbour],
    policy: (_wired, input) => {
      const isWork = ['harbour.dredge', 'harbour.survey', 'harbour.tow'].includes(input.operation);

      if (isWork) {
        rule.onAsked();
      }

      if (input.operation === 'kernel.answer') {
        rule.onAnswerAsked();
      }

      const answered = input.check.kind === 'answer' ? (rule.answers.shift() ?? 'allow') : 'allow';
      const kind = isWork && input.check.kind === 'new' ? rule.says : answered;

      return Promise.resolve({
        kind,
        reason: {
          text: 'the tide rule',
          credits: [{ item: { type: 'harbour.pier', id: 'tide-rule' }, version: 1 }],
        },
        ...(kind === 'deny' && rule.canRetry ? { canRetry: true } : {}),
      });
    },
  });

  const you = testHost.capability();

  type Host = Pick<typeof testHost, 'readOpenedLog' | 'capability'>;

  return {
    ...testHost,
    outside,
    rule,
    you,
    begun: begun.promise,
    crash: () => testHost.crash([buildHarbour()]),

    // Forgets the pier in a write that begins once the rules are next asked, so it commits before the
    // write that records their ruling.
    forgetOnceAsked: async (id: string) => {
      const asked = Promise.withResolvers<undefined>();

      rule.onAsked = () => {
        rule.onAsked = () => {};

        asked.resolve(undefined);
      };

      await asked.promise;

      return testHost.write(harbour, (tx) => tx.forget({ type: 'harbour.pier', id }));
    },

    stopWork: (id: string) =>
      testHost.write(harbour, (tx) => tx.stopCause({ type: 'harbour.pier', id })),
    writePier: async (site: string) => {
      const built = await you.act('harbour.build', { site });

      invariant(built.kind === 'done', built.kind);

      return {
        eventID: built.value.eventID,
        subject: { type: 'harbour.pier', id: built.value.pierID },
      };
    },
    approve: async (edits: readonly Edit[] = []) => {
      const listed = await you.act('kernel.questions', { state: 'open' });

      invariant(listed.kind === 'done', listed.kind);

      const [card] = listed.value;

      invariant(card?.description.kind === 'drawn', 'one card is open and drawn');

      return you.act('kernel.answer', {
        questionID: card.id,
        choice: 'approve',
        seenDescriptionVersion: card.description.version,
        edits,
      });
    },

    // The start, the rulings and the ends of the one action of the operation, in the log's order,
    // and the rules that its row on the activity page names.
    readRecord: async (operation: string, host: Host = testHost) => {
      const opened = await host.readOpenedLog();

      const started = opened.find(
        (event) =>
          event.envelope.kind === 'kernel.action-started' &&
          event.envelope.clear['operation'] === operation,
      );

      invariant(started !== undefined, 'the operation ran');

      const id = started.envelope.subject.id;

      const activity = await host.capability().act('kernel.activity', {});

      invariant(activity.kind === 'done', activity.kind);

      const row = activity.value.records.find((record) => record.id === id);

      return {
        log: opened
          .filter((event) => event.envelope.subject.id === id)
          .map((event) => event.envelope)
          .filter((event) => /-(?:started|ruled|edited|settled)$/u.test(event.kind))
          .map((event) =>
            [
              event.kind.replace('kernel.action-', ''),
              ...['position', 'check', 'phase', 'ruling', 'state'].flatMap((key) => {
                const value = event.clear[key];

                return typeof value === 'string' || typeof value === 'number'
                  ? [String(value)]
                  : [];
              }),
            ].join(' '),
          ),
        row: row?.rulings.map(
          (entry) => `${entry.check} ${entry.ruling.kind}: ${entry.ruling.reason.text}`,
        ),
      };
    },
    readRulingTexts: async () => {
      const opened = await testHost.readOpenedLog();

      return opened
        .filter((event) => event.envelope.kind === 'kernel.action-ruled')
        .flatMap((event) => event.texts)
        .join('\n');
    },
  };
}

test('it keeps the rule that allowed an action under a key when a crash cuts its prepare', async () => {
  const ctx = await setupTest();
  const pier = await ctx.writePier('https://tide.example');

  ctx.outside.prepare = () => new Promise(() => {});

  void ctx.you.act(
    'harbour.dredge',
    { eventID: pier.eventID, depth: '4 m' },
    { once: 'thread-1/call-1' },
  );

  await ctx.begun;

  const restarted = await ctx.crash();
  const record = await ctx.readRecord('harbour.dredge', restarted);

  expect(record).toStrictEqual({
    log: ['started', 'ruled 0 new before-prepare allow', 'settled failed'],
    row: ['new allow: the tide rule'],
  });
});

test.each([
  ['under a key', { once: 'thread-1/call-1' }],
  ['with no key', {}],
] as const)(
  'it keeps the rule that allowed an action %s when a stop of its work cuts its prepare',
  async (_case, options) => {
    const ctx = await setupTest();
    const pier = await ctx.writePier('https://tide.example');

    ctx.outside.prepare = waitForAbort;

    const dredging = ctx
      .capability(undefined, { cause: [{ type: 'harbour.pier', id: 'work-1' }] })
      .act('harbour.dredge', { eventID: pier.eventID, depth: '4 m' }, options);

    await ctx.begun;

    await ctx.stopWork('work-1');

    await dredging;

    const record = await ctx.readRecord('harbour.dredge');

    expect(record).toStrictEqual({
      log: ['started', 'ruled 0 new before-prepare allow', 'settled revoked'],
      row: ['new allow: the tide rule'],
    });
  },
);

test('it keeps the rule that allowed an action under a key when its caller gives up on it', async () => {
  const ctx = await setupTest();
  const pier = await ctx.writePier('https://tide.example');

  ctx.outside.prepare = waitForAbort;

  const caller = new AbortController();

  const dredging = ctx.you.act(
    'harbour.dredge',
    { eventID: pier.eventID, depth: '4 m' },
    { once: 'thread-1/call-1', signal: caller.signal },
  );

  await ctx.begun;

  caller.abort();

  await dredging;

  const record = await ctx.readRecord('harbour.dredge');

  expect(record).toStrictEqual({
    log: ['started', 'ruled 0 new before-prepare allow', 'settled failed'],
    row: ['new allow: the tide rule'],
  });
});

test.each([
  ['under a key', { once: 'thread-1/call-1' }],
  ['with no key', {}],
] as const)('it records each ruling of an allowed action %s once', async (_case, options) => {
  const ctx = await setupTest();
  const pier = await ctx.writePier('https://tide.example');

  await ctx.you.act('harbour.dredge', { eventID: pier.eventID, depth: '4 m' }, options);

  const record = await ctx.readRecord('harbour.dredge');

  expect(record).toStrictEqual({
    log: [
      'started',
      'ruled 0 new before-prepare allow',
      'ruled 1 new commit allow',
      'settled done',
    ],
    row: ['new allow: the tide rule', 'new allow: the tide rule'],
  });
});

test('it records the ruling of an action under a key once when its prepare fails', async () => {
  const ctx = await setupTest();
  const pier = await ctx.writePier('https://tide.example');

  ctx.outside.prepare = () => Promise.reject(new Error('the dredger sank'));

  await ctx.you.act(
    'harbour.dredge',
    { eventID: pier.eventID, depth: '4 m' },
    { once: 'thread-1/call-1' },
  );

  const record = await ctx.readRecord('harbour.dredge');

  expect(record).toStrictEqual({
    log: ['started', 'ruled 0 new before-prepare allow', 'settled failed'],
    row: ['new allow: the tide rule'],
  });
});

test('it claims nothing for a denied action, which prepares nothing and records one ruling', async () => {
  const ctx = await setupTest();
  const pier = await ctx.writePier('https://tide.example');

  ctx.rule.says = 'deny';

  await ctx.you.act(
    'harbour.dredge',
    { eventID: pier.eventID, depth: '4 m' },
    { once: 'thread-1/call-1' },
  );

  const record = await ctx.readRecord('harbour.dredge');

  expect({ record, prepares: ctx.outside.prepares }).toStrictEqual({
    record: {
      log: ['started', 'ruled 0 new before-prepare deny', 'settled denied'],
      row: ['new deny: the tide rule'],
    },
    prepares: 0,
  });
});

test('it records each ruling of an action once when you edit its card and approve it', async () => {
  const ctx = await setupTest();
  const pier = await ctx.writePier('https://tide.example');

  ctx.rule.says = 'ask';

  await ctx.you.act(
    'harbour.dredge',
    { eventID: pier.eventID, depth: '4 m' },
    { once: 'thread-1/call-1' },
  );

  await ctx.approve([{ path: ['depth'], value: '6 m' }]);

  const record = await ctx.readRecord('harbour.dredge');

  expect(record).toStrictEqual({
    log: [
      'started',
      'ruled 0 new before-prepare ask',
      'settled asked',
      'edited',
      'ruled 1 answer before-prepare allow',
      'ruled 2 answer commit allow',
      'settled done',
    ],
    row: ['new ask: the tide rule', 'answer allow: the tide rule', 'answer allow: the tide rule'],
  });
});

test('it keeps the ruling on your approval when a crash cuts the prepare', async () => {
  const ctx = await setupTest();
  const pier = await ctx.writePier('https://tide.example');

  ctx.rule.says = 'ask';
  ctx.outside.prepare = () => new Promise(() => {});

  await ctx.you.act(
    'harbour.dredge',
    { eventID: pier.eventID, depth: '4 m' },
    { once: 'thread-1/call-1' },
  );

  void ctx.approve();

  await ctx.begun;

  const restarted = await ctx.crash();
  const record = await ctx.readRecord('harbour.dredge', restarted);

  expect(record).toStrictEqual({
    log: [
      'started',
      'ruled 0 new before-prepare ask',
      'settled asked',
      'ruled 1 answer before-prepare allow',
      'settled failed',
    ],
    row: ['new ask: the tide rule', 'answer allow: the tide rule'],
  });
});

test('it records each ruling of an action under a key once when its send goes out', async () => {
  const ctx = await setupTest();

  await ctx.you.act('harbour.tow', {}, { once: 'thread-1/call-1' });

  await waitForQuiet();

  const record = await ctx.readRecord('harbour.tow');

  expect(record).toStrictEqual({
    log: [
      'started',
      'ruled 0 new before-prepare allow',
      'ruled 1 new commit allow',
      'settled sending',
      'ruled 2 attempt commit allow',
      'settled sent',
    ],
    row: ['new allow: the tide rule', 'new allow: the tide rule', 'attempt allow: the tide rule'],
  });
});

test('it erases the places that the first ruling copied when a forget comes during the prepare', async () => {
  const ctx = await setupTest();
  const pier = await ctx.writePier('https://tide.example');

  ctx.outside.prepare = waitForAbort;

  const dredging = ctx
    .capability(undefined, { cause: [pier.subject] })
    .act('harbour.dredge', { eventID: pier.eventID, depth: '4 m' }, { once: 'thread-1/call-1' });

  await ctx.begun;

  const before = await ctx.readRulingTexts();

  await ctx.you.act('kernel.forget', { subject: pier.subject });

  await dredging;

  const after = await ctx.readRulingTexts();
  const record = await ctx.readRecord('harbour.dredge');

  expect({
    before: before.includes('tide.example'),
    after: after.includes('tide.example'),
    record,
  }).toStrictEqual({
    before: true,
    after: false,
    record: {
      log: ['started', 'ruled 0 new before-prepare allow', 'settled failed'],
      row: ['new allow: The reason for this ruling was forgotten.'],
    },
  });
});

test('it keeps the ruling of an action with no key, and none of its words, when a forget during its prepare erased the places it copied', async () => {
  const ctx = await setupTest();
  const pier = await ctx.writePier('https://tide.example');

  ctx.outside.prepare = waitForAbort;

  const dredging = ctx
    .capability(undefined, { cause: [pier.subject] })
    .act('harbour.dredge', { eventID: pier.eventID, depth: '4 m' });

  await ctx.begun;

  await ctx.you.act('kernel.forget', { subject: pier.subject });

  await dredging;

  const texts = await ctx.readRulingTexts();
  const record = await ctx.readRecord('harbour.dredge');

  expect({ hasSite: texts.includes('tide.example'), record }).toStrictEqual({
    hasSite: false,
    record: {
      log: ['started', 'ruled 0 new before-prepare allow', 'settled failed'],
      row: ['new allow: The reason for this ruling was forgotten.'],
    },
  });
});

test('it keeps the rule that allowed an action with no key when a forget of its work cuts its prepare', async () => {
  const ctx = await setupTest();
  const pier = await ctx.writePier('https://tide.example');
  const work = await ctx.writePier('https://quay.example');

  ctx.outside.prepare = waitForAbort;

  const dredging = ctx
    .capability(undefined, { cause: [work.subject] })
    .act('harbour.dredge', { eventID: pier.eventID, depth: '4 m' });

  await ctx.begun;

  await ctx.you.act('kernel.forget', { subject: work.subject });

  await dredging;

  const record = await ctx.readRecord('harbour.dredge');

  expect(record).toStrictEqual({
    log: ['started', 'ruled 0 new before-prepare allow', 'settled failed'],
    row: ['new allow: the tide rule'],
  });
});

test('it writes no place back that a forget erased between the ruling and the start of an action under a key', async () => {
  const ctx = await setupTest();
  const pier = await ctx.writePier('https://tide.example');

  const forgotten = ctx.forgetOnceAsked(pier.subject.id);

  ctx.outside.prepare = () => Promise.reject(new Error('the dredger sank'));

  await ctx.you.act(
    'harbour.dredge',
    { eventID: pier.eventID, depth: '4 m' },
    { once: 'thread-1/call-1' },
  );

  await forgotten;

  const texts = await ctx.readRulingTexts();
  const record = await ctx.readRecord('harbour.dredge');

  expect({ hasSite: texts.includes('tide.example'), record }).toStrictEqual({
    hasSite: false,
    record: {
      log: ['started', 'ruled 0 new before-prepare allow', 'settled failed'],
      row: ['new allow: The reason for this ruling was forgotten.'],
    },
  });
});

test('it writes no place back that a forget erased between the ruling on an edited card and its claim', async () => {
  const ctx = await setupTest();
  const pier = await ctx.writePier('https://tide.example');
  const second = await ctx.writePier('https://quay.example');

  ctx.rule.says = 'ask';
  ctx.outside.prepare = () => Promise.reject(new Error('the dredger sank'));

  await ctx.you.act('harbour.dredge', { eventID: pier.eventID, depth: '4 m' });

  const forgotten = ctx.forgetOnceAsked(second.subject.id);

  await ctx.approve([{ path: ['eventID'], value: second.eventID }]);

  await forgotten;

  const texts = await ctx.readRulingTexts();
  const record = await ctx.readRecord('harbour.dredge');

  expect({ hasSite: texts.includes('quay.example'), record }).toStrictEqual({
    hasSite: false,
    record: {
      log: [
        'started',
        'ruled 0 new before-prepare ask',
        'settled asked',
        'edited',
        'ruled 1 answer before-prepare allow',
        'settled failed',
      ],
      row: ['new ask: the tide rule', 'answer allow: The reason for this ruling was forgotten.'],
    },
  });
});

test('it writes no place back that a forget erased between a deny of an edited card and its record', async () => {
  const ctx = await setupTest();
  const pier = await ctx.writePier('https://tide.example');
  const second = await ctx.writePier('https://quay.example');

  ctx.rule.says = 'ask';
  ctx.rule.answers = ['deny'];

  await ctx.you.act('harbour.dredge', { eventID: pier.eventID, depth: '4 m' });

  const forgotten = ctx.forgetOnceAsked(second.subject.id);

  await ctx.approve([{ path: ['eventID'], value: second.eventID }]);

  await forgotten;

  const texts = await ctx.readRulingTexts();
  const record = await ctx.readRecord('harbour.dredge');

  expect({ hasSite: texts.includes('quay.example'), record }).toStrictEqual({
    hasSite: false,
    record: {
      log: [
        'started',
        'ruled 0 new before-prepare ask',
        'settled asked',
        'ruled 1 answer before-prepare deny',
      ],
      row: ['new ask: the tide rule', 'answer deny: The reason for this ruling was forgotten.'],
    },
  });
});

test('it writes no place back that a forget erased between a deny at the commit of an edited card and its record', async () => {
  const ctx = await setupTest();
  const pier = await ctx.writePier('https://tide.example');
  const second = await ctx.writePier('https://quay.example');

  ctx.rule.says = 'ask';
  ctx.rule.answers = ['allow', 'deny'];
  ctx.rule.canRetry = true;

  await ctx.you.act('harbour.survey', { eventID: pier.eventID, buoy: 'https://buoy.example' });

  const forgotten = Promise.withResolvers<unknown>();

  // The second check of the answer is the one in its commit.
  ctx.rule.onAsked = () => {
    forgotten.resolve(ctx.forgetOnceAsked(second.subject.id));
  };

  await ctx.approve([{ path: ['eventID'], value: second.eventID }]);

  await forgotten.promise;

  const texts = await ctx.readRulingTexts();
  const record = await ctx.readRecord('harbour.survey');

  expect({ hasSite: texts.includes('quay.example'), record }).toStrictEqual({
    hasSite: false,
    record: {
      log: [
        'started',
        'ruled 0 new before-prepare ask',
        'settled asked',
        'ruled 1 answer commit deny',
      ],
      row: ['new ask: the tide rule', 'answer deny: The reason for this ruling was forgotten.'],
    },
  });
});

test('it writes no place of its input back when a forget of the action comes between a deny of its approval and the record', async () => {
  const ctx = await setupTest();
  const pier = await ctx.writePier('https://tide.example');

  ctx.rule.says = 'ask';
  ctx.rule.answers = ['deny'];

  const asked = await ctx.you.act('harbour.survey', {
    eventID: pier.eventID,
    buoy: 'https://buoy.example',
  });

  invariant(asked.kind === 'asked', asked.kind);

  const answering = Promise.withResolvers<undefined>();

  ctx.rule.onAnswerAsked = () => {
    answering.resolve(undefined);
  };

  const approving = ctx.approve();

  await answering.promise;

  // The store takes one transaction at a time, in turn, so the forget begun here commits after the
  // answer read the input and before it records the deny. The withdrawal below shows that it did.
  await ctx.you.act('kernel.forget', { subject: { type: 'kernel.action', id: asked.actionID } });

  await approving;

  const texts = await ctx.readRulingTexts();
  const record = await ctx.readRecord('harbour.survey');

  expect({ hasBuoy: texts.includes('buoy.example'), record }).toStrictEqual({
    hasBuoy: false,
    record: {
      log: [
        'started',
        'ruled 0 new before-prepare ask',
        'settled asked',
        'settled withdrawn',
        'ruled 1 answer before-prepare deny',
      ],
      row: [
        'new ask: The reason for this ruling was forgotten.',
        'answer deny: The reason for this ruling was forgotten.',
      ],
    },
  });
});
